import { create } from 'zustand';

export type HudThemeId =
  | 'wakanda'
  | 'jarvis'
  | 'cyberpunk'
  | 'emerald'
  | 'crimson'
  | 'sanctum'
  | 'arctic'
  | 'ultraviolet'
  | 'obsidian';

export interface HudThemeMeta {
  id: HudThemeId;
  name: string;
  subtitle: string;
  swatchPrimary: string;
  swatchSecondary: string;
}

export const HUD_THEMES: HudThemeMeta[] = [
  {
    id: 'wakanda',
    name: 'Wakanda',
    subtitle: 'Vibranium Audio Matrix',
    swatchPrimary: '#9D4EDD',
    swatchSecondary: '#00F0FF',
  },
  {
    id: 'jarvis',
    name: 'J.A.R.V.I.S.',
    subtitle: 'Stark Mark 85 HUD',
    swatchPrimary: '#00E5FF',
    swatchSecondary: '#FFB703',
  },
  {
    id: 'cyberpunk',
    name: 'Neon Tokyo',
    subtitle: 'Cybernetic Synth Grid',
    swatchPrimary: '#FF2A85',
    swatchSecondary: '#00F5D4',
  },
  {
    id: 'emerald',
    name: 'Neural',
    subtitle: 'Bioluminescent Core',
    swatchPrimary: '#00FF9C',
    swatchSecondary: '#38BDF8',
  },
  {
    id: 'crimson',
    name: 'Solar Flare',
    subtitle: 'Arc Reactor Overdrive',
    swatchPrimary: '#FF3B5C',
    swatchSecondary: '#FF9E00',
  },
  {
    id: 'sanctum',
    name: 'Sanctum',
    subtitle: 'Mystic Mandala Matrix',
    swatchPrimary: '#FF8C00',
    swatchSecondary: '#FFD166',
  },
  {
    id: 'arctic',
    name: 'Arctic Cryo',
    subtitle: 'Sub-Zero Telemetry',
    swatchPrimary: '#38BDF8',
    swatchSecondary: '#E0F2FE',
  },
  {
    id: 'ultraviolet',
    name: 'Ultraviolet',
    subtitle: 'Concert Laser Stage',
    swatchPrimary: '#7C3AED',
    swatchSecondary: '#A3E635',
  },
  {
    id: 'obsidian',
    name: 'Royal Gold',
    subtitle: 'Obsidian Sovereign HUD',
    swatchPrimary: '#EAB308',
    swatchSecondary: '#67E8F9',
  },
];

const STORAGE_KEY = 'kasync-hud-theme-v1';

function isValidTheme(value: unknown): value is HudThemeId {
  return HUD_THEMES.some(t => t.id === value);
}

function loadTheme(): HudThemeId {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isValidTheme(saved)) return saved;
  } catch {
    // Ignore storage errors in restricted environments
  }
  return 'wakanda';
}

export function applyHudTheme(theme: HudThemeId) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
}

interface ThemeState {
  theme: HudThemeId;
  setTheme: (theme: HudThemeId) => void;
  cycleTheme: () => void;
}

const initialTheme = loadTheme();
applyHudTheme(initialTheme);

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initialTheme,
  setTheme: (theme) => {
    applyHudTheme(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Optional persistence
    }
    set({ theme });
  },
  cycleTheme: () => {
    const idx = HUD_THEMES.findIndex(t => t.id === get().theme);
    const next = HUD_THEMES[(idx + 1) % HUD_THEMES.length].id;
    get().setTheme(next);
  },
}));
