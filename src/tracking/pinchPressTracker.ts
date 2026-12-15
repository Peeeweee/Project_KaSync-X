import { FingerArticulationTracker, type FingerCurls } from './fingerArticulation';
import type { HandPressPose } from './handPressPose';

export type ArticulationMode = 'finger' | 'depth' | 'pinch';

interface PinchSample {
  isPinching: boolean;
  pinchStrength: number;
  fingerCurls?: FingerCurls;
  depthPose?: HandPressPose | null;
  articulationMode?: ArticulationMode;
  timestampMs?: number;
}

/** Lightweight 1D Kalman smoother for monocular camera depth (in/out cuts). */
class DepthArticulationTracker {
  private filteredDepth: number | null = null;
  private covariance = 1;
  private restDepth: number | null = null;
  private extremeDepth: number | null = null;
  private cut = false;

  reset(pose?: HandPressPose | null) {
    this.covariance = 1;
    this.cut = false;
    if (pose && pose.palmSize > 0.01) {
      const normalized = pose.depth / pose.palmSize;
      this.filteredDepth = normalized;
      this.restDepth = normalized;
      this.extremeDepth = null;
    } else {
      this.filteredDepth = null;
      this.restDepth = null;
      this.extremeDepth = null;
    }
  }

  update(pose?: HandPressPose | null): 'hold' | 'cut' | 'resume' {
    if (!pose || pose.palmSize <= 0.01 || !Number.isFinite(pose.depth)) return 'hold';
    const measurement = pose.depth / pose.palmSize;
    if (this.filteredDepth === null || this.restDepth === null) {
      this.filteredDepth = measurement;
      this.restDepth = measurement;
      this.covariance = 0.04;
      return 'hold';
    }

    // 1D Kalman update suppresses single-frame depth spikes while staying responsive
    const q = 0.008;
    const r = 0.035;
    const pPred = this.covariance + q;
    const k = pPred / (pPred + r);
    this.filteredDepth = this.filteredDepth + k * (measurement - this.filteredDepth);
    this.covariance = (1 - k) * pPred;

    const current = this.filteredDepth;
    // Moving hand farther away (+depth) cuts; pushing closer (-depth) re-strikes & holds.
    const CUT_THRESHOLD = 0.22;
    const RESUME_THRESHOLD = 0.14;

    if (!this.cut) {
      this.restDepth = Math.min(this.restDepth, current);
      if (current - this.restDepth >= CUT_THRESHOLD) {
        this.cut = true;
        this.extremeDepth = current;
        return 'cut';
      }
      return 'hold';
    }

    this.extremeDepth = Math.max(this.extremeDepth ?? current, current);
    if (this.extremeDepth - current >= RESUME_THRESHOLD) {
      this.cut = false;
      this.restDepth = current;
      this.extremeDepth = null;
      return 'resume';
    }
    return 'hold';
  }
}

/** Pinch sustains; free-finger flicks or in/out depth motion cut and re-strike freely. */
export class PinchPressTracker {
  private down = false;
  private id = 0;
  private velocity = .8;
  private pinching = false;
  private fingers = new FingerArticulationTracker();
  private depth = new DepthArticulationTracker();

  update(sample: PinchSample) {
    const mode: ArticulationMode = sample.articulationMode ?? 'finger';
    let reason: 'open' | 'pinch-start' | 'hold' | 'finger-press' | 'finger-lift' = 'hold';
    let articulatingFingers: string[] = [];
    if (!sample.isPinching) {
      this.pinching = false;
      this.down = false;
      this.fingers.reset();
      this.depth.reset();
      reason = 'open';
    } else if (!this.pinching) {
      this.pinching = true;
      this.down = true;
      this.id++;
      this.velocity = sample.pinchStrength;
      this.fingers.reset(sample.fingerCurls);
      this.depth.reset(sample.depthPose);
      reason = 'pinch-start';
    } else if (mode === 'finger' && sample.fingerCurls) {
      const frame = this.fingers.update(sample.fingerCurls, sample.timestampMs);
      articulatingFingers = frame.fingers;
      if (frame.strikes > 0) {
        this.down = false;
        reason = 'finger-press';
      } else if (frame.lifts > 0 && frame.fingers.length === 0) {
        this.down = true;
        this.id++;
        this.velocity = sample.pinchStrength;
        reason = 'finger-lift';
      }
    } else if (mode === 'depth') {
      const edge = this.depth.update(sample.depthPose);
      if (edge === 'cut') {
        this.down = false;
        reason = 'finger-press';
        articulatingFingers = ['Depth'];
      } else if (edge === 'resume') {
        this.down = true;
        this.id++;
        this.velocity = sample.pinchStrength;
        reason = 'finger-lift';
      } else if (!this.down) {
        articulatingFingers = ['Depth'];
      }
    }
    return {
      isKeyDown: this.down,
      pressId: this.id,
      pressVelocity: this.velocity,
      articulationReason: reason,
      articulatingFingers,
    };
  }
}
