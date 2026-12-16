import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import * as Tone from 'tone';
import { applyMasterVolume } from './audio/transitions';
import { CameraFeed } from './components/CameraFeed';
import { CanvasOverlay } from './components/CanvasOverlay';
import { RootWheel } from './components/RootWheel';
import { QualityWheel } from './components/QualityWheel';
import { SongPalette } from './components/SongPalette';
import { TransportBar } from './components/TransportBar';
import { Visualizer } from './components/Visualizer';
import { MixerPanel } from './components/MixerPanel';
import { InstrumentPanel } from './components/InstrumentPanel';
import { TutorialOverlay } from './components/TutorialOverlay';
import { ToastContainer } from './components/ToastContainer';
import { SessionPanel } from './components/SessionPanel';
import { CenterReadout } from './components/CenterReadout';
import { VolumeRing } from './components/VolumeRing';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { HUD_THEMES, useThemeStore } from './store/themeStore';
import { looperService } from './looper/recorder';
import { useMusicStore, INSTRUMENT_ORDER } from './store/musicState';
import { useSongStore } from './store/songStore';
import { useLooperStore } from './store/looperState';
import { usePerformanceMonitor } from './hooks/usePerformanceMonitor';
import { useInstrumentGesture } from './hooks/useInstrumentGesture';
import { useAudioTrigger } from './hooks/useAudioTrigger';
import { useMidi } from './hooks/useMidi';
import { useSongTransport } from './hooks/useSongTransport';
import { useSessionStore } from './store/sessionState';
import { useTrackingSettingsStore } from './store/trackingSettings';
import { saveAutosave } from './session/sessionManager';
import { toast } from './store/toastStore';
import { useArrangementStore } from './store/arrangementState';
import { useMidiStore } from './midi/midiManager';
import './index.css';

const SongPanel = lazy(() => import('./components/SongPanel').then(module => ({ default: module.SongPanel })));
const MidiPanel = lazy(() => import('./components/MidiPanel').then(module => ({ default: module.MidiPanel })));
const ArrangementPanel = lazy(() => import('./components/ArrangementPanel').then(module => ({ default: module.ArrangementPanel })));

function App() {
  const [audioStarted, setAudioStarted] = useState(false);
  const isLowPerf = usePerformanceMonitor();
  const mode = useMusicStore(state => state.mode);
  const songPanelOpen = useSongStore(state => state.isSongPanelOpen);
  const midiPanelOpen = useMidiStore(state => state.isPanelOpen);
  const arrangementOpen = useArrangementStore(state => state.isOpen);
  const activeThemeId = useThemeStore(state => state.theme);
  const activeTheme = HUD_THEMES.find(t => t.id === activeThemeId) ?? HUD_THEMES[0];

  // ── Hand-gesture instrument switching ──
  useInstrumentGesture();

  // ── MIDI (input, output, clock, learn) ──
  useMidi();
  useSongTransport();

  // ── Keyboard instrument switching ──
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore when typing in an input / select / textarea
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      const store = useMusicStore.getState();
      const songStore = useSongStore.getState();

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (saveAutosave()) toast.success('Project saved locally.');
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        const looper = useLooperStore.getState();
        const armedId = looper.tracks.find(track => track.isArmed)?.id;
        if (armedId !== undefined) {
          if (e.shiftKey) looper.redoTrack(armedId);
          else looper.undoTrack(armedId);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        const looper = useLooperStore.getState();
        const armedId = looper.tracks.find(track => track.isArmed)?.id;
        if (armedId !== undefined) looper.redoTrack(armedId);
        return;
      }

      if (e.key === 'Escape') {
        useArrangementStore.getState().setOpen(false);
        useSessionStore.getState().setPanelOpen(false);
        useTrackingSettingsStore.getState().setPanelOpen(false);
        if (useMidiStore.getState().isPanelOpen) useMidiStore.getState().togglePanel();
        if (songStore.isSongPanelOpen) songStore.toggleSongPanel();
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        const session = useSessionStore.getState();
        session.setPanelOpen(!session.isPanelOpen);
        return;
      }

      if (!e.repeat && e.code === 'Space') {
        e.preventDefault();
        const looper = useLooperStore.getState();
        looper.setTransportState({ isPlaying: !looper.isPlaying });
        return;
      }

      if (!e.repeat && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        looperService.toggleRecording();
        return;
      }

      if (!e.repeat && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        const looper = useLooperStore.getState();
        looper.setTransportState({ metronomeEnabled: !looper.metronomeEnabled });
        return;
      }

      // Song Mode section navigation
      if (store.mode === 'Song') {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          songStore.nextSection();
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          songStore.prevSection();
          return;
        }
      }

      // Keys 1–7: direct instrument pick
      const directMap: Record<string, number> = { '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, '6': 5, '7': 6 };
      if (e.key in directMap) {
        e.preventDefault();
        store.setMusicState({ currentInstrument: INSTRUMENT_ORDER[directMap[e.key]] });
        return;
      }

      // Tab / Shift+Tab: cycle
      if (e.key === 'Tab') {
        e.preventDefault();
        store.cycleInstrument(e.shiftKey ? -1 : 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleStartAudio = useCallback(async () => {
    await looperService.startAudioContext();
    setAudioStarted(true);
  }, []);

  // ── Audio trigger (direct store subscription — bypasses React render cycle) ──
  useAudioTrigger(audioStarted);

  // Volume reaches the audio graph directly, without waiting for a React render.
  useEffect(() => {
    applyMasterVolume(useLooperStore.getState().masterVolume);
    return useLooperStore.subscribe((state, previous) => {
      if (state.masterVolume !== previous.masterVolume) applyMasterVolume(state.masterVolume);
    });
  }, []);

  // Ensure AudioContext is unlocked and resumed on ANY user interaction (click, tap, keypress)
  useEffect(() => {
    const resumeAudio = async () => {
      try {
        if (!audioStarted) {
          await looperService.startAudioContext();
          setAudioStarted(true);
        } else if (Tone.context.state !== 'running') {
          await Tone.context.resume();
        }
      } catch {
        // Ignore
      }
    };
    window.addEventListener('pointerdown', resumeAudio, { passive: true });
    window.addEventListener('keydown', resumeAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', resumeAudio);
      window.removeEventListener('keydown', resumeAudio);
    };
  }, [audioStarted]);

  return (
    <main className="kasync-app relative flex h-screen w-full items-center justify-center bg-[var(--color-bg)] overflow-hidden">
      <CameraFeed />
      <CanvasOverlay />
      {/* Cinema FUI top visor telemetry rail (pure static hairline, zero GPU cost) */}
      <div className="kasync-visor-rail pointer-events-none absolute inset-x-6 top-[3.55rem] z-[35] hidden xl:block" aria-hidden="true" />
      <TransportBar />
      <Visualizer />
      <MixerPanel />
      <InstrumentPanel />
      
      {audioStarted && (
        <>
          {mode !== 'Song' && (
            <>
              <RootWheel />
              <QualityWheel />
            </>
          )}
          {mode === 'Song' && <SongPalette />}
          <VolumeRing />
          <VolumeRing kind="effects" />
          {songPanelOpen && <Suspense fallback={<PanelLoading />}><SongPanel /></Suspense>}
        </>
      )}

      {/* Center Readout (Wakandan Holographic Core) */}
      <CenterReadout />
      
      {!audioStarted && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <button 
            onClick={handleStartAudio}
            className="px-8 py-4 text-2xl font-bold tracking-widest uppercase text-[var(--color-bg)] bg-[var(--color-primary)] hover:bg-[var(--color-primary-glow)] transition-colors shadow-[0_0_20px_var(--color-primary-glow)] pointer-events-auto beveled-panel"
          >
            Initialize Audio Engine
          </button>
        </div>
      )}



      {/* Header Logo (Premium Wakandan HUD Style) */}
      <div className="kasync-logo absolute top-8 left-8 z-40 pointer-events-none flex items-center gap-4">
        {/* Geometric Hexagon Icon */}
        <div className="relative w-10 h-10 flex items-center justify-center">
          <div className="absolute inset-0 border-[1.5px] border-[var(--color-primary)] opacity-40 rotate-45"></div>
          <div className="absolute inset-1 border-[1.5px] border-[var(--color-secondary)] opacity-80 rotate-12"></div>
          <div className="w-2 h-2 bg-[var(--color-secondary)] shadow-[0_0_10px_var(--color-secondary)] rotate-45"></div>
        </div>
        
        {/* Vertical Divider */}
        <div className="w-[1px] h-10 bg-gradient-to-b from-transparent via-[var(--color-secondary)] to-transparent opacity-50"></div>
        
        {/* Typography */}
        <div className="flex flex-col">
          <h1 className="text-2xl font-light tracking-[0.4em] text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.3)]">
            K A S Y N C<span className="font-bold text-[var(--color-secondary)] ml-1 drop-shadow-[0_0_15px_var(--color-secondary)]">.X</span>
          </h1>
          <div className="flex items-center gap-2 mt-1">
            <div className="h-[1px] w-6 bg-[var(--color-primary)] opacity-60"></div>
            <p className="text-[7px] tracking-[0.4em] text-[var(--color-primary-glow)] font-bold uppercase opacity-80">
              {activeTheme.subtitle}
            </p>
          </div>
        </div>
      </div>
      
      <TutorialOverlay />
      {midiPanelOpen && <Suspense fallback={<PanelLoading />}><MidiPanel /></Suspense>}
      <ToastContainer />
      <ThemeSwitcher />
      <SessionPanel />
      {arrangementOpen && <Suspense fallback={<PanelLoading />}><ArrangementPanel /></Suspense>}
      <div className="sr-only" aria-live="polite">
        Transport {isLowPerf ? 'performance protection enabled' : 'ready'}.
      </div>
    </main>
  );
}

export default App;

function PanelLoading() {
  return <div role="status" className="absolute top-20 right-6 z-[100] bg-black/90 p-4 text-sm text-white">Opening controls…</div>;
}
