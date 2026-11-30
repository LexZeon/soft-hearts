// I-246 step 1, proof 3: loads the code with a made-up edition file instead of shared/foundation/edition.json, without touching the
// tree. Tests only: a child process gets `--import <this file>` and SOFT_HEARTS_TEST_EDITION_FILE; the app never loads this hook, so no
// variable can change the edition of a real run (the profile folders the user's data lives under come from the committed file only).
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const file = process.env.SOFT_HEARTS_TEST_EDITION_FILE;
if (file) {
  const target = pathToFileURL(file).href;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      return /\/shared\/foundation\/edition\.json$/.test(resolved.url) ? { ...resolved, url: target } : resolved;
    },
  });
}
