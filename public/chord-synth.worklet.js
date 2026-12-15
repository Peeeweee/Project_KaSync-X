/**
 * Kasync.x Off-Thread Polyphonic Chord Synthesizer (AudioWorkletProcessor)
 *
 * Runs 100% on the browser's dedicated high-priority audio rendering thread
 * with 16 pre-allocated voices (zero main-thread voice allocation or GC churn
 * during multi-note chord transfers).
 */

const MAX_VOICES = 16;
const TWO_PI = Math.PI * 2;

const INSTRUMENT_PRESETS = {
  Subtractive: { attack: 0.006, decay: 0.15, sustain: 0.6, release: 0.22, kind: 0 },
  FM: { attack: 0.008, decay: 0.3, sustain: 0.5, release: 0.28, kind: 1 },
  'Electric Piano': { attack: 0.005, decay: 0.8, sustain: 0.12, release: 0.35, kind: 2 },
  Pad: { attack: 0.045, decay: 0.25, sustain: 0.82, release: 0.55, kind: 3 },
  'Grand Piano': { attack: 0.003, decay: 0.65, sustain: 0.18, release: 0.38, kind: 4 },
  Strings: { attack: 0.07, decay: 0.2, sustain: 0.86, release: 0.48, kind: 5 },
  Pluck: { attack: 0.002, decay: 0.22, sustain: 0.04, release: 0.16, kind: 6 },
};

function polyBlep(t, dt) {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

class KasyncChordSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.instrument = 'Subtractive';
    this.preset = INSTRUMENT_PRESETS.Subtractive;
    this.ageCounter = 0;

    // Pre-allocate 16 voices so process() never allocates objects.
    this.voices = Array.from({ length: MAX_VOICES }, () => ({
      active: false,
      note: '',
      freq: 440,
      velocity: 0.8,
      phase: 0,
      modPhase: 0,
      detunePhase: 0,
      env: 0,
      stage: 0, // 0: idle, 1: attack, 2: decay, 3: sustain, 4: release
      releaseStep: 0.001,
      lpState: 0,
      age: 0,
    }));

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'instrument') {
        const next = INSTRUMENT_PRESETS[msg.instrument] || INSTRUMENT_PRESETS.Subtractive;
        this.instrument = msg.instrument;
        this.preset = next;
      } else if (msg.type === 'attack') {
        const velocity = typeof msg.velocity === 'number' ? msg.velocity : 0.8;
        const notes = Array.isArray(msg.notes) ? msg.notes : [];
        for (let i = 0; i < notes.length; i++) {
          this.triggerVoice(notes[i].name, notes[i].freq, velocity);
        }
      } else if (msg.type === 'release') {
        const notes = Array.isArray(msg.notes) ? msg.notes : [];
        const releaseSec = typeof msg.releaseSec === 'number' ? msg.releaseSec : this.preset.release;
        for (let i = 0; i < notes.length; i++) {
          this.releaseVoiceByNote(notes[i], releaseSec);
        }
      } else if (msg.type === 'releaseAll') {
        const releaseSec = typeof msg.releaseSec === 'number' ? msg.releaseSec : this.preset.release;
        for (let i = 0; i < MAX_VOICES; i++) {
          const v = this.voices[i];
          if (v.active && v.stage !== 4) {
            this.startRelease(v, releaseSec);
          }
        }
      }
    };
  }

  allocateVoice(noteName) {
    // 1. Reuse existing voice for the same note if present
    for (let i = 0; i < MAX_VOICES; i++) {
      if (this.voices[i].active && this.voices[i].note === noteName) {
        return this.voices[i];
      }
    }
    // 2. Pick first inactive voice
    for (let i = 0; i < MAX_VOICES; i++) {
      if (!this.voices[i].active) return this.voices[i];
    }
    // 3. Steal quietest releasing voice, or oldest active voice
    let victim = this.voices[0];
    for (let i = 1; i < MAX_VOICES; i++) {
      const candidate = this.voices[i];
      if (candidate.stage === 4 && victim.stage !== 4) {
        victim = candidate;
      } else if (candidate.stage === victim.stage && candidate.env < victim.env) {
        victim = candidate;
      } else if (candidate.age < victim.age && victim.stage !== 4) {
        victim = candidate;
      }
    }
    return victim;
  }

  triggerVoice(noteName, freq, velocity) {
    if (!Number.isFinite(freq) || freq <= 0) return;
    const v = this.allocateVoice(noteName);
    v.active = true;
    v.note = noteName;
    v.freq = freq;
    v.velocity = Math.max(0.1, Math.min(1.0, velocity));
    v.stage = 1;
    v.age = ++this.ageCounter;
    // Keep phase continuous if retriggering an active voice to avoid clicks
    if (v.env <= 0.0001) {
      v.phase = 0;
      v.modPhase = 0;
      v.detunePhase = 0;
      v.lpState = 0;
    }
  }

  startRelease(v, releaseSec) {
    const safeRelease = Math.max(0.004, releaseSec);
    v.stage = 4;
    v.releaseStep = Math.max(v.env, 0.001) / (safeRelease * sampleRate);
  }

  releaseVoiceByNote(noteName, releaseSec) {
    for (let i = 0; i < MAX_VOICES; i++) {
      const v = this.voices[i];
      if (v.active && v.note === noteName && v.stage !== 4) {
        this.startRelease(v, releaseSec);
      }
    }
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const left = output[0];
    const right = output.length > 1 ? output[1] : null;
    const blockSize = left.length;

    const preset = this.preset;
    const attackStep = 1 / Math.max(1, preset.attack * sampleRate);
    const decayStep = (1 - preset.sustain) / Math.max(1, preset.decay * sampleRate);
    const invSr = 1 / sampleRate;
    const kind = preset.kind;

    left.fill(0);
    if (right) right.fill(0);

    let activeCount = 0;
    for (let i = 0; i < MAX_VOICES; i++) {
      if (this.voices[i].active) activeCount++;
    }
    if (activeCount === 0) return true;

    // Gentle polyphonic headroom scaling (-8 dB base, prevents clipping on 6-note chords)
    const masterGain = 0.24 / Math.sqrt(Math.max(1, activeCount * 0.55));

    for (let i = 0; i < MAX_VOICES; i++) {
      const v = this.voices[i];
      if (!v.active) continue;

      const dt = v.freq * invSr;
      const voiceGain = v.velocity * masterGain;
      // Subtle stereo spread per voice index for rich chords
      const pan = ((i % 5) - 2) * 0.08;
      const leftGain = voiceGain * (1 - pan);
      const rightGain = voiceGain * (1 + pan);

      for (let s = 0; s < blockSize; s++) {
        // Advance ADSR envelope
        if (v.stage === 1) {
          v.env += attackStep;
          if (v.env >= 1) {
            v.env = 1;
            v.stage = 2;
          }
        } else if (v.stage === 2) {
          v.env -= decayStep;
          if (v.env <= preset.sustain) {
            v.env = preset.sustain;
            v.stage = 3;
          }
        } else if (v.stage === 4) {
          v.env -= v.releaseStep;
          if (v.env <= 0) {
            v.env = 0;
            v.stage = 0;
            v.active = false;
            break;
          }
        }

        // Synthesize 1 sample for the selected instrument
        let sample = 0;
        if (kind === 0) {
          // Subtractive: PolyBLEP anti-aliased sawtooth + gentle warmth lowpass
          let rawSaw = 2 * v.phase - 1;
          rawSaw -= polyBlep(v.phase, dt);
          v.lpState += 0.28 * (rawSaw - v.lpState);
          sample = v.lpState;
          v.phase += dt;
          if (v.phase >= 1) v.phase -= 1;
        } else if (kind === 1) {
          // FM bell (harmonicity 1.5, modIndex 3)
          const mod = Math.sin(v.modPhase) * (2.2 * v.env);
          sample = Math.sin(v.phase + mod);
          v.phase += TWO_PI * dt;
          v.modPhase += TWO_PI * dt * 1.5;
          if (v.phase >= TWO_PI) v.phase -= TWO_PI;
          if (v.modPhase >= TWO_PI) v.modPhase -= TWO_PI;
        } else if (kind === 2) {
          // Electric Piano (Rhodes-style decaying FM harmonicity 3.5)
          const mod = Math.sin(v.modPhase) * (3.5 * v.env * v.env);
          sample = Math.sin(v.phase + mod) * 0.85 + Math.sin(v.phase * 2) * 0.15 * v.env;
          v.phase += TWO_PI * dt;
          v.modPhase += TWO_PI * dt * 3.5;
          if (v.phase >= TWO_PI) v.phase -= TWO_PI;
          if (v.modPhase >= TWO_PI) v.modPhase -= TWO_PI;
        } else if (kind === 3) {
          // Pad: warm detuned dual-oscillator with gentle AM shimmer
          const oscA = Math.sin(v.phase);
          const oscB = Math.sin(v.detunePhase);
          const am = 0.78 + 0.22 * Math.sin(v.modPhase);
          sample = (oscA + oscB) * 0.5 * am;
          v.phase += TWO_PI * dt;
          v.detunePhase += TWO_PI * dt * 1.004;
          v.modPhase += TWO_PI * dt * 2.0;
          if (v.phase >= TWO_PI) v.phase -= TWO_PI;
          if (v.detunePhase >= TWO_PI) v.detunePhase -= TWO_PI;
          if (v.modPhase >= TWO_PI) v.modPhase -= TWO_PI;
        } else if (kind === 4) {
          // Grand Piano: acoustic harmonic series + bright velocity-sensitive hammer transient
          const h1 = Math.sin(v.phase);
          const h2 = Math.sin(v.phase * 2) * (0.42 * v.env);
          const h3 = Math.sin(v.phase * 3) * (0.22 * v.env * v.env);
          const h4 = Math.sin(v.phase * 4) * (0.1 * v.env * v.env);
          const raw = (h1 + h2 + h3 + h4) * 0.68;
          v.lpState += (0.22 + 0.5 * v.env) * (raw - v.lpState);
          sample = v.lpState;
          v.phase += TWO_PI * dt;
          if (v.phase >= TWO_PI) v.phase -= TWO_PI;
        } else if (kind === 5) {
          // Strings: lush detuned 3-oscillator bowed ensemble through warm low-pass
          let sawA = 2 * v.phase - 1;
          sawA -= polyBlep(v.phase, dt);
          let sawB = 2 * v.detunePhase - 1;
          sawB -= polyBlep(v.detunePhase, dt * 1.006);
          const sub = Math.sin(v.modPhase) * 0.35;
          const ensemble = (sawA + sawB) * 0.38 + sub;
          v.lpState += 0.16 * (ensemble - v.lpState);
          sample = v.lpState;
          v.phase += dt;
          v.detunePhase += dt * 1.006;
          v.modPhase += TWO_PI * dt * 0.995;
          if (v.phase >= 1) v.phase -= 1;
          if (v.detunePhase >= 1) v.detunePhase -= 1;
          if (v.modPhase >= TWO_PI) v.modPhase -= TWO_PI;
        } else {
          // Pluck: punchy acoustic/harp pluck with snappy harmonic brightness for staccato
          let saw = 2 * v.phase - 1;
          saw -= polyBlep(v.phase, dt);
          const body = Math.sin(v.phase * TWO_PI) * 0.55 + saw * (0.45 * v.env);
          v.lpState += (0.15 + 0.65 * v.env) * (body - v.lpState);
          sample = v.lpState;
          v.phase += dt;
          if (v.phase >= 1) v.phase -= 1;
        }

        const shaped = sample * v.env;
        left[s] += shaped * leftGain;
        if (right) right[s] += shaped * rightGain;
      }
    }

    return true;
  }
}

registerProcessor('kasync-chord-synth', KasyncChordSynthProcessor);
