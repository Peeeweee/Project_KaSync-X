import { create } from 'zustand';

export type InstrumentMode = 'Melody' | 'Chord' | 'Song';
export type InstrumentType =
  | 'Subtractive'
  | 'FM'
  | 'Electric Piano'
  | 'Pad'
  | 'Grand Piano'
  | 'Strings'
  | 'Pluck';

/** Canonical order for keyboard (1-7) and gesture cycling. */
export const INSTRUMENT_ORDER: InstrumentType[] = [
  'Subtractive',
  'FM',
  'Electric Piano',
  'Pad',
  'Grand Piano',
  'Strings',
  'Pluck',
];

export interface EffectsState {
  reverb: boolean;
  delay: boolean;
  chorus: boolean;
  bitcrusher: boolean;
  sustain: boolean;
}

interface MusicState {
  mode: InstrumentMode;
  currentScale: string;
  currentKey: string;
  snapToScale: boolean;
  showExtendedQualities: boolean;
  currentInstrument: InstrumentType;
  effects: EffectsState;
  activeNote: string | null;
  activeQuality: string | null;
  activeBass: string | null;
  hoveredRoot: string | null;
  hoveredQuality: string | null;
  hoveredBass: string | null;
  hoveredEffect: keyof EffectsState | null;
  playingNotes: string[];
  setMusicState: (partial: Partial<MusicState> | ((prev: MusicState) => Partial<MusicState>)) => void;
  cycleInstrument: (dir: 1 | -1) => void;
}

export const useMusicStore = create<MusicState>((set) => ({
  mode: 'Melody',
  currentScale: 'Major',
  currentKey: 'C',
  snapToScale: true,
  showExtendedQualities: false,
  currentInstrument: 'Subtractive',
  effects: {
    reverb: false,
    delay: false,
    chorus: false,
    bitcrusher: false,
    sustain: false,
  },
  activeNote: null,
  activeQuality: null,
  activeBass: null,
  hoveredRoot: null,
  hoveredQuality: null,
  hoveredBass: null,
  hoveredEffect: null,
  playingNotes: [],
  setMusicState: (partial) =>
    set((state) => {
      const update = typeof partial === 'function' ? partial(state) : partial;
      if (!update || update === state) return state;
      
      // Check if any keys actually changed value
      let hasChanges = false;
      for (const key in update) {
        if (update[key as keyof typeof update] !== state[key as keyof typeof state]) {
          hasChanges = true;
          break;
        }
      }
      
      if (!hasChanges) return state;
      return { ...state, ...update };
    }),
  cycleInstrument: (dir) =>
    set((state) => {
      const idx = INSTRUMENT_ORDER.indexOf(state.currentInstrument);
      const next =
        INSTRUMENT_ORDER[(idx + dir + INSTRUMENT_ORDER.length) % INSTRUMENT_ORDER.length];
      return { ...state, currentInstrument: next };
    }),
}));
