<script setup lang="ts">
import { saveFile } from '../platform/androidApp';
import { reportAsyncError } from '../platform/errors';

import { computed, onMounted, ref, watch } from 'vue';
import { ACCOUNT_AGES } from '@f-light/core/eligibility';
import { validateDisplayName, validateHandle } from '@f-light/core/account';
import { i18n, t } from '../i18n';
import {
  accountDeletion, changePassword, checkEligibility, checkHandleAvailable, exportAccountData, fetchProviders,
  fetchSession, hasAccountApi, listLinkedAccounts, sendEmailOtp, setInitialPassword,
  resetPasswordWithOtp, signInWithEmailOtp, signInWithPassword, signOutAccount, startGoogleAuth, startSteamAuth,
  unlinkProvider, updateIdentity, registrationOpen,
  type AccountUser, type AuthProviders, type LinkedAccount,
} from '../platform/account';
import { cancelSignIn, signInByBrowser, signInOutcome, signInWaiting, signsInByBrowser } from '../platform/appSignIn';

const props = defineProps<{
  user: AccountUser | null;
}>();

const emit = defineEmits<{
  change: [user: AccountUser | null];
  sync: [];
  optOut: [];
}>();

const providers = ref<AuthProviders>({
  configured: false, emailOtp: false, emailPassword: false, google: false, steam: false,
});
const linked = ref<LinkedAccount[]>([]);
const busy = ref(false);
const deleteAt = ref<number | null>();
watch(() => props.user?.id, async (id) => {
  deleteAt.value = undefined;
  if (!id) return;
  const res = await accountDeletion();
  if (props.user?.id !== id) return;
  if (res.ok) deleteAt.value = res.data.deleteAt;
  else error.value = formatError(res.code);
}, { immediate: true });
const message = ref('');
const error = ref('');

const country = ref('');
const band = ref<number | null>(null);
const stage = ref<'choice' | 'registration' | 'ready' | 'signin' | 'guest'>('choice');
const countries = computed(() => {
  const names = new Intl.DisplayNames([i18n.realCurrentLang], { type: 'region' });
  return Object.keys(ACCOUNT_AGES).map(code => ({ code, label: names.of(code) ?? code }))
    .sort((a, b) => a.label.localeCompare(b.label, i18n.realCurrentLang));
});

async function onEligibility() {
  if (!country.value || band.value === null) return;
  clearNotice();
  busy.value = true;
  const res = await checkEligibility(country.value, band.value);
  busy.value = false;
  if (!res.ok) { error.value = formatError(res.code); return; }
  if (!res.data.eligible) emit('optOut');
  passwordMode.value = false;
  stage.value = res.data.eligible ? 'ready' : 'guest';
  country.value = '';
  band.value = null;
}

// Sign-in form state (one-time code first, optional password toggle)
const email = ref('');
const otp = ref('');
const otpSentTo = ref('');
const passwordMode = ref(false);
/** The "Forgot password?" step, reached from the password form. */
const resetting = ref(false);
const password = ref('');

// Signed-in identity editor state
const displayNameInput = ref('');
const handleInput = ref('');
const handleStatus = ref('');

// Optional password editor state
const currentPw = ref('');
const newPw = ref('');

const hasCredential = computed(() => linked.value.some((a) => a.providerId === 'credential'));
const hasGoogle = computed(() => linked.value.some((a) => a.providerId === 'google'));
const hasSteam = computed(() => linked.value.some((a) => a.providerId === 'steam'));
const visibleEmail = computed(() =>
  props.user && !props.user.email.endsWith('@steam.invalid') ? props.user.email : '',
);

function formatError(code: string): string {
  const known = t.account.errors as Record<string, string>;
  return known[code] ?? t.account.errors.generic;
}

/** Of Google and Steam. A new player is asked first whether they may register. */
function showSignInError(code: string) {
  const mayRegister = code === 'eligibility_required' || code === 'unable_to_create_user';
  if (mayRegister) stage.value = 'registration';
  error.value = formatError(mayRegister ? 'eligibility_required' : code);
}

function clearNotice() {
  message.value = '';
  error.value = '';
}

function providerLabel(id: string): string {
  const names = t.account.providers as Record<string, string>;
  return names[id] ?? id;
}

async function refreshDetails() {
  providers.value = await fetchProviders();
  const userId = props.user?.id;
  if (userId) {
    const list = await listLinkedAccounts();
    if (props.user?.id === userId) linked.value = list;
  } else {
    linked.value = [];
  }
}

watch(() => props.user, (u) => {
  if (!u) {
    stage.value = 'choice';
    passwordMode.value = resetting.value = false;
  }
  if (!u) email.value = otp.value = otpSentTo.value = password.value = currentPw.value = newPw.value = '';
  displayNameInput.value = u?.name ?? '';
  handleInput.value = u?.handle ?? '';
  handleStatus.value = '';
  if (u) listLinkedAccounts().then((list) => { if (props.user?.id === u.id) linked.value = list; }).catch(reportAsyncError);
  else linked.value = [];
}, { immediate: true });

onMounted(() => {
  const url = new URL(location.href);
  if (['google', 'steam'].includes(url.searchParams.get('authReturn') ?? '')) {
    showSignInError(url.searchParams.get('error') ?? '');
    for (const key of ['authReturn', 'error', 'error_description']) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
  }
  refreshDetails().catch(reportAsyncError);
});

function clearCode() {
  otpSentTo.value = otp.value = newPw.value = '';
  clearNotice();
}

function showReset(show: boolean) {
  resetting.value = show;
  password.value = '';
  clearCode();
}

async function onSendOtp() {
  clearNotice();
  if (!email.value.trim()) return;
  if (stage.value === 'ready' && !registrationOpen()) {
    stage.value = 'registration';
    clearCode();
    error.value = formatError('eligibility_required');
    return;
  }
  busy.value = true;
  const res = await sendEmailOtp(email.value, resetting.value ? 'forget-password' : 'sign-in', i18n.realCurrentLang);
  busy.value = false;
  if (!res.ok) { error.value = formatError(res.code); return; }
  otpSentTo.value = email.value.trim();
  otp.value = password.value = '';
  // Signing in, or resetting a password, never says whether the address has an account.
  message.value = stage.value === 'ready' ? t.account.codeSent(otpSentTo.value) : t.account.codeIfRegistered;
}

async function onVerifyOtp() {
  clearNotice();
  busy.value = true;
  if (resetting.value) {
    const result = await resetPasswordWithOtp(otpSentTo.value, otp.value, newPw.value);
    busy.value = false;
    if (!result.ok) { error.value = formatError(result.code); return; }
    resetting.value = false;
    passwordMode.value = true;
    newPw.value = otp.value = otpSentTo.value = '';
    message.value = t.account.passwordSaved;
    return;
  }
  const res = await signInWithEmailOtp(otpSentTo.value || email.value, otp.value);
  busy.value = false;
  if (!res.ok) { error.value = formatError(res.code); return; }
  otp.value = '';
  otpSentTo.value = '';
  emit('change', res.data);
}

async function onPasswordSignIn() {
  clearNotice();
  busy.value = true;
  const res = await signInWithPassword(email.value, password.value);
  busy.value = false;
  if (!res.ok) { error.value = formatError(res.code); return; }
  password.value = '';
  emit('change', res.data);
}

/** Installed apps: the player signs in in the system's browser, and comes back with an outcome. */
async function onBrowser(provider: 'google' | 'steam', link: boolean) {
  busy.value = true;
  try {
    await signInByBrowser(provider, link ? props.user?.id : undefined);
  } catch (e) {
    error.value = t.account.errors.browser_not_opened;
    reportAsyncError(e);
  } finally {
    busy.value = false;
  }
}

watch(signInOutcome, (outcome) => {
  if (!outcome) return;
  signInOutcome.value = null;
  clearNotice();
  if (!outcome.ok) showSignInError(outcome.code);
  else if (outcome.link) {
    message.value = t.account.linked(providerLabel(outcome.provider));
    refreshDetails().catch(reportAsyncError);
  }
}, { immediate: true });

async function onGoogle(link: boolean) {
  clearNotice();
  if (signsInByBrowser) return onBrowser('google', link);
  busy.value = true;
  const res = await startGoogleAuth(link);
  busy.value = false;
  if (!res.ok) error.value = formatError(res.code);
}

function onSteam(link: boolean) {
  clearNotice();
  if (signsInByBrowser) return onBrowser('steam', link);
  if (!startSteamAuth(link)) error.value = t.account.errors.network;
}

async function onSignOut() {
  clearNotice();
  busy.value = true;
  const res = await signOutAccount();
  if (!res.ok) { busy.value = false; error.value = formatError(res.code); return; }
  busy.value = false;
  emit('change', null);
}

async function onCheckHandle() {
  handleStatus.value = '';
  const trimmed = handleInput.value.trim();
  if (!trimmed) return;
  const checked = validateHandle(trimmed);
  if (!checked.ok) {
    handleStatus.value = t.account.handleErrors[checked.error];
    return;
  }
  const res = await checkHandleAvailable(checked.handle);
  if (!res.ok || handleInput.value.trim() !== trimmed) return;
  handleStatus.value = res.data.available
    ? t.account.handleAvailable(checked.handle)
    : t.account.handleTaken(checked.handle);
}

async function onSaveIdentity() {
  clearNotice();
  const checkedName = validateDisplayName(displayNameInput.value);
  if (!checkedName.ok) {
    error.value = t.account.displayNameErrors[checkedName.error];
    return;
  }
  const trimmedHandle = handleInput.value.trim();
  let handle: string | null = null;
  if (trimmedHandle) {
    const checkedHandle = validateHandle(trimmedHandle);
    if (!checkedHandle.ok) {
      error.value = t.account.handleErrors[checkedHandle.error];
      return;
    }
    handle = checkedHandle.handle;
  }

  busy.value = true;
  const res = await updateIdentity({ displayName: checkedName.name, handle });
  busy.value = false;
  if (!res.ok) { error.value = formatError(res.code); return; }
  handleStatus.value = '';
  message.value = t.account.identitySaved;
  const fresh = await fetchSession();
  if (fresh) emit('change', fresh);
}

async function onSavePassword() {
  clearNotice();
  if (newPw.value.length < 8) {
    error.value = t.account.errors.invalid_password;
    return;
  }
  const userId = props.user?.id;
  busy.value = true;
  const res = hasCredential.value
    ? await changePassword(currentPw.value, newPw.value)
    : await setInitialPassword(newPw.value);
  busy.value = false;
  if (props.user?.id !== userId) return;
  if (!res.ok) { error.value = formatError(res.code); return; }
  currentPw.value = '';
  newPw.value = '';
  message.value = t.account.passwordSaved;
  const list = await listLinkedAccounts();
  if (props.user?.id === userId) linked.value = list;
}

async function onUnlink(a: LinkedAccount) {
  clearNotice();
  const userId = props.user?.id;
  busy.value = true;
  const res = await unlinkProvider(a.id);
  busy.value = false;
  if (props.user?.id !== userId) return;
  if (!res.ok) { error.value = formatError(res.code); return; }
  const list = await listLinkedAccounts();
  if (props.user?.id === userId) linked.value = list;
}

async function onExport() {
  clearNotice();
  busy.value = true;
  const res = await exportAccountData();
  busy.value = false;
  if (!res.ok) { error.value = formatError(res.code); return; }
  try {
    await saveFile('f-light-account.json', JSON.stringify(res.data, null, 2));
    message.value = t.account.exported;
  } catch (e) {
    error.value = t.fileNotSaved;
    reportAsyncError(e);
  }
}

async function onDelete() {
  const id = props.user?.id;
  if (!id || deleteAt.value === undefined) return;
  const action = deleteAt.value === null ? 'schedule' : 'cancel';
  if (action === 'schedule' && !confirm(t.account.confirmDelete)) return;
  clearNotice();
  busy.value = true;
  const res = await accountDeletion(id, action);
  busy.value = false;
  if (props.user?.id !== id) return;
  if (!res.ok) { error.value = formatError(res.code); return; }
  deleteAt.value = res.data.deleteAt;
  if (action === 'cancel') message.value = t.account.deletionCancelled;
}

function onSyncClick() {
  clearNotice();
  emit('sync');
  message.value = t.account.synced;
}
</script>

<template>
  <div class="cols">
    <section v-if="signInWaiting" class="card" role="status">
      <h2>{{ t.account.browserTitle }}</h2>
      <p class="sd">{{ t.account.browserNote(providerLabel(signInWaiting)) }}</p>
      <div class="btns"><button @click="cancelSignIn">{{ t.account.browserCancel }}</button></div>
    </section>

    <template v-if="!hasAccountApi() || !providers.configured">
      <section class="card">
        <h2>{{ t.account.signInTitle }}</h2>
        <p class="sd">{{ t.account.offlineNote }}</p>
      </section>
    </template>

    <section v-else-if="!user && stage !== 'signin' && stage !== 'ready'" class="card">
      <h2>{{ t.account.signInTitle }}</h2>
      <p class="sd">{{ t.account.signInNote }}</p>
      <div v-if="stage === 'choice'" class="btns">
        <button class="primary" @click="stage = 'signin'; clearNotice()">{{ t.account.existing }}</button>
        <button @click="stage = 'registration'; clearCode()">{{ t.account.register }}</button>
      </div>
      <p v-else-if="stage === 'guest'" role="status">{{ t.account.guestOnly }}</p>
      <template v-else>
        <p class="sd">{{ t.account.ageNote }}</p>
        <div class="field">
          <label for="acc-country">{{ t.account.country }}</label>
          <select id="acc-country" v-model="country" :disabled="busy">
            <option disabled value="">{{ t.account.choose }}</option>
            <option v-for="item in countries" :key="item.code" :value="item.code">{{ item.label }}</option>
          </select>
        </div>
        <div class="field">
          <label for="acc-age">{{ t.account.age }}</label>
          <select id="acc-age" v-model="band" :disabled="busy">
            <option disabled :value="null">{{ t.account.choose }}</option>
            <option :value="12">{{ t.account.under13 }}</option>
            <option v-for="n in [13, 14, 15]" :key="n" :value="n">{{ n }}</option>
            <option :value="16">{{ t.account.over16 }}</option>
          </select>
        </div>
        <div class="btns">
          <button class="primary" :disabled="busy || !country || band === null" @click="onEligibility">{{ t.account.proceed }}</button>
          <button :disabled="busy" @click="stage = 'choice'">{{ t.account.existing }}</button>
        </div>
      </template>
      <p v-if="error" class="status err" role="alert">{{ error }}</p>
    </section>

    <template v-else-if="!user">
      <section class="card">
        <h2>{{ resetting ? t.account.resetPassword : t.account.signInTitle }}</h2>
        <template v-if="!resetting">
          <p class="sd">{{ t.account.signInNote }}</p>
          <p v-if="stage === 'ready'" class="sd">{{ t.account.registerNote }}</p>
          <button v-else :disabled="busy" @click="stage = 'registration'; clearCode()">{{ t.account.register }}</button>
        </template>

        <div class="field">
          <label for="acc-email">{{ t.account.email }}</label>
          <input
            id="acc-email" v-model="email" type="email" autocomplete="email"
            :placeholder="t.account.emailPlaceholder" :disabled="busy" @input="clearCode"
          >
        </div>

        <template v-if="resetting || !passwordMode">
          <div v-if="otpSentTo" class="field">
            <label for="acc-otp">{{ t.account.code }}</label>
            <input
              id="acc-otp" v-model="otp" type="text" inputmode="numeric" autocomplete="one-time-code"
              maxlength="6" :placeholder="t.account.codePlaceholder" :disabled="busy"
            >
          </div>
          <div v-if="otpSentTo && resetting" class="field">
            <label for="acc-reset-pw">{{ t.account.newPassword }}</label>
            <input id="acc-reset-pw" v-model="newPw" type="password" autocomplete="new-password" :disabled="busy">
          </div>
          <div class="row">
            <div class="btns">
              <button v-if="!otpSentTo" class="primary" :disabled="busy || !email.trim() || !providers.emailOtp" @click="onSendOtp">
                {{ resetting ? t.account.sendResetCode : t.account.sendCode }}
              </button>
              <template v-else>
                <button class="primary" :disabled="busy || otp.trim().length < 6 || (resetting && newPw.length < 8)" @click="onVerifyOtp">
                  {{ resetting ? t.account.resetPassword : t.account.verifyAndSignIn }}
                </button>
                <button :disabled="busy" @click="onSendOtp">{{ t.account.resendCode }}</button>
              </template>
              <button v-if="resetting" :disabled="busy" @click="showReset(false)">{{ t.account.backToSignIn }}</button>
              <button v-else-if="providers.emailPassword && stage !== 'ready'" :disabled="busy" @click="passwordMode = true; clearCode()">
                {{ t.account.usePasswordInstead }}
              </button>
            </div>
          </div>
        </template>

        <template v-else>
          <div class="field">
            <label for="acc-pw">{{ t.account.password }}</label>
            <input id="acc-pw" v-model="password" type="password" autocomplete="current-password" :disabled="busy">
            <button v-if="providers.emailOtp" class="link" :disabled="busy" @click="showReset(true)">{{ t.account.forgotPassword }}</button>
          </div>
          <div class="row">
            <div class="btns">
              <button class="primary" :disabled="busy || !email.trim() || !password" @click="onPasswordSignIn">
                {{ t.account.signInWithPassword }}
              </button>
              <button v-if="providers.emailOtp" :disabled="busy" @click="passwordMode = false; clearNotice()">
                {{ t.account.useCodeInstead }}
              </button>
            </div>
          </div>
        </template>

        <p v-if="message" class="status ok" role="status">{{ message }}</p>
        <p v-if="error" class="status err" role="alert">{{ error }}</p>
      </section>

      <section v-if="!resetting && (providers.google || providers.steam)" class="card">
        <h2>{{ t.account.otherMethods }}</h2>
        <div class="row">
          <div class="btns">
            <button v-if="providers.google" :disabled="busy" @click="onGoogle(false)">
              {{ t.account.continueWithGoogle }}
            </button>
            <button v-if="providers.steam" :disabled="busy" @click="onSteam(false)">
              {{ t.account.continueWithSteam }}
            </button>
          </div>
        </div>
      </section>
    </template>

    <template v-else>
      <section class="card">
        <h2>{{ t.account.signedInTitle }}</h2>
        <div class="row">
          <div class="rl">
            <b>{{ user.name || t.account.displayNamePlaceholder }}<span v-if="user.handle" class="handle-tag"> @{{ user.handle }}</span></b>
            <span v-if="visibleEmail" class="hp">{{ visibleEmail }}</span>
          </div>
          <div class="btns">
            <button :disabled="busy" @click="onSyncClick">{{ t.account.syncNow }}</button>
            <button :disabled="busy" @click="onSignOut">{{ t.account.signOut }}</button>
          </div>
        </div>
        <p v-if="message" class="status ok" role="status">{{ message }}</p>
        <p v-if="error" class="status err" role="alert">{{ error }}</p>
      </section>

      <section class="card">
        <h2>{{ t.account.identityTitle }}</h2>
        <p class="sd">{{ t.account.identityNote }}</p>
        <div class="field">
          <label for="acc-display-name">{{ t.account.displayName }}</label>
          <input
            id="acc-display-name" v-model="displayNameInput" type="text" maxlength="32"
            :placeholder="t.account.displayNamePlaceholder" :disabled="busy"
          >
        </div>
        <div class="field">
          <label for="acc-handle">{{ t.account.handle }}</label>
          <input
            id="acc-handle" v-model="handleInput" type="text" maxlength="25"
            :placeholder="t.account.handlePlaceholder" :disabled="busy" @blur="onCheckHandle"
          >
          <span v-if="handleStatus" class="hp">{{ handleStatus }}</span>
        </div>
        <div class="row">
          <div class="btns">
            <button class="primary" :disabled="busy" @click="onSaveIdentity">{{ t.account.saveIdentity }}</button>
          </div>
        </div>
      </section>

      <section class="card">
        <h2>{{ t.account.linkedTitle }}</h2>
        <p class="sd">{{ t.account.linkedNote }}</p>
        <div v-for="acc in linked" :key="acc.id" class="item">
          <div class="rl"><b>{{ providerLabel(acc.providerId) }}</b></div>
          <button
            class="danger" :disabled="busy || linked.length <= 1"
            @click="onUnlink(acc)"
          >{{ t.account.unlink }}</button>
        </div>
        <div v-if="(providers.google && !hasGoogle) || (providers.steam && !hasSteam)" class="row">
          <div class="btns">
            <button v-if="providers.google && !hasGoogle" :disabled="busy" @click="onGoogle(true)">
              {{ t.account.linkGoogle }}
            </button>
            <button v-if="providers.steam && !hasSteam" :disabled="busy" @click="onSteam(true)">
              {{ t.account.linkSteam }}
            </button>
          </div>
        </div>
      </section>

      <section v-if="providers.emailPassword" class="card">
        <h2>{{ t.account.passwordTitle }}</h2>
        <p class="sd">{{ t.account.setPasswordNote }}</p>
        <div v-if="hasCredential" class="field">
          <label for="acc-cur-pw">{{ t.account.currentPassword }}</label>
          <input id="acc-cur-pw" v-model="currentPw" type="password" autocomplete="current-password" :disabled="busy">
        </div>
        <div class="field">
          <label for="acc-new-pw">{{ t.account.newPassword }}</label>
          <input id="acc-new-pw" v-model="newPw" type="password" autocomplete="new-password" :disabled="busy">
        </div>
        <div class="row">
          <div class="btns">
            <button :disabled="busy || newPw.length < 8 || (hasCredential && !currentPw)" @click="onSavePassword">
              {{ hasCredential ? t.account.changePassword : t.account.setPassword }}
            </button>
          </div>
        </div>
      </section>

      <section class="card">
        <h2>{{ t.account.dataTitle }}</h2>
        <p class="sd">{{ t.account.dataNote }}</p>
        <p v-if="deleteAt" role="status">{{ t.account.pendingDeletion(new Date(deleteAt).toLocaleString()) }}</p>
        <div class="row">
          <div class="btns">
            <button :disabled="busy" @click="onExport">{{ t.account.exportData }}</button>
            <button :class="{ danger: deleteAt === null }" :disabled="busy || deleteAt === undefined" @click="onDelete">
              {{ deleteAt ? t.account.cancelDeletion : t.account.deleteAccount }}
            </button>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.cols { columns: 2; column-gap: 16px; max-width: 1200px; margin-inline: auto; }
.card { break-inside: avoid; margin: 0 0 16px; padding: 6px 16px 12px; border-radius: 14px; border: 1px solid #223140; background: #111b25; }
.card h2 { margin: 10px 0 2px; font: 700 19px 'Barlow Condensed', Barlow, sans-serif; letter-spacing: 0.04em; text-transform: uppercase; color: #6fd0ff; }
.sd { margin: 0 0 8px; font-size: 13px; line-height: 1.35; color: #a9bac9; }
.row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px; padding: 10px 0; border-top: 1px solid #1d2b39; }
.card h2 + .row, .sd + .row { border-top: none; }
.item { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 8px 0; border-top: 1px solid #1d2b39; }
.sd + .item { border-top: none; }
.rl { flex: 1 1 180px; min-width: 0; }
.rl b { display: block; font-weight: 600; }
.handle-tag { color: #6fd0ff; font-weight: 500; }
.hp { display: block; margin-top: 2px; font-size: 13px; line-height: 1.35; color: #a9bac9; overflow-wrap: anywhere; }
.field { display: flex; flex-direction: column; gap: 4px; padding: 6px 0; }
.field label { font-size: 13px; font-weight: 600; color: #c3d0db; }
.field input, .field select {
  font: inherit; color: inherit; background: #0d141c; border: 1px solid #2c3d4e;
  border-radius: 10px; min-height: 44px; padding: 0 12px; box-sizing: border-box; width: 100%;
}
.field select:focus-visible, .field input:focus-visible, button:focus-visible { outline: 3px solid #6fd0ff; outline-offset: 2px; }
button {
  font: inherit; color: inherit; cursor: pointer; border: 1px solid #2c3d4e; background: #17222e;
  border-radius: 10px; min-height: 44px; padding: 0 14px; font-weight: 600;
}
button:disabled { cursor: not-allowed; opacity: 0.45; }
.primary { background: #ff8a3d; border-color: #ff8a3d; color: #1a0d02; font-weight: 700; }
.danger { color: #ffb0b0; border-color: #6b3a3a; }
.link { align-self: flex-start; border: 0; background: none; padding: 0 4px; color: #6fd0ff; font-weight: 500; text-decoration: underline; }
.btns { display: flex; flex-wrap: wrap; gap: 8px; }
.status { margin: 6px 0 2px; font-size: 13px; }
.status.ok { color: #8ee5a1; }
.status.err { color: #ffb0b0; }
@container st (max-width: 899px) {
  .cols { columns: 1; }
}
</style>
