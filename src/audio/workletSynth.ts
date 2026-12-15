import type { InstrumentType } from '../store/musicState';

const NOTE_OFFSETS: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3,
  E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8,
  Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

const WORKLET_URL = '/chord-synth.worklet.js';
const PROCESSOR_NAME = 'kasync-chord-synth';
const loadedContexts = new WeakMap<BaseAudioContext, Promise<boolean>>();

/** Pure, allocation-free note name (e.g. "C4", "F#3", "Bb4") → Hz conversion. */
export function noteToFrequency(note: string): number {
  const match = note.match(/^([A-G][#b]?)(-?\d+)$/);
  if (!match) return 440;
  const semitone = NOTE_OFFSETS[match[1]];
  if (semitone === undefined) return 440;
  const octave = Number(match[2]);
  const midi = (octave + 1) * 12 + semitone;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

async function ensureWorkletLoaded(context: BaseAudioContext): Promise<boolean> {
  if (!context || !('audioWorklet' in context) || !context.audioWorklet) return false;
  let pending = loadedContexts.get(context);
  if (!pending) {
    pending = context.audioWorklet
      .addModule(WORKLET_URL)
      .then(() => true)
      .catch(() => false);
    loadedContexts.set(context, pending);
  }
  return pending;
}

/**
 * Main-thread bridge to the off-thread Kasync AudioWorklet polyphonic synth.
 * Sends lightweight messages to the dedicated audio rendering thread so
 * multi-note chord transfers never allocate Web Audio nodes on the main thread.
 */
export class WorkletChordSynth {
  private node: AudioWorkletNode;
  private heldNotes = new Set<string>();
  private disposed = false;

  private constructor(node: AudioWorkletNode, instrument: InstrumentType) {
    this.node = node;
    this.setInstrument(instrument);
  }

  public static async create(
    rawContext: unknown,
    instrument: InstrumentType,
  ): Promise<WorkletChordSynth | null> {
    if (
      typeof AudioWorkletNode === 'undefined' ||
      !rawContext ||
      typeof rawContext !== 'object' ||
      !('audioWorklet' in rawContext)
    ) {
      return null;
    }
    const ctx = rawContext as BaseAudioContext;
    const loaded = await ensureWorkletLoaded(ctx);
    if (!loaded) return null;
    try {
      const node = new AudioWorkletNode(ctx, PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      return new WorkletChordSynth(node, instrument);
    } catch {
      return null;
    }
  }

  public get activeVoices(): number {
    return this.heldNotes.size;
  }

  public get audioNode(): AudioWorkletNode {
    return this.node;
  }

  public setInstrument(instrument: InstrumentType) {
    if (this.disposed) return;
    this.node.port.postMessage({ type: 'instrument', instrument });
  }

  public triggerAttack(notes: string[], velocity: number) {
    if (this.disposed || notes.length === 0) return;
    const payload = notes.map(name => ({ name, freq: noteToFrequency(name) }));
    for (const name of notes) this.heldNotes.add(name);
    this.node.port.postMessage({ type: 'attack', notes: payload, velocity });
  }

  public triggerRelease(notes: string[], releaseSec?: number) {
    if (this.disposed || notes.length === 0) return;
    for (const name of notes) this.heldNotes.delete(name);
    this.node.port.postMessage({ type: 'release', notes, releaseSec });
  }

  public releaseAll(releaseSec?: number) {
    if (this.disposed) return;
    this.heldNotes.clear();
    this.node.port.postMessage({ type: 'releaseAll', releaseSec });
  }

  public disconnect(destination?: AudioNode) {
    if (this.disposed) return;
    try {
      if (destination) this.node.disconnect(destination);
      else this.node.disconnect();
    } catch {
      // Ignore already-disconnected errors
    }
  }

  public dispose() {
    if (this.disposed) return;
    this.releaseAll(0.006);
    this.disconnect();
    this.node.port.onmessage = null;
    this.disposed = true;
  }
}
