import { inputUser } from '@f-light/core/auxGroups';
import { bindingInputs, CONTROL_NAMES, type AuxName, type Binding, type ControlName, type InputName, type InputRef, type Mapping } from '@f-light/core/input';
import { t } from '../i18n';
import { selectedKnown } from '../input/knownControllers';

const channelOf = (r: InputRef, axes: number) => (r.kind === 'axis' ? r.n - 1 : axes + r.n - 1);
const plain = (r: InputRef) => (r.kind === 'axis' ? t.inputNames.axis(r.n) : t.inputNames.button(r.n));
/** With the maker's name when the controller is known: "SA (Axis 5)". */
const one = (r: InputRef, axes: number, short: boolean, fallback?: (channel: number) => string | undefined) => {
  const ch = channelOf(r, axes);
  const maker = selectedKnown.value?.names.get(ch) ?? fallback?.(ch);
  return maker && maker !== plain(r) ? short ? maker : t.knownController.makerName(maker, plain(r)) : plain(r);
};

/** What a binding reads, in the player's words: "Axis 3", "Buttons 5 and 6", "Hat (Axis 10),
 *  left and right", or the maker's names on a known controller ("SA (Axis 5)").
 *  axes: how many axes the controller has (raw channels after them are buttons). short: a maker's
 *  name by itself ("SA"). fallback: layout part label if selectedKnown lacks a name for a channel. */
export function inputLabel(b: Binding, axes: number, short = false, fallback?: (channel: number) => string | undefined): string {
  const { inputs, hat } = bindingInputs(b, axes);
  if (hat) return t.inputNames.hat(plain(inputs[0]), hat);
  return inputs.length > 1
    ? t.inputNames.pair(one(inputs[0], axes, short, fallback), one(inputs[1], axes, short, fallback))
    : one(inputs[0], axes, short, fallback);
}

/** Why an input moved for name is not taken: the control that already uses it. Empty: none does.
 *  say: the words, when the setup's do not fit. */
export function inUseText(name: InputName, moved: Binding, mapping: Mapping, axes: number, say = t.setupScreen.inUse): string {
  const user = inputUser(name, moved, mapping);
  if (!user) return '';
  const isStick = (CONTROL_NAMES as readonly string[]).includes(user);
  return say(inputLabel(moved, axes), isStick ? t.controls[user as ControlName] : t.auxControls[user as AuxName]);
}
