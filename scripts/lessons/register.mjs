// Loaded by `node --import` (package.json's lessons script; scripts/check.mjs for its test). The app's
// locale files import their parts without an extension, as the bundler reads them; Node needs the .ts
// there, so a relative import that is not found is tried again with .ts.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND' || !/^\.{1,2}\//.test(specifier)) throw error;
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});
