// Keep slow builds visible without printing the size of every Babylon chunk.
import { build, preview } from 'vite';

const outDir = '.perf/preview';
const started = Date.now();
const elapsed = () => Math.floor((Date.now() - started) / 1000);
let stage = 'Starting the web build';
let modules = 0;
const report = () => console.log(`[preview ${elapsed()}s] ${stage}${modules ? ' (' + modules + ' modules)' : ''}...`);
function progress(message: string) {
  stage = message;
  report();
}

report();
const timer = setInterval(report, 10_000);
try {
  await build({
    mode: 'preview', logLevel: 'warn', build: { outDir },
    plugins: [{
      name: 'preview-progress',
      buildStart() { progress('Transforming game modules'); },
      moduleParsed() { modules++; },
      renderStart() { progress('Bundling and optimizing the game'); },
      generateBundle() { progress('Writing the web build'); },
    }],
  });
} finally {
  clearInterval(timer);
}

progress('Build complete. Starting the web server');
const server = await preview({ build: { outDir }, preview: { host: true } });
console.log(`[preview ${elapsed()}s] Web preview ready. Open one of these URLs:`);
server.printUrls();
