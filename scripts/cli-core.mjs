// The TypeScript sources, bundled for Node into dist-cli/ by Vite: src/cli/index.ts re-exports what the terminal
// scripts use (npm run export, npm run drift). Shared so both run the same bundle. loadFakeSite bundles the test
// suite's fake Maccabi beside it, with a real-sized made-up member (test/demoMember.ts), for an export of made-up records (HREM_FAKE_SITE=1 npm run export).
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { root } from './stage.mjs';

const out = join(root, 'dist-cli');

/** @param {string} entry @param {string} fileName @param {boolean} empty */
async function bundle(entry, fileName, empty) {
  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    define: { __DEV_BRIDGE__: 'false' },
    build: {
      outDir: out,
      emptyOutDir: empty,
      minify: false,
      target: 'es2022',
      lib: { entry: join(root, entry), formats: ['es'], fileName: () => fileName },
      rollupOptions: { external: ['fflate', 'happy-dom'] },
    },
  });
  return import(pathToFileURL(join(out, fileName)).href);
}

export function loadCore() {
  return bundle('src/cli/index.ts', 'core.mjs', true);
}

/** test/demoMember.ts: demoMaccabi (fakeMaccabi, the tests' fake site, with real-sized lists), fakeTransport and fakeSession. After loadCore, which empties dist-cli/. */
export function loadFakeSite() {
  return bundle('test/demoMember.ts', 'fakes.mjs', false);
}
