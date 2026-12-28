import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const SPA_SUBROUTES = ['bench', 'motion'] as const;

/** Emits subpath index.html copies so clean URLs (/bench, /motion) reload cleanly on static hosting. */
function spaSubroutePages(): Plugin {
  let resolvedOutDir = 'dist';
  let rootDir = process.cwd();

  return {
    name: 'ctrl-plus-plus-spa-subroutes',
    configResolved(config) {
      rootDir = config.root;
      resolvedOutDir = config.build.outDir;
    },
    closeBundle() {
      const outDirAbs = resolve(rootDir, resolvedOutDir);
      const sourceHtml = resolve(outDirAbs, 'index.html');
      if (!existsSync(sourceHtml)) {
        return;
      }
      for (const route of SPA_SUBROUTES) {
        const targetHtml = resolve(outDirAbs, route, 'index.html');
        mkdirSync(dirname(targetHtml), { recursive: true });
        copyFileSync(sourceHtml, targetHtml);
      }
    },
  };
}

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
      spaSubroutePages(),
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
                theme_color: '#031017',
                background_color: '#031017',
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
});
