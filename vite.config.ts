import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export const DEFAULT_BASE_PATH = '/ctrl-plus-plus/';
export const PR_PREVIEW_NAVIGATE_FALLBACK_DENYLIST = [/^\/ctrl-plus-plus\/pr-preview\//];
export const OPDS_NAVIGATE_FALLBACK_DENYLIST = [/^\/ctrl-plus-plus\/opds\//];

export interface ViteConfigEnv {
  readonly VITE_BASE_PATH?: string;
  readonly VITE_DISABLE_PWA?: string;
}

export function createViteConfig(env: ViteConfigEnv = process.env): UserConfig {
  const base = env.VITE_BASE_PATH || DEFAULT_BASE_PATH;
  const disablePwa = env.VITE_DISABLE_PWA === 'true';

  return {
    base,
    server: {
      host: true,
    },
    plugins: [
      react(),
      tailwindcss(),
      basicSsl(),
      ...(disablePwa
        ? []
        : [
            VitePWA({
              registerType: 'autoUpdate',
              workbox: {
                navigateFallbackDenylist: [
                  ...PR_PREVIEW_NAVIGATE_FALLBACK_DENYLIST,
                  ...OPDS_NAVIGATE_FALLBACK_DENYLIST,
                ],
              },
              manifest: {
                name: 'Ctrl++',
                short_name: 'Ctrl++',
                description: 'Web Bluetooth Remote Control for LEGO Technic & Powered Up vehicles',
                theme_color: '#0f172a',
                background_color: '#0f172a',
                display: 'standalone',
                icons: [
                  {
                    src: 'icon-192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any maskable',
                  },
                  {
                    src: 'icon-512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any maskable',
                  },
                ],
              },
            }),
          ]),
    ],
  };
}

export default defineConfig(() => createViteConfig(process.env));
