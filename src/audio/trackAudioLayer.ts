import { rampLiveParameter } from './transitions';
import * as Tone from 'tone';
import { effectDialSettings, useEffectDialStore } from '../store/effectDial';
import { queueReverbDecay } from './effectDial';
import type { InstrumentType, EffectsState } from '../store/musicState';

// ─────────────────────────────────────────────────────────────
//  TrackAudioLayer — one per looper track
//  Uses the same simple PolySynth(Synth) approach as InstrumentService
//  to avoid voice leak / polyphony exhaustion
// ─────────────────────────────────────────────────────────────

export class TrackAudioLayer {
  public id: number;
  private synth: Tone.PolySynth;
  private volumeNode: Tone.Volume;
  private limiter: Tone.Limiter;
  private activeInstrument: InstrumentType = 'Subtractive';
  
  private chorus: Tone.Chorus | null = null;
  private bitcrusher: Tone.BitCrusher | null = null;
  private delay: Tone.FeedbackDelay | null = null;
  private reverb: Tone.Reverb | null = null;
  private sustainEnabled = false;
  private currentEffects: EffectsState | null = null;
  private unsubscribeEffectDial: () => void;

  constructor(id: number) {
    this.id = id;
    this.limiter = new Tone.Limiter(-3).toDestination();
    this.volumeNode = new Tone.Volume(0).connect(this.limiter);

    // Effects are created lazily on first enable to avoid idle DSP/AudioWorklet overhead.
    this.synth = this.buildSynth('Subtractive');
    this.reconnectSignalChain();
    this.unsubscribeEffectDial = useEffectDialStore.subscribe(() => {
      const fx = this.currentEffects;
      if (fx && (fx.reverb || fx.delay || fx.chorus || fx.bitcrusher)) this.setEffects(fx);
    });
  }

  private reconnectSignalChain() {
    this.synth.disconnect();
    const activeEffects = [this.chorus, this.bitcrusher, this.delay, this.reverb].filter(
      (node): node is NonNullable<typeof node> => node !== null,
    );
    for (const effect of activeEffects) effect.disconnect();
    if (activeEffects.length === 0) {
      this.synth.connect(this.volumeNode);
    } else {
      this.synth.chain(...activeEffects, this.volumeNode);
    }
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

  private buildSynth(type: InstrumentType): Tone.PolySynth {
    // Only dispose the old synth if the audio context is already running —
    // disposing on a suspended context can cause WebAudio errors.
    if (this.synth && Tone.getContext().state === 'running') {
      this.synth.releaseAll();
      this.synth.disconnect();
      this.synth.dispose();
    }
    let synth: Tone.PolySynth;
    let maxPolyphony = 8;
    switch (type) {
      case 'FM':
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fmsine2', modulationIndex: 3, harmonicity: 1.5 },
          envelope: { attack: 0.03, decay: 0.3, sustain: 0.5, release: 0.5 },
        });
        break;
      case 'Electric Piano':
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fmsine4', modulationIndex: 8, harmonicity: 3.5 },
          envelope: { attack: 0.01, decay: 0.8, sustain: 0.1, release: 0.6 },
        });
        break;
      case 'Pad':
        maxPolyphony = 6;
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'amsine4', harmonicity: 2 },
          envelope: { attack: 0.6, decay: 0.2, sustain: 0.9, release: 1.2 },
        });
        break;
      case 'Grand Piano':
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle4' },
          envelope: { attack: 0.004, decay: 0.65, sustain: 0.18, release: 0.4 },
        });
        break;
      case 'Strings':
        maxPolyphony = 6;
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fatsawtooth', count: 2, spread: 18 },
          envelope: { attack: 0.08, decay: 0.2, sustain: 0.86, release: 0.55 },
        });
        break;
      case 'Pluck':
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.002, decay: 0.22, sustain: 0.04, release: 0.18 },
        });
        break;
      case 'Subtractive':
      default:
        synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.02, decay: 0.15, sustain: 0.6, release: 0.4 },
        });
        break;
    }
    synth.maxPolyphony = maxPolyphony;
    synth.volume.value = -8;
    return synth;
  }

  public setInstrument(newInstrument: InstrumentType) {
    if (this.activeInstrument !== newInstrument) {
      this.activeInstrument = newInstrument;
      this.synth = this.buildSynth(newInstrument);
      this.reconnectSignalChain();
    }
  }

  public setEffects(state: EffectsState) {
    this.currentEffects = state;
    const wasSustaining = this.sustainEnabled;
    this.sustainEnabled = state.sustain;
    if (this.ensureEffectNodes(state)) {
      this.reconnectSignalChain();
    }
    // Smoothly ramp wet values to avoid clicking
    const rampTime = 0.1;
    const dial = effectDialSettings();
    if (this.chorus) {
      rampLiveParameter(this.chorus.wet, state.chorus ? Math.min(1, 0.6 * dial.amount) : 0, rampTime);
    }
    if (this.bitcrusher) {
      rampLiveParameter(this.bitcrusher.wet, state.bitcrusher ? Math.min(1, 0.8 * dial.amount) : 0, rampTime);
    }
    if (this.delay) {
      rampLiveParameter(this.delay.wet, state.delay ? Math.min(1, 0.5 * dial.amount) : 0, rampTime);
      rampLiveParameter(this.delay.feedback, dial.feedback, rampTime);
    }
    if (state.reverb && this.reverb) {
      rampLiveParameter(this.reverb.wet, Math.min(1, 0.7 * dial.amount), rampTime);
      queueReverbDecay(this.reverb, dial.decay);
    } else if (this.reverb) {
      rampLiveParameter(this.reverb.wet, 0, rampTime);
    }
    if (wasSustaining && !this.sustainEnabled) this.releaseAll();
  }

  public setVolume(vol: number) {
    const db = Tone.gainToDb(Math.max(0.001, vol));
    // Mute/solo also writes this parameter, so it must not use the FX target cache.
    this.volumeNode.volume.rampTo(db, 0.1, Tone.immediate());
  }

  public setMuteSolo(isMuted: boolean, isSoloed: boolean, anySoloActive: boolean) {
    this.volumeNode.mute = isMuted || (anySoloActive && !isSoloed);
  }

  public connectRecorder(recorder: Tone.Recorder) {
    this.limiter.connect(recorder);
  }

  public triggerAttack(notes: string[], velocity: number, time?: number | string) {
    const safeVelocity = Math.max(0.1, Math.min(0.85, velocity));
    this.synth.triggerAttack(notes, time ?? Tone.now(), safeVelocity);
  }

  public triggerRelease(notes: string[], time?: number | string) {
    this.synth.triggerRelease(notes, time ?? Tone.now());
  }

  public triggerAttackRelease(notes: string[], duration: number | string, time: number, velocity: number) {
    const safeVelocity = Math.max(0.1, Math.min(0.85, velocity));
    const playbackDuration = this.sustainEnabled
      ? Tone.Time(duration).toSeconds() + Tone.Time('8n').toSeconds()
      : duration;
    this.synth.triggerAttackRelease(notes, playbackDuration, time, safeVelocity);
  }

  public releaseAll() {
    this.synth.releaseAll(Tone.now());
  }

  public dispose() {
    this.unsubscribeEffectDial();
    this.releaseAll();
    this.synth.dispose();
    this.chorus?.dispose();
    this.bitcrusher?.dispose();
    this.delay?.dispose();
    this.reverb?.dispose();
    this.volumeNode.dispose();
    this.limiter.dispose();
  }
}
