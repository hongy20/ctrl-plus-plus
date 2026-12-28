import { describe, it, expect } from 'vitest';
import { HUB_LED_COLORS } from './contracts.ts';
import { LED_THEMES, getLedThemeCssVars, getLedThemeStyle } from './led-theme.ts';

describe('led-theme (src/core/led-theme.ts)', () => {
  it('defines all 15 tokens and CSS custom properties for all 10 Hub LED colors', () => {
    for (const color of HUB_LED_COLORS) {
      const tokens = LED_THEMES[color];
      expect(tokens.label.length).toBeGreaterThan(0);
      expect(tokens.accent).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.bg).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.surface).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.surfaceElevated).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.track).toMatch(/^#[0-9a-f]{6}$/i);
      expect(tokens.textMuted).toMatch(/^#[0-9a-f]{6}$/i);

      const vars = getLedThemeCssVars(color);
      expect(Object.keys(vars)).toHaveLength(15);
      expect(vars['--theme-accent']).toBe(tokens.accent);
      expect(vars['--theme-accent-hover']).toBe(tokens.accentHover);
      expect(vars['--theme-accent-soft']).toBe(tokens.accentSoft);
      expect(vars['--theme-accent-border']).toBe(tokens.accentBorder);
      expect(vars['--theme-accent-text']).toBe(tokens.accentText);
      expect(vars['--theme-accent-glow']).toBe(tokens.accentGlow);
      expect(vars['--theme-on-accent']).toBe(tokens.onAccent);
      expect(vars['--theme-surface-glow']).toBe(tokens.surfaceGlow);
      expect(vars['--theme-bg']).toBe(tokens.bg);
      expect(vars['--theme-surface']).toBe(tokens.surface);
      expect(vars['--theme-surface-elevated']).toBe(tokens.surfaceElevated);
      expect(vars['--theme-header-bg']).toBe(tokens.headerBg);
      expect(vars['--theme-border-subtle']).toBe(tokens.borderSubtle);
      expect(vars['--theme-track']).toBe(tokens.track);
      expect(vars['--theme-text-muted']).toBe(tokens.textMuted);

      expect(getLedThemeStyle(color)).toEqual(vars);
    }
  });

  it('uses high-contrast dark text on bright LED colors and light text on deep LED colors', () => {
    for (const bright of ['pink', 'light-blue', 'cyan', 'green', 'yellow', 'orange', 'white'] as const) {
      expect(LED_THEMES[bright].onAccent).toBe('#020617');
    }
    for (const deep of ['purple', 'blue', 'red'] as const) {
      expect(LED_THEMES[deep].onAccent).toBe('#f8fafc');
    }
  });
});
