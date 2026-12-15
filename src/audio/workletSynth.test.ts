// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { noteToFrequency, WorkletChordSynth } from './workletSynth';

interface WorkletProcessorInstance {
  port: { onmessage: ((event: { data: unknown }) => void) | null };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

function createWorkletProcessorHarness() {
  const source = readFileSync(new URL('../../public/chord-synth.worklet.js', import.meta.url), 'utf8');
  let registeredName = '';
  let ProcessorCtor: (new () => WorkletProcessorInstance) | null = null;

  class MockAudioWorkletProcessor {
    port = { onmessage: null as ((event: { data: unknown }) => void) | null };
  }

  runInNewContext(source, {
    AudioWorkletProcessor: MockAudioWorkletProcessor,
    sampleRate: 48000,
    registerProcessor: (name: string, ctor: new () => WorkletProcessorInstance) => {
      registeredName = name;
      ProcessorCtor = ctor;
    },
  });

  if (!ProcessorCtor) throw new Error('Worklet processor did not register.');
  const instance = new (ProcessorCtor as new () => WorkletProcessorInstance)();
  const send = (data: unknown) => instance.port.onmessage?.({ data });
  const renderBlock = () => {
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    instance.process([], [[left, right]]);
    return { left, right };
  };
  return { registeredName, send, renderBlock };
}

describe('noteToFrequency', () => {
  it('maps standard and enharmonic pitch names to accurate frequencies', () => {
    expect(noteToFrequency('A4')).toBeCloseTo(440, 4);
    expect(noteToFrequency('C4')).toBeCloseTo(261.6256, 3);
    expect(noteToFrequency('F#3')).toBeCloseTo(noteToFrequency('Gb3'), 6);
  });
});

describe('KasyncChordSynthProcessor (AudioWorklet DSP)', () => {
  it('registers and synthesizes stereo audio for all 4 instruments on a 6-note chord', () => {
    const { registeredName, send, renderBlock } = createWorkletProcessorHarness();
    expect(registeredName).toBe('kasync-chord-synth');

    const chord = ['C3', 'G3', 'B3', 'D4', 'E4', 'A4'].map(name => ({ name, freq: noteToFrequency(name) }));
    for (const instrument of ['Subtractive', 'FM', 'Electric Piano', 'Pad', 'Grand Piano', 'Strings', 'Pluck']) {
      send({ type: 'instrument', instrument });
      send({ type: 'attack', notes: chord, velocity: 0.85 });

      let peak = 0;
      for (let b = 0; b < 8; b++) {
        const { left, right } = renderBlock();
        for (let i = 0; i < left.length; i++) {
          expect(Number.isFinite(left[i])).toBe(true);
          expect(Number.isFinite(right[i])).toBe(true);
          peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
        }
      }
      expect(peak).toBeGreaterThan(0.01);
      expect(peak).toBeLessThanOrEqual(1.0);

      // Fast release should return to silence quickly
      send({ type: 'releaseAll', releaseSec: 0.01 });
      for (let b = 0; b < 10; b++) renderBlock();
      const silent = renderBlock();
      const maxAfterRelease = Math.max(...silent.left.map(Math.abs), ...silent.right.map(Math.abs));
      expect(maxAfterRelease).toBe(0);
    }
  });
});

describe('WorkletChordSynth fallback', () => {
  it('returns null cleanly when AudioWorklet is unavailable', async () => {
    expect(await WorkletChordSynth.create(null, 'Subtractive')).toBeNull();
    expect(await WorkletChordSynth.create({}, 'Subtractive')).toBeNull();
  });
});
