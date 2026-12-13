import type { PluginOption } from 'vite';
import { describe, expect, it } from 'vitest';
import {
  createViteConfig,
  DEFAULT_BASE_PATH,
  OPDS_NAVIGATE_FALLBACK_DENYLIST,
  PR_PREVIEW_NAVIGATE_FALLBACK_DENYLIST,
} from './vite.config.ts';

function extractPluginNames(plugins: PluginOption[] | undefined): string[] {
  if (!plugins) return [];
  const names: string[] = [];

  for (const entry of plugins) {
    if (!entry) continue;
    if (Array.isArray(entry)) {
      names.push(...extractPluginNames(entry));
    } else if (typeof entry === 'object' && 'name' in entry && typeof entry.name === 'string') {
      names.push(entry.name);
    }
  }

  return names;
}

describe('createViteConfig', () => {
  it('uses default base path, host: true, and VitePWA for production builds', () => {
    const config = createViteConfig({});
    const pluginNames = extractPluginNames(config.plugins);

    expect(config.base).toBe(DEFAULT_BASE_PATH);
    expect(config.server?.host).toBe(true);
    expect(pluginNames.some((name) => name.startsWith('vite-plugin-pwa'))).toBe(true);
  });

  it('excludes pr-preview paths from production service worker navigateFallbackDenylist', () => {
    const [pattern] = PR_PREVIEW_NAVIGATE_FALLBACK_DENYLIST;

    expect(pattern.test('/ctrl-plus-plus/pr-preview/pr-34/')).toBe(true);
    expect(pattern.test('/ctrl-plus-plus/pr-preview/pr-34/index.html')).toBe(true);
    expect(pattern.test('/ctrl-plus-plus/')).toBe(false);
    expect(pattern.test('/ctrl-plus-plus/index.html')).toBe(false);
  });

  it('excludes opds paths from production service worker navigateFallbackDenylist', () => {
    const [pattern] = OPDS_NAVIGATE_FALLBACK_DENYLIST;

    expect(pattern.test('/ctrl-plus-plus/opds/')).toBe(true);
    expect(pattern.test('/ctrl-plus-plus/opds/catalog.xml')).toBe(true);
    expect(pattern.test('/ctrl-plus-plus/opds/ctrl-plus-plus-specs.epub')).toBe(true);
    expect(pattern.test('/ctrl-plus-plus/')).toBe(false);
    expect(pattern.test('/ctrl-plus-plus/index.html')).toBe(false);
  });

  it('overrides base path and omits VitePWA when VITE_DISABLE_PWA is true', () => {
    const config = createViteConfig({
      VITE_BASE_PATH: '/ctrl-plus-plus/pr-preview/pr-34/',
      VITE_DISABLE_PWA: 'true',
    });
    const pluginNames = extractPluginNames(config.plugins);

    expect(config.base).toBe('/ctrl-plus-plus/pr-preview/pr-34/');
    expect(pluginNames.some((name) => name.startsWith('vite-plugin-pwa'))).toBe(false);
  });

  it('falls back to DEFAULT_BASE_PATH on empty base and keeps VitePWA when VITE_DISABLE_PWA is false', () => {
    const config = createViteConfig({
      VITE_BASE_PATH: '',
      VITE_DISABLE_PWA: 'false',
    });
    const pluginNames = extractPluginNames(config.plugins);

    expect(config.base).toBe(DEFAULT_BASE_PATH);
    expect(pluginNames.some((name) => name.startsWith('vite-plugin-pwa'))).toBe(true);
  });
});
