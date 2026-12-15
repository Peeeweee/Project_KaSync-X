import { describe, expect, it } from 'vitest';
import { OneEuroHandFilter } from './oneEuroFilter';

const hand = (x: number, y = 0.5) => Array.from({ length: 21 }, () => ({ x, y, z: 0 }));

describe('OneEuroHandFilter', () => {
  it('heavily smooths small jitter when stationary but responds rapidly to fast chord transfers', () => {
    const slowFilter = new OneEuroHandFilter(0.5);
    slowFilter.filter([hand(0.2)], ['Left'], 0);
    // Tiny jitter step (+0.005 over 33ms) should be damped significantly
    const jitterOut = slowFilter.filter([hand(0.205)], ['Left'], 33)[0][0].x;
    const jitterFraction = (jitterOut - 0.2) / 0.005;

    const fastFilter = new OneEuroHandFilter(0.5);
    fastFilter.filter([hand(0.2)], ['Left'], 0);
    // Fast chord transfer (+0.4 over 33ms) should track much closer to the target
    const fastOut = fastFilter.filter([hand(0.6)], ['Left'], 33)[0][0].x;
    const fastFraction = (fastOut - 0.2) / 0.4;

    expect(jitterFraction).toBeLessThan(0.45);
    expect(fastFraction).toBeGreaterThan(0.65);
    expect(fastFraction).toBeGreaterThan(jitterFraction);
  });

  it('does not blend a replacement hand with the previous hand identity', () => {
    const filter = new OneEuroHandFilter(0.5);
    filter.filter([hand(0.2)], ['Left'], 0);
    expect(filter.filter([hand(0.8)], ['Right'], 33)[0][0].x).toBe(0.8);
  });

  it('keeps published frames immutable and resets cleanly', () => {
    const filter = new OneEuroHandFilter(0.5);
    filter.filter([hand(0.2)], ['Left'], 0);
    const published = filter.filter([hand(0.5)], ['Left'], 33);
    const savedX = published[0][0].x;
    filter.filter([hand(0.9)], ['Left'], 66);
    expect(published[0][0].x).toBe(savedX);

    filter.reset();
    expect(filter.filter([hand(0.85)], ['Left'], 100)[0][0].x).toBe(0.85);
  });
});
