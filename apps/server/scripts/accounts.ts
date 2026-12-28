// A player's account, for its owner's tasks: finds it and deletes it, as when a parent says that the player is under 13.
//   pnpm accounts delete ana@example.com         shows the account, and deletes nothing
//   pnpm accounts delete ana@example.com --yes   deletes it at once, with its sign-ins, saved profile and progress; there is no way back
//   pnpm accounts delete pilot_7                 by the handle (in PowerShell write it without the @, or in quotes)
//   --from test                                  another server than this computer's, as in pnpm bug-reports
// An account made with Steam alone has the address steam-<SteamID64>@steam.invalid.
import { parseArgs } from 'node:util';
import { help } from '../../../scripts/help.ts';
import type { FoundAccount } from '../src/stores/auth.ts';
import { fail, ownerApi } from './ownerApi.ts';

help(import.meta.url);
const { values: args, positionals: [what, account, ...more] } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'), allowPositionals: true,
  options: { from: { type: 'string', default: 'local' }, yes: { type: 'boolean' } },
});
if (what !== 'delete' || !account || more.length) fail('Which account? pnpm accounts delete <email or handle> [--yes]');
const { url, call } = ownerApi(args.from);

async function ask(action: 'find' | 'delete'): Promise<FoundAccount> {
  const res = await call(`/v1/accounts/${action}`, { method: 'POST', body: JSON.stringify({ account }) });
  const answer = await res.json().catch(() => ({})) as { account?: FoundAccount; error?: string };
  if (answer.account) return answer.account;
  if (answer.error === 'no_account') fail(`No account ${account} at ${url}`);
  if (res.status === 404) fail(`The API at ${url} is from before this tool: restart it from an up-to-date copy.`);
  fail(`${action}: ${res.status} ${answer.error ?? ''}`);
}

const found = await ask(args.yes ? 'delete' : 'find');
console.log(`${args.yes ? 'Deleted' : 'Found'} at ${url}:
  name    ${found.name}
  handle  ${found.handle ? `@${found.handle}` : '(none)'}
  email   ${found.email}
  since   ${found.createdAt}
  id      ${found.id}`);
if (!args.yes) console.log('Nothing is deleted. To delete it for good, run it again with --yes.');
