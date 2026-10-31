import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { attachBenchmarkVideo, cancelBackendBenchmark, startInputValidation, useBackendBenchmarkStore, useInputValidationStore } from './backendBenchmark';
import { useTrackingSettingsStore } from '../store/trackingSettings';

const detector = vi.hoisted(() => ({ detectForVideo: vi.fn(), close: vi.fn() }));
vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: vi.fn(async () => ({})) },
  HandLandmarker: { createFromOptions: vi.fn(async () => detector) },
}));

class InputWorker {
  static latest: InputWorker;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminate = vi.fn();
  postMessage = vi.fn((request: { type: string; image?: ImageBitmap; requestId?: number }) => {
    queueMicrotask(() => this.onmessage?.({ data: request.type === 'INIT' ? { type: 'INIT_DONE', backend: 'worker-gpu' }
      : { type: 'RESULTS', requestId: request.requestId, landmarks: Array.from({ length: request.image!.width === 1280 ? 2 : 1 }), inferenceMs: 5 } } as MessageEvent));
  });
  constructor() { InputWorker.latest = this; }
}
let detach: () => void;
beforeEach(() => {
  vi.stubGlobal('Worker', InputWorker);
  vi.stubGlobal('createImageBitmap', vi.fn(async (canvas: HTMLCanvasElement) => ({ width: canvas.width, height: canvas.height, close: vi.fn() })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
  detector.detectForVideo.mockImplementation((input: HTMLVideoElement | HTMLCanvasElement) => ({ landmarks: Array.from({ length: input instanceof HTMLVideoElement || input.width === 1280 ? 2 : 1 }) }));
  detector.close.mockClear();
  const video = document.createElement('video');
  let frame = 0;
  Object.defineProperties(video, { videoWidth: { value: 1280 }, videoHeight: { value: 720 },
    readyState: { value: 4 }, paused: { value: false }, currentTime: { get: () => ++frame / 30 } });
  detach = attachBenchmarkVideo(video);
  useTrackingSettingsStore.getState().setRuntime({ backend: 'main-gpu' });
  useBackendBenchmarkStore.setState({ status: 'idle' });
});
afterEach(() => { cancelBackendBenchmark(); detach(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('isolates resizing/transport differences, fixes the delegate, and restores live tracking', async () => {
  const generation = useTrackingSettingsStore.getState().restartGeneration;
  await startInputValidation();
  const report = useInputValidationStore.getState().report!;
  expect(report.samples).toHaveLength(12);
  expect(report.samples[0]).toEqual({ direct: 2, canvas: 2, resized: 1, workerFull: 2, workerResized: 1 });
  expect(InputWorker.latest.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'INIT', delegate: 'GPU' }), []);
  expect(InputWorker.latest.terminate).toHaveBeenCalled();
  expect(detector.close).toHaveBeenCalled();
  expect(useTrackingSettingsStore.getState().restartGeneration).toBeGreaterThan(generation);
  expect(useTrackingSettingsStore.getState().trackingEngine).toBe('compatible');
});

it('cancels pending initialization without leaving the tracker paused', async () => {
  let resolveBitmap: (image: object) => void = () => {};
  vi.stubGlobal('createImageBitmap', vi.fn(() => new Promise(resolve => { resolveBitmap = resolve; })));
  const pending = startInputValidation();
  await vi.waitFor(() => expect(createImageBitmap).toHaveBeenCalled());
  cancelBackendBenchmark();
  const close = vi.fn();
  resolveBitmap({ width: 1280, height: 720, close });
  await pending;
  expect(close).toHaveBeenCalled();
  expect(useBackendBenchmarkStore.getState().status).toBe('idle');
  expect(useInputValidationStore.getState().report).toBeNull();
});
