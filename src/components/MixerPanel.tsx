import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLooperStore } from '../store/looperState';
import type { InstrumentType } from '../store/musicState';
import { exportMIDI } from '../looper/midiExport';
import { exportAudioWav } from '../looper/audioExport';
import { WakandanSelect } from './WakandanSelect';
import { useMidiStore } from '../midi/midiManager';
import { useArrangementStore } from '../store/arrangementState';

const INSTRUMENTS: InstrumentType[] = [
  'Subtractive',
  'FM',
  'Electric Piano',
  'Pad',
  'Grand Piano',
  'Strings',
  'Pluck',
];

export function MixerPanel() {
  const { tracks, setTrackProperty, armTrack, clearTrackEvents, isGlobalRecording, bpm, loopBars, beatsPerBar } = useLooperStore(useShallow(s => ({
    tracks: s.tracks, setTrackProperty: s.setTrackProperty, armTrack: s.armTrack, clearTrackEvents: s.clearTrackEvents,
    isGlobalRecording: s.isGlobalRecording, bpm: s.bpm, loopBars: s.loopBars, beatsPerBar: s.beatsPerBar,
  })));
  const [isExportingWav, setIsExportingWav] = useState(false);
  const { isPanelOpen, togglePanel } = useMidiStore();
  const toggleArrangement = useArrangementStore(state => state.toggle);

  const handleExportMidi = () => {
    exportMIDI(tracks, bpm);
  };

  const handleExportWav = async () => {
    setIsExportingWav(true);
    // Allow React state to update UI before heavy audio rendering starts
    setTimeout(async () => {
      await exportAudioWav(tracks, bpm, loopBars, beatsPerBar);
      setIsExportingWav(false);
    }, 50);
  };

  return (
    <aside className="kasync-mixer absolute top-[110px] left-8 z-40 flex flex-col gap-2 pointer-events-none w-48" aria-label="Looper mixer">
      
      {/* Sleek Export Header */}
      <div className="kasync-rail-heading pointer-events-auto">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-[var(--color-metal-light)] font-display font-bold uppercase tracking-widest whitespace-nowrap" style={{ fontSize: '10px' }}>Master <span className="text-[var(--color-primary-glow)]">Out</span></span>
          <div className="flex gap-[3px]">
          <button
            onClick={toggleArrangement}
            title="Open Arrangement Studio"
            className="px-1.5 py-0.5 text-[8px] font-display font-bold leading-none uppercase tracking-widest rounded-sm bg-[#00f0ff]/10 text-[#00f0ff] hover:bg-[#00f0ff]/20 transition-colors border border-transparent hover:border-[#00f0ff]/40" style={{ fontSize: '8px' }}
          >
            Edit
          </button>
          <button
            onClick={handleExportMidi}
            className="px-1.5 py-0.5 text-[8px] font-display font-bold leading-none uppercase tracking-widest rounded-sm bg-[var(--color-metal)] text-[var(--color-metal-light)] hover:text-white transition-colors border border-transparent hover:border-white/20" style={{ fontSize: '8px' }}
          >
            MIDI
          </button>
          <button
            onClick={handleExportWav}
            disabled={isExportingWav}
            aria-label={isExportingWav ? 'Exporting WAV' : 'Export WAV'}
            aria-busy={isExportingWav}
            className={`px-1.5 py-0.5 text-[8px] font-display font-bold leading-none uppercase tracking-widest rounded-sm transition-all flex items-center justify-center min-w-[28px] border border-transparent ${
              isExportingWav 
                ? 'bg-[var(--color-highlight)] text-black cursor-wait' 
                : 'bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-glow)] hover:border-[var(--color-primary-glow)]'
            }`}
            style={{ fontSize: '8px' }}
          >
            {isExportingWav ? (
              <div className="w-2 h-2 border border-black border-t-transparent rounded-full animate-spin"></div>
            ) : (
              'WAV'
            )}
          </button>
          {/* MIDI Config toggle */}
          <button
            onClick={togglePanel}
            aria-label="MIDI input and output settings"
            aria-expanded={isPanelOpen}
            title="MIDI I/O Settings"
            className={`w-[16px] h-[12px] text-[6px] flex items-center justify-center rounded-sm transition-all border ${
              isPanelOpen
                ? 'bg-[#00f0ff]/15 text-[#00f0ff] border-[#00f0ff]/40 shadow-[0_0_8px_rgba(0,240,255,0.3)]'
                : 'bg-[var(--color-metal)] text-[var(--color-highlight)] border-transparent hover:border-[var(--color-highlight)]/40 hover:text-[var(--color-highlight)]'
            }`}
          >
            ⚡
          </button>
        </div>
      </div>
    </div>

      <div className="kasync-mixer-tracks flex flex-col gap-1.5 overflow-y-auto overflow-x-hidden max-h-[calc(100vh-280px)] custom-scrollbar">
        {tracks.map((track) => (
          <div 
            key={track.id} 
            data-armed={track.isArmed}
            className={`kasync-mixer-track pointer-events-auto flex w-full min-w-0 items-center gap-2 overflow-hidden bg-black/60 backdrop-blur-xl border-l-2 border-t border-r border-b border-t-[var(--color-metal-dark)] border-r-[var(--color-metal-dark)] border-b-[var(--color-metal-dark)] rounded-r-md px-2 py-1 shadow-lg transition-all hover:bg-black/80 group ${track.isArmed ? 'border-l-[var(--color-primary-glow)] bg-black/80' : 'border-l-[var(--color-metal-light)]'}`}
          >
          {/* Track Number & Arm */}
          <button
            aria-label={`Arm Track ${track.id + 1}`}
            title={`Arm Track ${track.id + 1}`}
            aria-pressed={track.isArmed}
            onClick={() => armTrack(track.id)}
            className={`w-5 h-5 shrink-0 rounded flex items-center justify-center font-bold text-[9px] transition-all ${
              track.isArmed 
                ? isGlobalRecording 
                  ? 'bg-[var(--color-highlight)] text-black shadow-[0_0_10px_var(--color-highlight)]' 
                  : 'bg-[var(--color-primary)] text-white shadow-[0_0_8px_var(--color-primary-glow)]'
                : 'bg-transparent border border-[var(--color-metal)] text-[var(--color-metal-light)] group-hover:text-white'
            }`}
          >
            {track.id + 1}
          </button>

          {/* Instrument Selector */}
          <WakandanSelect 
            aria-label={`Select Instrument for Track ${track.id + 1}`}
            title={track.instrument}
            value={track.instrument}
            onChange={(e) => setTrackProperty(track.id, 'instrument', e.target.value as InstrumentType)}
            className="w-16 min-w-0 flex-1 text-[10px]"
            color="var(--color-primary-glow)"
            style={{ fontSize: '10px' }}
          >
            {INSTRUMENTS.map(i => <option key={i} value={i} className="bg-[var(--color-bg)] tracking-normal">{i}</option>)}
          </WakandanSelect>

          {/* Mute / Solo */}
          <div className="kasync-track-switches flex gap-1 shrink-0 ml-auto">
            <button
              aria-label={`Mute Track ${track.id + 1}`}
              title="Mute track"
              aria-pressed={track.isMuted}
              onClick={() => setTrackProperty(track.id, 'isMuted', !track.isMuted)}
              className={`w-4 h-4 rounded-sm text-[8px] font-bold flex items-center justify-center transition-all ${track.isMuted ? 'bg-[var(--color-danger)] text-white shadow-[0_0_5px_var(--color-danger)]' : 'bg-[var(--color-metal)] text-[var(--color-metal-light)] hover:text-white'}`}
            >
              M
            </button>
            <button
              aria-label={`Solo Track ${track.id + 1}`}
              title="Solo track"
              aria-pressed={track.isSoloed}
              onClick={() => setTrackProperty(track.id, 'isSoloed', !track.isSoloed)}
              className={`w-4 h-4 rounded-sm text-[8px] font-bold flex items-center justify-center transition-all ${track.isSoloed ? 'bg-[var(--color-highlight)] text-black shadow-[0_0_5px_var(--color-highlight)]' : 'bg-[var(--color-metal)] text-[var(--color-metal-light)] hover:text-white'}`}
            >
              S
            </button>
          </div>

          <div className="w-px h-4 bg-[var(--color-metal)] shrink-0 mx-0.5"></div>

          {/* Volume */}
          <input 
            aria-label={`Volume Track ${track.id + 1}`}
            type="range" 
            min="0" 
            max="1" 
            step="0.01" 
            value={track.volume}
            onChange={(e) => setTrackProperty(track.id, 'volume', parseFloat(e.target.value))}
            className="w-12 h-1 shrink-0 accent-[var(--color-primary-glow)] bg-[var(--color-metal)] rounded-full appearance-none outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:h-2 [&::-webkit-slider-thumb]:bg-[var(--color-primary-glow)] [&::-webkit-slider-thumb]:rounded-full"
          />
          <button
            aria-label={`Clear Track ${track.id + 1}`}
            disabled={track.events.length === 0 || isGlobalRecording}
            onClick={() => clearTrackEvents(track.id)}
            title={`${track.events.length} recorded event${track.events.length === 1 ? '' : 's'} · Clear`}
            className="w-4 text-[8px] text-[var(--color-metal-light)] hover:text-[var(--color-danger)] disabled:opacity-20"
          >
            ×
          </button>
        </div>
      ))}
      </div>
    </aside>
  );
}
