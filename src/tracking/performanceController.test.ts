import { expect, it } from 'vitest';
import { PerformanceController } from './performanceController';

it('protects visuals before reducing auto input and requires sustained recovery', () => {
  const controller = new PerformanceController();
  expect(controller.update(0, 70, 0, true)).toEqual({ protected: false, level: 0 });
  expect(controller.update(2999, 70, 0, true).protected).toBe(false);
  expect(controller.update(3000, 70, 0, true)).toEqual({ protected: true, level: 0 });
  expect(controller.update(6000, 70, 0, true).level).toBe(1);
  expect(controller.update(9000, 70, 0, true).level).toBe(2);
  expect(controller.update(12000, 70, 0, true).level).toBe(2);
  controller.update(13000, 20, 0, true);
  expect(controller.update(20999, 20, 0, true).level).toBe(2);
  expect(controller.update(21000, 20, 0, true).level).toBe(1);
  controller.update(29000, 20, 0, true);
  expect(controller.update(37000, 20, 0, true)).toEqual({ protected: false, level: 0 });
});

it('never changes compatible/manual input budgets and ignores transient spikes', () => {
  const controller = new PerformanceController();
  controller.update(0, 100, 0, false);
  controller.update(2000, 20, 0, false);
  expect(controller.update(4000, 100, 0, false).protected).toBe(false);
  controller.update(7000, 100, 0, false);
  expect(controller.update(10000, 100, 0, false)).toEqual({ protected: true, level: 0 });
});

it('does not count a paused benchmark or hidden tab as sustained overload', () => {
  const controller = new PerformanceController();
  controller.update(0, 70, 0, true);
  controller.pause();
  expect(controller.update(10000, 70, 0, true).protected).toBe(false);
  expect(controller.update(13000, 70, 0, true).protected).toBe(true);
});
