import type { Landmark } from '@mediapipe/tasks-vision';

interface AxisState {
  value: number;
  derivative: number;
}

interface LandmarkState {
  x: AxisState;
  y: AxisState;
  z: AxisState;
}

const MIN_DT_SEC = 1 / 240;
const MAX_DT_SEC = 0.2;
const DERIVATIVE_CUTOFF_HZ = 1.0;
const VELOCITY_LEAD_SEC = 0.012;
const VELOCITY_LEAD_THRESHOLD = 0.35;
const MAX_LEAD_OFFSET = 0.025;

function applyVelocityLead(filtered: AxisState): number {
  const speed = Math.abs(filtered.derivative);
  if (speed <= VELOCITY_LEAD_THRESHOLD) return filtered.value;
  const lead = Math.max(-MAX_LEAD_OFFSET, Math.min(MAX_LEAD_OFFSET, filtered.derivative * VELOCITY_LEAD_SEC));
  return Math.max(0, Math.min(1, filtered.value + lead));
}

function smoothingFactor(dtSec: number, cutoffHz: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSec);
}

function filterAxis(raw: number, prev: AxisState, dtSec: number, minCutoff: number, beta: number): AxisState {
  const rawDerivative = (raw - prev.value) / dtSec;
  const dAlpha = smoothingFactor(dtSec, DERIVATIVE_CUTOFF_HZ);
  const smoothedDerivative = dAlpha * rawDerivative + (1 - dAlpha) * prev.derivative;

  const adaptiveCutoff = minCutoff + beta * Math.abs(smoothedDerivative);
  const alpha = smoothingFactor(dtSec, adaptiveCutoff);
  const value = alpha * raw + (1 - alpha) * prev.value;

  return { value, derivative: smoothedDerivative };
}

/**
 * Adaptive 1€ (One Euro) filter for 21-point MediaPipe hand landmarks.
 * Smooths webcam jitter heavily when the hand is still, and reduces lag
 * dynamically during fast movements (e.g. transferring between chords).
 */
export class OneEuroHandFilter {
  private states: LandmarkState[][] = [];
  private previousIdentities: string[] = [];
  private lastTimestampMs: number | null = null;
  private minCutoff = 2.0;
  private beta = 4.5;

  constructor(alpha: number = 0.72) {
    this.setAlpha(alpha);
  }

  /**
   * Maps the user-facing smoothing slider (0.05..0.95, higher = more responsive)
   * onto One Euro minCutoff (still-hand smoothness) and beta (fast-move responsiveness).
   */
  setAlpha(alpha: number) {
    const clamped = Math.max(0.05, Math.min(0.95, alpha));
    this.minCutoff = 0.6 + clamped * 3.0;
    this.beta = 1.5 + clamped * 6.0;
  }

  reset() {
    this.states = [];
    this.previousIdentities = [];
    this.lastTimestampMs = null;
  }

  filter(
    currentLandmarks: Landmark[][],
    identities?: string[],
    timestampMs: number = performance.now(),
  ): Landmark[][] {
    if (this.states.length !== currentLandmarks.length || this.lastTimestampMs === null) {
      this.previousIdentities = identities ? [...identities] : [];
      this.lastTimestampMs = timestampMs;
      this.states = currentLandmarks.map(hand =>
        hand.map(pt => ({
          x: { value: pt.x, derivative: 0 },
          y: { value: pt.y, derivative: 0 },
          z: { value: pt.z, derivative: 0 },
        })),
      );
      return currentLandmarks.map(hand => hand.map(pt => ({ x: pt.x, y: pt.y, z: pt.z })));
    }

    const rawDtSec = (timestampMs - this.lastTimestampMs) / 1000;
    const dtSec = Math.max(MIN_DT_SEC, Math.min(MAX_DT_SEC, Number.isFinite(rawDtSec) && rawDtSec > 0 ? rawDtSec : 1 / 30));
    this.lastTimestampMs = timestampMs;

    const handCount = currentLandmarks.length;
    const nextStates: LandmarkState[][] = new Array(handCount);
    const smoothedHands: Landmark[][] = new Array(handCount);

    for (let h = 0; h < handCount; h++) {
      const hand = currentLandmarks[h];
      const identityChanged = identities && identities[h] !== this.previousIdentities[h];
      const prevHand = identityChanged ? [] : this.states[h];
      const count = hand.length;
      const handStates: LandmarkState[] = new Array(count);
      const smoothedHand: Landmark[] = new Array(count);

      for (let i = 0; i < count; i++) {
        const pt = hand[i];
        const prev = prevHand[i];
        if (prev) {
          const x = filterAxis(pt.x, prev.x, dtSec, this.minCutoff, this.beta);
          const y = filterAxis(pt.y, prev.y, dtSec, this.minCutoff, this.beta);
          const z = filterAxis(pt.z, prev.z, dtSec, this.minCutoff, this.beta);
          handStates[i] = { x, y, z };
          smoothedHand[i] = {
            x: applyVelocityLead(x),
            y: applyVelocityLead(y),
            z: z.value,
          };
        } else {
          handStates[i] = {
            x: { value: pt.x, derivative: 0 },
            y: { value: pt.y, derivative: 0 },
            z: { value: pt.z, derivative: 0 },
          };
          smoothedHand[i] = { x: pt.x, y: pt.y, z: pt.z };
        }
      }

      nextStates[h] = handStates;
      smoothedHands[h] = smoothedHand;
    }

    this.previousIdentities = identities ? [...identities] : [];
    this.states = nextStates;
    return smoothedHands;
  }
}
