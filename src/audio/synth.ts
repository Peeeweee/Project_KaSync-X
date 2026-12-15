import { rampLiveParameter } from './transitions';
import * as Tone from 'tone';
import { effectDialSettings, useEffectDialStore } from '../store/effectDial';
import { queueReverbDecay } from './effectDial';
import { useMusicStore } from '../store/musicState';
import { usePerformanceStore } from '../diagnostics/performanceState';
import { WorkletChordSynth } from './workletSynth';
import type { InstrumentType, EffectsState } from '../store/musicState';

// Live voices use immediate attack/release, with a watchdog for lost release events.
// A gate after the effects provides a click-free choke that stays closed until a new attack.

const INSTRUMENT_RELEASE: Record<InstrumentType, number> = {
  Subtractive: 0.22,
  FM: 0.28,
  'Electric Piano': 0.35,
  Pad: 0.55,
  'Grand Piano': 0.38,
  Strings: 0.48,
  Pluck: 0.16,
};

const FALLBACK_RELEASE_MS = 8000;

export class InstrumentService {
  private synth: Tone.PolySynth;
  private workletSynth: WorkletChordSynth | null = null;
  private disposed = false;
  private limiter: Tone.Limiter;
  private outputGate: Tone.Gain;
  private voiceRelease = 0.22;
  private currentEffectsState: EffectsState | null = null;
  private currentNotes: string[] = [];
  private isPlaying: boolean = false;
  private sustainEnabled = false;
  private pendingSustainRelease = false;
  private attackCount = 0;
  private dryMeter: Tone.Meter | null = null;
  private outputMeter: Tone.Meter | null = null;
  
  // Failsafe watchdog to prevent hanging notes if release is missed
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;

  private chorus: Tone.Chorus | null = null;
  private bitcrusher: Tone.BitCrusher | null = null;
  private delay: Tone.FeedbackDelay | null = null;
  private reverb: Tone.Reverb | null = null;

  // AudioContext watchdog — resumes if browser auto-suspends it
  private unsubscribeMusicStore: () => void;
  private unsubscribeEffectDial: () => void;

  constructor() {
    this.limiter = new Tone.Limiter(-3).toDestination();
    this.outputGate = new Tone.Gain(1).connect(this.limiter); // -3dBFS ceiling keeps peaks pristine without clipping

    // Effects (chorus, bitcrusher, delay, reverb) are created lazily on first enable
    // so dry chord playback runs straight through synth -> outputGate -> limiter.
    this.synth = this.buildSynth(useMusicStore.getState().currentInstrument);
    this.reconnectSignalChain();
    void this.initWorkletEngine();

    // AudioContext watchdog — auto-resumes if the browser suspends it
    this.unsubscribeMusicStore = useMusicStore.subscribe((state, prevState) => {
      if (state.currentInstrument !== prevState.currentInstrument) {
        this.switchInstrument(state.currentInstrument);
      }
    });
    this.unsubscribeEffectDial = useEffectDialStore.subscribe(() => {
      const fx = this.currentEffectsState;
      if (fx && (fx.reverb || fx.delay || fx.chorus || fx.bitcrusher)) this.setEffects(fx);
    });
  }

  private buildSynth(type: InstrumentType): Tone.PolySynth {
    // Dispose old synth if switching
    if (this.synth) {
      this.workletSynth?.releaseAll(0.006);
    this.synth.releaseAll(Tone.immediate());
      this.synth.disconnect();
      this.synth.dispose();
    }

    this.voiceRelease = INSTRUMENT_RELEASE[type];
    let synth: Tone.PolySynth;

    switch (type) {
      case 'FM':
        // Warm FM bell — gentle modulation, clear attack
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fmsine2', modulationIndex: 3, harmonicity: 1.5 },
          envelope: { attack: 0.008, decay: 0.3, sustain: 0.5, release: 0.28 },
        });
        break;
      case 'Electric Piano':
        // Rhodes-style: fast attack, long decay, low sustain
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fmsine4', modulationIndex: 8, harmonicity: 3.5 },
          envelope: { attack: 0.005, decay: 0.8, sustain: 0.1, release: 0.35 },
        });
        break;
      case 'Pad':
        // Lush pad — responsive attack, smooth release
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'amsine4', harmonicity: 2 },
          envelope: { attack: 0.045, decay: 0.25, sustain: 0.82, release: 0.55 },
        });
        break;
      case 'Grand Piano':
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle4' },
          envelope: { attack: 0.003, decay: 0.65, sustain: 0.18, release: 0.38 },
        });
        break;
      case 'Strings':
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fatsawtooth', count: 2, spread: 18 },
          envelope: { attack: 0.07, decay: 0.2, sustain: 0.86, release: 0.48 },
        });
        break;
      case 'Pluck':
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.002, decay: 0.22, sustain: 0.04, release: 0.16 },
        });
        break;
      case 'Subtractive':
      default:
        // Classic analog-style sawtooth — warm and musical
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.006, decay: 0.15, sustain: 0.6, release: 0.22 },
        });
        break;
    }
    synth.maxPolyphony = 16;
    synth.volume.value = -8; // Loud, clear, punchy volume with headroom for chords
    return synth;
  }

  private async initWorkletEngine() {
    try {
      const rawContext = (Tone.context as { rawContext?: unknown } | undefined)?.rawContext ?? null;
      const engine = await WorkletChordSynth.create(rawContext, useMusicStore.getState().currentInstrument);
      if (!engine) return;
      if (this.disposed) {
        engine.dispose();
        return;
      }
      this.workletSynth = engine;
      this.reconnectSignalChain();
      if (this.isPlaying && this.currentNotes.length > 0) {
        this.synth.releaseAll(Tone.immediate());
        this.workletSynth.triggerAttack(this.currentNotes, 0.8);
      }
    } catch {
      // Keep Tone.PolySynth fallback if AudioWorklet initialization is unavailable.
    }
  }

  private reconnectSignalChain() {
    this.synth.disconnect();
    this.workletSynth?.disconnect();
    const activeEffects = [this.chorus, this.bitcrusher, this.delay, this.reverb].filter(
      (node): node is NonNullable<typeof node> => node !== null,
    );
    for (const effect of activeEffects) effect.disconnect();
    const firstStage = activeEffects[0] ?? this.outputGate;
    if (activeEffects.length === 0) {
      this.synth.connect(this.outputGate);
    } else {
      this.synth.chain(...activeEffects, this.outputGate);
    }
    if (this.workletSynth) {
      Tone.connect(this.workletSynth.audioNode, firstStage);
    }
    if (this.dryMeter) {
      this.synth.connect(this.dryMeter);
      if (this.workletSynth) Tone.connect(this.workletSynth.audioNode, this.dryMeter);
    }
  }

  private resetWatchdog() {
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    this.watchdogTimer = setTimeout(() => {
      this.releaseVoices();
    }, FALLBACK_RELEASE_MS);
  }

  public keepAlive() {
    if (this.isPlaying) this.resetWatchdog();
  }

  public getAudioStatus() {
    return {
      attacks: this.attackCount,
      activeVoices: this.workletSynth ? this.workletSynth.activeVoices : this.synth.activeVoices,
      engine: this.workletSynth ? 'worklet' : 'polysynth',
      gate: this.outputGate.gain.value, playing: this.isPlaying,
      dryDb: this.meterDb(this.dryMeter), outputDb: this.meterDb(this.outputMeter),
    };
  }

  private meterDb(meter: Tone.Meter | null) {
    if (!meter) return null;
    const value = meter.getValue();
    return Array.isArray(value) ? Math.max(...value) : value;
  }

  public startAudioMonitor() {
    if (this.dryMeter) return;
    this.dryMeter = new Tone.Meter({ smoothing: 0 });
    this.outputMeter = new Tone.Meter({ smoothing: 0 });
    this.synth.connect(this.dryMeter);
    if (this.workletSynth) Tone.connect(this.workletSynth.audioNode, this.dryMeter);
    this.limiter.connect(this.outputMeter);
  }

  public stopAudioMonitor() {
    if (this.dryMeter) {
      this.synth.disconnect(this.dryMeter);
      if (this.workletSynth) this.reconnectSignalChain();
    }
    if (this.outputMeter) this.limiter.disconnect(this.outputMeter);
    this.dryMeter?.dispose();
    this.outputMeter?.dispose();
    this.dryMeter = null;
    this.outputMeter = null;
  }

  private switchInstrument(newInstrument: InstrumentType) {
    const startedAt = performance.now();
    if (this.workletSynth) {
      this.voiceRelease = INSTRUMENT_RELEASE[newInstrument];
      this.workletSynth.setInstrument(newInstrument);
      usePerformanceStore.setState({ instrumentSwitchMs: performance.now() - startedAt });
      return;
    }
    const monitored = this.dryMeter !== null;
    this.stopAudioMonitor();
    const wasPlaying = this.isPlaying;
    const notes = [...this.currentNotes];
    this.releaseVoices();
    this.synth = this.buildSynth(newInstrument);
    this.reconnectSignalChain();
    if (monitored) this.startAudioMonitor();
    if (wasPlaying && notes.length > 0) {
      this.triggerChord(notes, 0.7);
    }
    usePerformanceStore.setState({ instrumentSwitchMs: performance.now() - startedAt });
  }

  public triggerChord(notes: string[], velocity: number) {
    // Auto-resume AudioContext if browser suspended it — safe to call repeatedly
    if (Tone.context.state !== 'running') {
      Tone.context.resume().catch(() => {});
    }



    // Musically audible velocity (0.6 to 1.0)
    const safeVelocity = Math.max(0.6, Math.min(1.0, 0.4 + velocity * 0.6));

    // Sort both arrays so comparison is order-independent
    const sortedNew     = [...notes].sort();
    const sortedCurrent = [...this.currentNotes].sort();
    const notesChanged  =
      sortedNew.length !== sortedCurrent.length ||
      !sortedNew.every((v, i) => v === sortedCurrent[i]);

    // Same chord already playing — do nothing
    if (!notesChanged && this.isPlaying) {
      this.pendingSustainRelease = false;
      this.resetWatchdog();
      return;
    }

    const eventTime = Tone.immediate();
    // Tone's ramp holds the in-flight value before retargeting. Cancelling first
    // would erase that ramp and can snap a fast cut/resume back to its start.
    this.outputGate.gain.rampTo(1, 0.006, eventTime);
    const notesToRelease = this.currentNotes.filter(note => !notes.includes(note));
    const notesToAttack = notes.filter(note => !this.currentNotes.includes(note));
    const isChordTransfer = notesToRelease.length > 0 && notesToAttack.length > 0 && !this.sustainEnabled;
    if (notesToRelease.length > 0) {
      const transferRelease = isChordTransfer ? Math.min(this.voiceRelease, 0.06) : this.voiceRelease;
      if (this.workletSynth) {
        this.workletSynth.triggerRelease(notesToRelease, transferRelease);
      } else {
        if (isChordTransfer) {
          // Free outgoing chord voices quickly so rapid chord transfers do not pile up polyphony.
          this.synth.set({ envelope: { release: transferRelease } });
        }
        this.synth.triggerRelease(notesToRelease, eventTime);
        if (isChordTransfer) {
          this.synth.set({ envelope: { release: this.voiceRelease } });
        }
      }
    }

    this.currentNotes = [...notes];
    this.isPlaying    = true;
    this.pendingSustainRelease = false;

    // Live input should bypass Tone's scheduler look-ahead.
    if (notesToAttack.length > 0) {
      if (this.workletSynth) {
        this.workletSynth.triggerAttack(notesToAttack, safeVelocity);
      } else {
        this.synth.triggerAttack(notesToAttack, eventTime, safeVelocity);
      }
      this.attackCount++;
    }
    this.resetWatchdog();
  }

  public releaseChord(gradual: boolean = false, choke: boolean = false) {
    void gradual;
    if (this.sustainEnabled && this.isPlaying && !choke) {
      this.pendingSustainRelease = true;
      return;
    }
    this.releaseVoices(choke);
  }

  private releaseVoices(choke: boolean = false) {
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    
    const eventTime = Tone.immediate();
    if (choke) {
      // Gate the entire live signal, including delay/reverb tails. Never reopen on a timer.
      this.outputGate.gain.rampTo(0, 0.006, eventTime);
    }
    if (this.isPlaying) {
      if (this.workletSynth) {
        this.workletSynth.releaseAll(choke ? 0.006 : this.voiceRelease);
      } else {
        // Shorten release before scheduling note-offs so old pad voices cannot return on retrigger.
        if (choke) this.synth.set({ envelope: { release: 0.006 } });
        if (this.currentNotes.length > 0) this.synth.triggerRelease(this.currentNotes, eventTime);
        this.synth.releaseAll(eventTime);
        if (choke) this.synth.set({ envelope: { release: this.voiceRelease } });
      }
    }

    this.isPlaying    = false;
    this.currentNotes = [];
    this.pendingSustainRelease = false;
  }

  /** Emergency voice panic — rebuilds the synth entirely to clear all stuck voices. */
  public panic() {
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    this.workletSynth?.releaseAll(0.006);
    this.synth.releaseAll(Tone.immediate());
    this.isPlaying    = false;
    this.currentNotes = [];
    this.pendingSustainRelease = false;
  }

  private ensureEffectNodes(state: EffectsState): boolean {
    let created = false;
    if (state.chorus && !this.chorus) {
      this.chorus = new Tone.Chorus(4, 2.5, 0.4).start();
      this.chorus.wet.value = 0;
      created = true;
    }
    if (state.bitcrusher && !this.bitcrusher) {
      this.bitcrusher = new Tone.BitCrusher(16);
      this.bitcrusher.wet.value = 0;
      created = true;
    }
    if (state.delay && !this.delay) {
      this.delay = new Tone.FeedbackDelay('8n', 0.35);
      this.delay.wet.value = 0;
      created = true;
    }
    if (state.reverb && !this.reverb) {
      this.reverb = new Tone.Reverb({ decay: effectDialSettings().decay, preDelay: 0.05 });
      this.reverb.wet.value = 0;
      created = true;
    }
    return created;
  }

  public setEffects(state: EffectsState) {
    this.currentEffectsState = state;
    const wasSustaining = this.sustainEnabled;
    this.sustainEnabled = state.sustain;
    if (this.ensureEffectNodes(state)) {
      this.reconnectSignalChain();
    }
    const rampTime = 0.1;
    const dial = effectDialSettings();
    if (this.chorus) {
      rampLiveParameter(this.chorus.wet, state.chorus ? Math.min(1, 0.5 * dial.amount) : 0, rampTime);
    }
    if (this.bitcrusher) {
      rampLiveParameter(this.bitcrusher.wet, state.bitcrusher ? Math.min(1, 0.7 * dial.amount) : 0, rampTime);
    }
    if (this.delay) {
      rampLiveParameter(this.delay.wet, state.delay ? Math.min(1, 0.4 * dial.amount) : 0, rampTime);
      rampLiveParameter(this.delay.feedback, dial.feedback, rampTime);
    }
    if (state.reverb && this.reverb) {
      rampLiveParameter(this.reverb.wet, Math.min(1, 0.6 * dial.amount), rampTime);
      queueReverbDecay(this.reverb, dial.decay);
    } else if (this.reverb) {
      rampLiveParameter(this.reverb.wet, 0, rampTime);
    }
    if (wasSustaining && !this.sustainEnabled && this.pendingSustainRelease) {
      this.releaseVoices();
    }
  }

  public triggerNote(note: string, velocity: number) {
    this.triggerChord([note], velocity);
  }

  public releaseNote(gradual: boolean = false, choke: boolean = false) {
    this.releaseChord(gradual, choke);
  }

  public connectRecorder(recorder: Tone.Recorder) {
    this.limiter.connect(recorder);
  }

  public dispose() {
    this.disposed = true;
    this.stopAudioMonitor();
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    this.unsubscribeMusicStore();
    this.unsubscribeEffectDial();
    this.workletSynth?.dispose();
    this.workletSynth = null;
    this.synth.releaseAll();
    this.synth.dispose();
    this.chorus?.dispose();
    this.bitcrusher?.dispose();
    this.delay?.dispose();
    this.reverb?.dispose();
    this.outputGate.dispose();
    this.limiter.dispose();
  }
}
