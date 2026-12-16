// Lets Node's test runner load the app's modules as Vite does: a relative import with no
// extension ('./i18n', './locales/en') is the .ts file, or the folder's index.ts.
//   node --import ./test/extensionless.mjs --test test/*.test.ts
import { existsSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

if (!globalThis.__extensionlessRegistered) {
  globalThis.__extensionlessRegistered = true;
  register(import.meta.url);
}

export async function resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$|\.json$|\.vue$/.test(specifier) && context.parentURL) {
    for (const candidate of [`${specifier}.ts`, `${specifier}/index.ts`]) {
      const url = new URL(candidate, context.parentURL);
      if (existsSync(fileURLToPath(url))) return next(url.href, context);
    }
  }
  return next(specifier, context);
}
