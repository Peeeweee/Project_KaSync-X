/** Hysteresis avoids oscillating between input sizes on marginal devices. */
export class PerformanceController {
  private slowSince: number | null = null;
  private healthySince: number | null = null;
  protected = false;
  level = 0;

  pause() { this.slowSince = null; this.healthySince = null; }

  update(now: number, pipelineMs: number, contentionMs: number, adaptive: boolean) {
    const slow = pipelineMs > 45 || contentionMs > 100;
    const healthy = pipelineMs < 32 && contentionMs < 30;
    this.slowSince = slow ? this.slowSince ?? now : null;
    this.healthySince = healthy ? this.healthySince ?? now : null;
    if (this.slowSince !== null && now - this.slowSince >= 3000) {
      if (!this.protected) this.protected = true;
      else if (adaptive) this.level = Math.min(2, this.level + 1);
      this.slowSince = now;
    }
    if (this.healthySince !== null && now - this.healthySince >= 8000) {
      if (this.level > 0) this.level--;
      else this.protected = false;
      this.healthySince = now;
    }
    if (!adaptive) this.level = 0;
    return { protected: this.protected, level: this.level };
  }
}
