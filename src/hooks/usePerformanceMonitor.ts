import { useEffect } from 'react';
import { useTrackingSettingsStore } from '../store/trackingSettings';
import { usePerformanceStore } from '../diagnostics/performanceState';
import { PerformanceController } from '../tracking/performanceController';
import { isBenchmarkActive } from '../diagnostics/backendBenchmark';

export function usePerformanceMonitor() {
  const protectedMode = useTrackingSettingsStore(state => state.isLowPerformance);
  useEffect(() => {
    const controller = new PerformanceController();
    let contentionMs = 0;
    let observer: PerformanceObserver | undefined;
    if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      observer = new PerformanceObserver(list => {
        const entries = list.getEntries();
        const duration = entries.reduce((sum, entry) => sum + entry.duration, 0);
        contentionMs += duration;
        usePerformanceStore.setState(state => ({ longTasks: state.longTasks + entries.length, longTaskMs: state.longTaskMs + duration }));
      });
      observer.observe({ entryTypes: ['longtask'] });
    }
    const timer = setInterval(() => {
      const settings = useTrackingSettingsStore.getState();
      if (document.hidden || isBenchmarkActive() || settings.pipelineLatencyMs === null) {
        contentionMs = 0; controller.pause(); return;
      }
      const adaptive = settings.quality === 'auto' && (settings.trackingEngine === 'resized' || settings.backend?.startsWith('worker-') === true);
      const result = controller.update(performance.now(), settings.pipelineLatencyMs, contentionMs, adaptive);
      contentionMs = 0;
      if (settings.isLowPerformance !== result.protected) settings.setLowPerformance(result.protected);
      document.body.classList.toggle('low-perf-mode', result.protected);
      usePerformanceStore.setState({ adaptiveLevel: result.level,
        protectionReason: result.protected ? `Visual protection${result.level ? ` · input budget level ${result.level}` : ''}` : null });
    }, 1000);
    return () => {
      clearInterval(timer);
      observer?.disconnect();
      document.body.classList.remove('low-perf-mode');
      useTrackingSettingsStore.getState().setLowPerformance(false);
      usePerformanceStore.setState({ adaptiveLevel: 0, protectionReason: null });
    };
  }, []);

  return protectedMode;
}
