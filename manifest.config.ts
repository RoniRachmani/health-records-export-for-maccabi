import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json' with { type: 'json' };
import { PRODUCT_NAME, STORE_NAME } from './src/extension/shared/name.ts';

export default defineManifest(({ mode }) => ({
  manifest_version: 3,
  name: mode === 'development' ? STORE_NAME + ' (dev)' : STORE_NAME,
  version: pkg.version,
  description: "Your whole Maccabi history, and a genius friend who's read all of it: save your records, then ask Claude or ChatGPT. Unofficial.",
  minimum_chrome_version: '120',
  icons: {
    16: 'icons/icon-16.png',
    32: 'icons/icon-32.png',
    48: 'icons/icon-48.png',
    128: 'icons/icon-128.png',
  },
  action: {
    default_title: PRODUCT_NAME,
    default_popup: 'src/extension/popup/popup.html',
    default_icon: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png' },
  },
  background: {
    service_worker: 'src/extension/background/index.ts',
    type: 'module',
  },
  permissions: ['activeTab', 'storage', 'unlimitedStorage', 'scripting', 'downloads', 'offscreen', 'alarms', 'notifications'],
  host_permissions: ['https://online.maccabi4u.co.il/*'],
  ...(mode === 'development'
    ? {
        content_scripts: [
          {
            matches: ['https://online.maccabi4u.co.il/*'],
            js: ['src/extension/dev/bridge.ts'],
            run_at: 'document_start' as const,
          },
        ],
      }
    : {}),
}));
