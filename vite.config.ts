import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  const base = process.env.VITE_BASE_PATH || '/ctrl-plus-plus/';
  const disablePwa = process.env.VITE_DISABLE_PWA === 'true';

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
                  /^\/ctrl-plus-plus\/pr-preview\//,
                  /^\/ctrl-plus-plus\/opds\//,
                ],
              },
              manifest: {
                name: 'Ctrl++',
                short_name: 'Ctrl++',
                description: 'Web Bluetooth Remote Control for LEGO Technic & Powered Up vehicles',
                theme_color: '#0f172a',
                background_color: '#0f172a',
                display: 'standalone',
                orientation: 'portrait',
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
});
