import type { Settings, Theme } from '../types';
import { invoke } from './api';

export const THEME_PRESETS: { name: string; background: string; surface: string; accent: string }[] = [
  { name: 'Dusk', background: '#171717', surface: '#202020', accent: '#B9A3FF' },
  { name: 'Moss', background: '#121713', surface: '#1a211b', accent: '#A9D8A0' },
  { name: 'Tide', background: '#101719', surface: '#172023', accent: '#8ADDD2' },
  { name: 'Ember', background: '#181412', surface: '#211c19', accent: '#FFB38A' },
  { name: 'Rose', background: '#191316', surface: '#231b1f', accent: '#F4A7C3' },
  { name: 'Gold', background: '#171511', surface: '#211e18', accent: '#E8CE8B' },
  { name: 'Sky', background: '#11151b', surface: '#191f27', accent: '#8CBBFF' },
  { name: 'Graphite', background: '#151515', surface: '#1e1e1e', accent: '#D0D0D0' },
];

export const DEFAULT_DUSK_THEME: Theme = {
  id: 'dusk',
  name: 'Dusk',
  background: '#171717',
  surface: '#202020',
  toolbar: '#252525',
  tab: '#1d1d1d',
  tabActive: '#303030',
  tabInactive: '#1d1d1d',
  address: '#2b2b2b',
  addressText: '#F2F2F2',
  button: '#383838',
  buttonText: '#F2F2F2',
  danger: '#FF8D85',
  success: '#8FD6A5',
  card: '#303030',
  elevated: '#383838',
  hover: '#353535',
  selected: '#3a3149',
  border: '#383838',
  text: '#F2F2F2',
  textSecondary: '#C8C8C8',
  textMuted: '#a3a3a3',
  accent: '#B9A3FF',
  accentText: '#17121f',
};

function shade(hex: string, amount: number) {
  const value = hex.replace('#', '');
  if (value.length !== 6) return hex;
  const number = Number.parseInt(value, 16);
  const r = Math.max(0, Math.min(255, (number >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((number >> 8) & 0xff) + amount));
  const b = Math.max(0, Math.min(255, (number & 0xff) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

export function lightTheme(theme: Theme): Theme {
  return {
    ...theme,
    background: '#F5F4F2',
    surface: '#ECEAE7',
    toolbar: '#EFEDE9',
    tab: '#E8E5E0',
    tabActive: '#FFFFFF',
    tabInactive: '#E2DFD8',
    address: '#FFFFFF',
    addressText: '#1E1D1B',
    button: '#FFFFFF',
    buttonText: '#1E1D1B',
    danger: '#C73E35',
    success: '#2E7D4F',
    card: '#FFFFFF',
    elevated: '#FAF9F7',
    hover: '#E5E2DD',
    selected: '#E7E0F5',
    border: '#D9D5CF',
    text: '#1E1D1B',
    textSecondary: '#5E5A55',
    textMuted: '#8B867F',
    accentText: '#ffffff',
  };
}

export function resolveTheme(settings: Settings, darkSystem: boolean): Theme {
  const stored = settings.appearance.themes[settings.appearance.themeSlot];
  const theme: Theme = { ...DEFAULT_DUSK_THEME, ...(stored || {}) };
  // Bold pass: lift the old dim default greys stored in existing profiles.
  // A custom colour the owner picked stays untouched; only the exact old
  // defaults move up so muted text reads clearly without a hover.
  if (/^#aaaaaa$/i.test(theme.textSecondary || '')) theme.textSecondary = '#C8C8C8';
  if (/^#777777$/i.test(theme.textMuted || '')) theme.textMuted = '#A3A3A3';
  if (settings.appearance.mode === 'light') return lightTheme(theme);
  if (settings.appearance.mode === 'system' && !darkSystem) return lightTheme(theme);
  return theme;
}

export function applyTheme(settings: Settings) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const theme = resolveTheme(settings, media.matches);
  const root = document.documentElement;
  const isLight =
    settings.appearance.mode === 'light' ||
    (settings.appearance.mode === 'system' && !media.matches);
  const fontFamilies: Record<string, string> = {
    system: '"Segoe UI Variable", "Segoe UI", Inter, system-ui, sans-serif',
    humanist: '"Segoe UI", "Trebuchet MS", Candara, sans-serif',
    rounded: '"Segoe UI Variable", "Nunito", "Segoe UI", sans-serif',
    mono: '"Cascadia Code", "SFMono-Regular", Consolas, monospace',
  };
  const values: Record<string, string> = {
    '--font-ui': fontFamilies[settings.appearance.fontFamily || 'system'],
    '--bg': theme.background,
    '--surface': theme.surface,
    '--toolbar': theme.toolbar,
    '--tab': theme.tab,
    '--tab-active': theme.tabActive,
    '--tab-inactive': theme.tabInactive || theme.tab,
    '--address': theme.address,
    '--address-text': theme.addressText || theme.text,
    '--button': theme.button || theme.elevated,
    '--button-text': theme.buttonText || theme.text,
    '--danger': theme.danger || '#FF8D85',
    '--success': theme.success || '#8FD6A5',
    '--card': theme.card,
    '--elevated': theme.elevated,
    '--hover': theme.hover,
    '--selected': theme.selected,
    '--border': theme.border,
    '--text': theme.text,
    '--text-secondary': theme.textSecondary,
    '--text-muted': theme.textMuted,
    '--accent': theme.accent,
    '--accent-text': theme.accentText,
    '--accent-soft': `${theme.accent}22`,
    '--shadow': isLight ? 'rgba(40,35,30,.14)' : 'rgba(0,0,0,.38)',
    '--radius': `${settings.appearance.radius}px`,
    '--tab-height': `${settings.appearance.tabHeight}px`,
  };
  for (const [key, value] of Object.entries(values)) root.style.setProperty(key, value);
  root.style.colorScheme = isLight ? 'light' : 'dark';
  root.dataset.reducedMotion = String(settings.appearance.reducedMotion);
  // Chrome and page share one theme (Bug 4): push the resolved colours to
  // the main process so the window (and every page view) bg matches.
  invoke('ui:theme', { background: theme.background, toolbar: theme.toolbar }).catch(() => {});
}

export function hexToRgb(hex: string) {
  const value = hex.replace('#', '');
  if (value.length !== 6) return { r: 0, g: 0, b: 0 };
  const number = Number.parseInt(value, 16);
  return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255 };
}

export function rgbToHex(r: number, g: number, b: number) {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n || 0)));
  return `#${((clamp(r) << 16) | (clamp(g) << 8) | clamp(b)).toString(16).padStart(6, '0')}`;
}

export function isHex(value: string) {
  return /^#?[0-9a-f]{6}$/i.test(value.trim());
}

export function normalizeHex(value: string) {
  const trimmed = value.trim();
  if (!isHex(trimmed)) return null;
  return trimmed.startsWith('#') ? trimmed.toUpperCase() : `#${trimmed.toUpperCase()}`;
}

export function readableDomain(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'dusk:') return 'Dusk start';
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function shortcutForUrl(url: string, title?: string) {
  return {
    id: `shortcut-${Math.random().toString(36).slice(2)}`,
    title: title || readableDomain(url),
    url,
  };
}

export { shade };
