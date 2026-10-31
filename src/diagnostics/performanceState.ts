import { create } from 'zustand';

export const usePerformanceStore = create(() => ({
  cameraWidth: null as number | null,
  cameraHeight: null as number | null,
  cameraFps: null as number | null,
  gestureMs: null as number | null,
  subscribersMs: null as number | null,
  inferenceMedianMs: null as number | null,
  inferenceP95Ms: null as number | null,
  pipelineMedianMs: null as number | null,
  longTasks: 0,
  longTaskMs: 0,
  protectionReason: null as string | null,
  adaptiveLevel: 0,
  saveSnapshotMs: null as number | null,
  saveWriteMs: null as number | null,
  saveBytes: null as number | null,
  audioInitMs: null as number | null,
  instrumentSwitchMs: null as number | null,
  audioDispatchMs: null as number | null,
}));
