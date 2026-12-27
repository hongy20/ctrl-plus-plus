import type { CSSProperties } from 'react';
import type { HubLedColor } from './contracts.ts';

export interface LedThemeTokens {
  label: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentBorder: string;
  accentText: string;
  accentGlow: string;
  onAccent: string;
  surfaceGlow: string;
  bg: string;
  surface: string;
  surfaceElevated: string;
  headerBg: string;
  borderSubtle: string;
  track: string;
  textMuted: string;
}

/** Accessible app-wide theme tokens mapped 1:1 to the 10 LEGO Hub LED colors. */
export const LED_THEMES = {
  pink: {
    label: 'Pink',
    accent: '#f472b6',
    accentHover: '#f9a8d4',
    accentSoft: 'rgba(244, 114, 182, 0.16)',
    accentBorder: 'rgba(244, 114, 182, 0.72)',
    accentText: '#fbcfe8',
    accentGlow: 'rgba(244, 114, 182, 0.42)',
    onAccent: '#020617',
    surfaceGlow: 'rgba(244, 114, 182, 0.14)',
    bg: '#140610',
    surface: '#210b1b',
    surfaceElevated: '#2f1126',
    headerBg: 'rgba(20, 6, 16, 0.86)',
    borderSubtle: 'rgba(244, 114, 182, 0.26)',
    track: '#190814',
    textMuted: '#caa0ba',
  },
  purple: {
    label: 'Purple',
    accent: '#a855f7',
    accentHover: '#c084fc',
    accentSoft: 'rgba(168, 85, 247, 0.18)',
    accentBorder: 'rgba(192, 132, 252, 0.75)',
    accentText: '#e9d5ff',
    accentGlow: 'rgba(168, 85, 247, 0.45)',
    onAccent: '#f8fafc',
    surfaceGlow: 'rgba(168, 85, 247, 0.16)',
    bg: '#0d0618',
    surface: '#170c29',
    surfaceElevated: '#22123b',
    headerBg: 'rgba(13, 6, 24, 0.86)',
    borderSubtle: 'rgba(168, 85, 247, 0.26)',
    track: '#120820',
    textMuted: '#bba4d8',
  },
  blue: {
    label: 'Blue',
    accent: '#3b82f6',
    accentHover: '#60a5fa',
    accentSoft: 'rgba(59, 130, 246, 0.18)',
    accentBorder: 'rgba(96, 165, 250, 0.75)',
    accentText: '#dbeafe',
    accentGlow: 'rgba(59, 130, 246, 0.45)',
    onAccent: '#f8fafc',
    surfaceGlow: 'rgba(59, 130, 246, 0.16)',
    bg: '#040b1a',
    surface: '#09152c',
    surfaceElevated: '#102040',
    headerBg: 'rgba(4, 11, 26, 0.86)',
    borderSubtle: 'rgba(59, 130, 246, 0.26)',
    track: '#061022',
    textMuted: '#9bb3db',
  },
  'light-blue': {
    label: 'Light Blue',
    accent: '#7dd3fc',
    accentHover: '#bae6fd',
    accentSoft: 'rgba(125, 211, 252, 0.16)',
    accentBorder: 'rgba(125, 211, 252, 0.72)',
    accentText: '#e0f2fe',
    accentGlow: 'rgba(125, 211, 252, 0.4)',
    onAccent: '#020617',
    surfaceGlow: 'rgba(125, 211, 252, 0.14)',
    bg: '#04101a',
    surface: '#081c2c',
    surfaceElevated: '#0e283d',
    headerBg: 'rgba(4, 16, 26, 0.86)',
    borderSubtle: 'rgba(125, 211, 252, 0.26)',
    track: '#061522',
    textMuted: '#9ec2d8',
  },
  cyan: {
    label: 'Cyan',
    accent: '#22d3ee',
    accentHover: '#67e8f9',
    accentSoft: 'rgba(34, 211, 238, 0.16)',
    accentBorder: 'rgba(34, 211, 238, 0.72)',
    accentText: '#cffafe',
    accentGlow: 'rgba(34, 211, 238, 0.4)',
    onAccent: '#020617',
    surfaceGlow: 'rgba(34, 211, 238, 0.14)',
    bg: '#031017',
    surface: '#071c26',
    surfaceElevated: '#0c2836',
    headerBg: 'rgba(3, 16, 23, 0.86)',
    borderSubtle: 'rgba(34, 211, 238, 0.26)',
    track: '#05151e',
    textMuted: '#94becb',
  },
  green: {
    label: 'Green',
    accent: '#22c55e',
    accentHover: '#4ade80',
    accentSoft: 'rgba(34, 197, 94, 0.16)',
    accentBorder: 'rgba(74, 222, 128, 0.72)',
    accentText: '#dcfce7',
    accentGlow: 'rgba(34, 197, 94, 0.4)',
    onAccent: '#020617',
    surfaceGlow: 'rgba(34, 197, 94, 0.14)',
    bg: '#03120a',
    surface: '#071f13',
    surfaceElevated: '#0c2c1b',
    headerBg: 'rgba(3, 18, 10, 0.86)',
    borderSubtle: 'rgba(34, 197, 94, 0.26)',
    track: '#05170e',
    textMuted: '#96c2a8',
  },
  yellow: {
    label: 'Yellow',
    accent: '#facc15',
    accentHover: '#fde047',
    accentSoft: 'rgba(250, 204, 21, 0.16)',
    accentBorder: 'rgba(250, 204, 21, 0.75)',
    accentText: '#fef9c3',
    accentGlow: 'rgba(250, 204, 21, 0.38)',
    onAccent: '#020617',
    surfaceGlow: 'rgba(250, 204, 21, 0.12)',
    bg: '#120f03',
    surface: '#1f1a06',
    surfaceElevated: '#2c250a',
    headerBg: 'rgba(18, 15, 3, 0.86)',
    borderSubtle: 'rgba(250, 204, 21, 0.26)',
    track: '#171404',
    textMuted: '#c8be8e',
  },
  orange: {
    label: 'Orange',
    accent: '#fb923c',
    accentHover: '#fdba74',
    accentSoft: 'rgba(251, 146, 60, 0.16)',
    accentBorder: 'rgba(251, 146, 60, 0.75)',
    accentText: '#ffedd5',
    accentGlow: 'rgba(251, 146, 60, 0.4)',
    onAccent: '#020617',
    surfaceGlow: 'rgba(251, 146, 60, 0.14)',
    bg: '#140a03',
    surface: '#221206',
    surfaceElevated: '#311a0a',
    headerBg: 'rgba(20, 10, 3, 0.86)',
    borderSubtle: 'rgba(251, 146, 60, 0.26)',
    track: '#1a0d04',
    textMuted: '#cfa88c',
  },
  red: {
    label: 'Red',
    accent: '#ef4444',
    accentHover: '#f87171',
    accentSoft: 'rgba(239, 68, 68, 0.18)',
    accentBorder: 'rgba(248, 113, 113, 0.78)',
    accentText: '#fee2e2',
    accentGlow: 'rgba(239, 68, 68, 0.45)',
    onAccent: '#f8fafc',
    surfaceGlow: 'rgba(239, 68, 68, 0.16)',
    bg: '#150608',
    surface: '#240b0e',
    surfaceElevated: '#331015',
    headerBg: 'rgba(21, 6, 8, 0.86)',
    borderSubtle: 'rgba(239, 68, 68, 0.26)',
    track: '#1b080b',
    textMuted: '#d19ca2',
  },
  white: {
    label: 'White',
    accent: '#f8fafc',
    accentHover: '#e2e8f0',
    accentSoft: 'rgba(248, 250, 252, 0.14)',
    accentBorder: 'rgba(248, 250, 252, 0.72)',
    accentText: '#f8fafc',
    accentGlow: 'rgba(248, 250, 252, 0.34)',
    onAccent: '#020617',
    surfaceGlow: 'rgba(248, 250, 252, 0.1)',
    bg: '#090d16',
    surface: '#111827',
    surfaceElevated: '#1e293b',
    headerBg: 'rgba(9, 13, 22, 0.86)',
    borderSubtle: 'rgba(248, 250, 252, 0.26)',
    track: '#0c121e',
    textMuted: '#94a3b8',
  },
} as const satisfies Record<HubLedColor, LedThemeTokens>;

/** Returns CSS custom-property entries for the active Hub LED theme. */
export function getLedThemeCssVars(color: HubLedColor): Record<string, string> {
  const theme = LED_THEMES[color];
  return {
    '--theme-accent': theme.accent,
    '--theme-accent-hover': theme.accentHover,
    '--theme-accent-soft': theme.accentSoft,
    '--theme-accent-border': theme.accentBorder,
    '--theme-accent-text': theme.accentText,
    '--theme-accent-glow': theme.accentGlow,
    '--theme-on-accent': theme.onAccent,
    '--theme-surface-glow': theme.surfaceGlow,
    '--theme-bg': theme.bg,
    '--theme-surface': theme.surface,
    '--theme-surface-elevated': theme.surfaceElevated,
    '--theme-header-bg': theme.headerBg,
    '--theme-border-subtle': theme.borderSubtle,
    '--theme-track': theme.track,
    '--theme-text-muted': theme.textMuted,
  };
}

/** Returns React inline style object carrying the LED theme CSS variables. */
export function getLedThemeStyle(color: HubLedColor): CSSProperties {
  return getLedThemeCssVars(color) as CSSProperties;
}
