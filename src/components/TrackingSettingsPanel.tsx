import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useHandStore } from '../store/handState';
import { useMusicStore } from '../store/musicState';
import { calibratePinchThresholds } from '../tracking/pinchSettings';
import { clearCustomPose, getCustomPose, trainCustomPose } from '../tracking/gestureClassifier';
import {
  useTrackingSettingsStore,
  type TrackingQuality,
} from '../store/trackingSettings';
import { cancelBackendBenchmark } from '../diagnostics/backendBenchmark';
import { BackendBenchmarkPanel } from './BackendBenchmarkPanel';
import { TrackingCapturePanel } from './TrackingCapturePanel';
import { WakandanSelect } from './WakandanSelect';
import { looperService } from '../looper/recorder';
import { useLiveNoteReleaseStore } from '../diagnostics/liveNoteRelease';
import { usePerformanceStore } from '../diagnostics/performanceState';

const qualityLabels: Record<TrackingQuality, string> = {
  auto: 'Auto',
  audio: 'Audio priority · up to 60 FPS',
  performance: 'Performance',
  balanced: 'Balanced',
  quality: 'High quality',
};

const backendLabels = {
  'worker-gpu': 'Worker / GPU',
  'worker-cpu': 'Worker / CPU',
  'main-gpu': 'Main / GPU',
  'main-cpu': 'Main / CPU',
} as const;

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <label className="flex items-center justify-between gap-4 text-[10px] uppercase tracking-[0.16em] text-white/70">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 accent-[var(--color-secondary)]"
      />
    </label>
  );
}

function LiveAudioStatus() {
  const [status, setStatus] = useState(() => looperService.getLiveAudioStatus());
  useEffect(() => {
    const stopMonitor = looperService.monitorLiveAudio();
    // Poll only while Track is open; this never touches the inference/audio path.
    const timer = setInterval(() => setStatus(looperService.getLiveAudioStatus()), 250);
    return () => { clearInterval(timer); stopMonitor(); };
  }, []);
  const audio = status.instrument;
  const db = (level: number | null | undefined) => level == null ? 'waiting'
    : Number.isFinite(level) ? `${level.toFixed(1)} dB` : 'silent';
  return <div aria-label="Live audio engine status" className="font-mono text-white/60">
    <p>Engine: {status.context} · Master: {Math.round(status.masterVolume * 100)}%{status.muted ? ' · MUTED' : ''}</p>
    <p>Synth attacks: {audio?.attacks ?? 0} · Voices: {audio?.activeVoices ?? 0} · Gate: {audio ? `${Math.round(audio.gate * 100)}%` : 'not initialized'}</p>
    <p>Signal: synth {db(audio?.dryDb)} · after FX {db(audio?.outputDb)}</p>
  </div>;
}

function LiveGestureStatus() {
  const lastRelease = useLiveNoteReleaseStore(state => state.lastRelease);
  const pose = useHandStore(state => state.smoothedHands.map(hand =>
    `${hand.screenRole ?? hand.handedness}: ${hand.isPinching ? 'PINCH CLOSED' : 'PINCH OPEN'} · gap ${hand.pinchDistance.toFixed(2)} · ${hand.isKeyDown ? 'KEY DOWN' : 'KEY UP'} · ${hand.articulationReason === 'motion-unavailable' ? '3D motion unavailable' : hand.articulationReason ?? 'waiting'}${hand.isPointPressed ? ' · AIR TAP' : ''}`,
  ).join(' · ') || 'No hands');
  const attack = useTrackingSettingsStore(state => state.pinchThreshold);
  const release = useTrackingSettingsStore(state => state.pinchReleaseThreshold);
  const requestedNotes = useMusicStore(state => state.playingNotes.join(' · '));
  const fingerKeys = useHandStore(state => state.smoothedHands.map(h => ['Middle','Ring','Little'].map((name,i) =>
    `${name}: ${h.fingerCurls?.[i] == null ? 'unavailable' : h.articulatingFingers?.includes(name) ? 'DOWN' : 'rest'}`,
  ).join(' · ')).join(' / ') || 'no hands');
  const [tapCount, setTapCount] = useState(0);
  useEffect(() => {
    let previous = new Map<string, { down: boolean; id: number }>();
    return useHandStore.subscribe(state => {
      const current = new Map(state.smoothedHands.map(h => [h.handedness, {
        down: h.isKeyDown ?? (h.isPinching || !!h.isPointPressed), id: h.pressId ?? 0,
      }]));
      const fresh = [...current].filter(([key, press]) => press.down &&
        (!previous.get(key)?.down || previous.get(key)?.id !== press.id)).length;
      previous = current;
      if (fresh > 0) setTapCount(count => count + fresh);
    });
  }, []);
  return <div className="space-y-1 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-[9.5px] leading-snug text-white/70" aria-label="Live gesture recognition">
    <p className="font-mono text-[var(--color-secondary)] truncate">{pose}</p>
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-white/55">
      <span>Close below {attack.toFixed(2)} · release at {release.toFixed(2)}</span>
      <span>Detected play onsets (all hands): {tapCount}</span>
    </div>
    <p>Audio request: <span className="text-white/90">{requestedNotes || 'released'}</span></p>
    <LiveAudioStatus />
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-white/50">
      <span>Last stop: {lastRelease ? `${lastRelease.reason} · ${Math.round(lastRelease.heldMs)} ms after attack` : 'none'}</span>
      <span>Finger keys: {fingerKeys}</span>
    </div>
    <details className="pt-1 text-white/45">
      <summary className="cursor-pointer select-none font-mono text-[9px] uppercase tracking-wider text-white/55 hover:text-white">
        Gesture guide
      </summary>
      <p className="mt-1">Close thumb/index to play. Keep the pinch closed: bend middle, ring, or little finger down to cut the sound. Lift it back up to play the selected chord again.</p>
      <p className="mt-1">Move between notes while holding the pinch. Opening the pinch always stops. If multiple fingers are down, sound resumes when the last one lifts.</p>
    </details>
  </div>;
}

export function TrackingSettingsPanel() {
  const isPanelOpen = useTrackingSettingsStore((state) => state.isPanelOpen);
  if (!isPanelOpen) return null;
  return createPortal(<TrackingSettingsContent />, document.body);
}

function TrackingSettingsContent() {
  const settings = useTrackingSettingsStore();
  const performance = usePerformanceStore();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') useTrackingSettingsStore.getState().setPanelOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);
  const livePinchDistance = useHandStore((state) => state.smoothedHands[0]?.pinchDistance ?? null);
  const liveGestureLabel = useHandStore((state) => state.smoothedHands[0]?.gestureLabel ?? 'NO HAND');
  const [openDistance, setOpenDistance] = useState<number | null>(null);
  const calibrationHand = useRef<string | null>(null);
  const [calibrationMessage, setCalibrationMessage] = useState('Show one open hand, then capture.');
  const [hasCustomPinch, setHasCustomPinch] = useState(() => !!getCustomPose('custom_pinch'));
  const [hasCustomOpen, setHasCustomOpen] = useState(() => !!getCustomPose('custom_open'));
  const [trainingTarget, setTrainingTarget] = useState<'custom_pinch' | 'custom_open' | null>(null);
  const [poseStatus, setPoseStatus] = useState(() => {
    const hasPlay = !!getCustomPose('custom_pinch');
    const hasRest = !!getCustomPose('custom_open');
    if (hasPlay && hasRest) return '2-pose contrastive model active (Play vs Rest).';
    if (hasPlay) return 'Play pose trained. Optional: train Rest pose for even sharper release.';
    return 'Hold your exact OK / 4-finger play pose and click Train Play Pose.';
  });

  const startPoseTraining = (target: 'custom_pinch' | 'custom_open') => {
    if (trainingTarget) return;
    setTrainingTarget(target);
    const friendly = target === 'custom_pinch' ? 'Play / OK pinch' : 'Rest / Open hand';
    setPoseStatus(`Hold your ${friendly} pose steady (capturing 12 frames)...`);
    const frames: import('@mediapipe/tasks-vision').Landmark[][] = [];
    let lastAspect = 1;
    const finish = () => {
      const saved = trainCustomPose(target, frames, lastAspect);
      setTrainingTarget(null);
      if (!saved) {
        setPoseStatus('Could not train pose. Hold one hand clearly in view and retry.');
        return;
      }
      if (target === 'custom_pinch') setHasCustomPinch(true);
      else setHasCustomOpen(true);
      const both = (target === 'custom_pinch' ? true : hasCustomPinch) && (target === 'custom_open' ? true : hasCustomOpen);
      setPoseStatus(
        both
          ? `Trained ${friendly} (${saved.sampleCount} frames)! 2-pose contrastive model active.`
          : `Trained ${friendly} (${saved.sampleCount} frames)! Now optionally train ${target === 'custom_pinch' ? 'Rest' : 'Play'} pose.`,
      );
    };
    const unsub = useHandStore.subscribe((state) => {
      const hand = state.rawHands[0] ?? state.smoothedHands[0];
      if (!hand?.landmarks?.length) return;
      frames.push(hand.landmarks);
      if (hand.imageYScale) lastAspect = hand.imageYScale;
      if (frames.length >= 12) {
        unsub();
        window.clearTimeout(timeoutId);
        finish();
      }
    });
    const timeoutId = window.setTimeout(() => {
      unsub();
      if (frames.length >= 4) {
        finish();
      } else {
        setTrainingTarget(null);
        setPoseStatus('No steady hand detected. Hold your pose inside the camera and retry.');
      }
    }, 2500);
  };

  const resetCustomPinch = () => {
    clearCustomPose();
    setHasCustomPinch(false);
    setHasCustomOpen(false);
    setPoseStatus('Custom poses cleared. Using built-in OK-sign & pinch recognition.');
  };

  const captureOpen = () => {
    const hands = useHandStore.getState().smoothedHands;
    if (hands.length !== 1) {
      setCalibrationMessage('Show exactly one hand for calibration.');
      return;
    }
    const distance = hands[0].pinchDistance;
    if (!Number.isFinite(distance)) {
      setCalibrationMessage('No hand detected. Hold one hand inside the camera view.');
      return;
    }
    setOpenDistance(distance);
    calibrationHand.current = hands[0].handedness;
    setCalibrationMessage('Now touch thumb to index finger and capture pinch.');
  };

  const capturePinch = () => {
    if (openDistance === null) {
      setCalibrationMessage('Capture an open hand first.');
      return;
    }
    const hands = useHandStore.getState().smoothedHands;
    if (hands.length !== 1 || hands[0].handedness !== calibrationHand.current) {
      setCalibrationMessage('Use the same single hand for both calibration steps.');
      return;
    }
    const distance = hands[0].pinchDistance;
    if (!Number.isFinite(distance)) {
      setCalibrationMessage('No hand detected.');
      return;
    }
    const thresholds = calibratePinchThresholds(openDistance, distance);
    if (!thresholds) {
      setCalibrationMessage('Pinch more tightly, then try again.');
      return;
    }

    settings.setPreferences(thresholds);
    setOpenDistance(null);
    calibrationHand.current = null;
    setCalibrationMessage('Calibrated. Pinch transitions now match your hand and camera.');
  };

  const reset = () => {
    settings.resetPreferences();
    setOpenDistance(null);
    calibrationHand.current = null;
    setCalibrationMessage('Defaults restored. Show one open hand to recalibrate.');
  };

  return (
    <section
      id="kasync-tracking-settings"
      role="dialog"
      aria-label="Hand tracking settings"
      className="kasync-tracking-panel"
    >
      <div className="kasync-tracking-header flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.24em] text-[var(--color-secondary)]">Tracking Core</div>
          <div className="mt-1 font-mono text-[9px] uppercase tracking-wider text-white/45">
            {settings.backend ? backendLabels[settings.backend] : 'Starting'} · {settings.targetFps} FPS target
            {settings.inferenceLatencyMs !== null ? ` · ${settings.inferenceLatencyMs.toFixed(0)} ms` : ''}
          </div>
        </div>
        <button
          type="button"
          ref={closeButtonRef}
          aria-label="Close tracking settings"
          onClick={() => settings.setPanelOpen(false)}
          className="shrink-0 h-7 w-7 flex items-center justify-center rounded-full border border-white/15 text-base leading-none text-white/70 hover:border-[var(--color-secondary)] hover:text-white focus-visible:outline-1 focus-visible:outline-[var(--color-secondary)]"
        >
          ×
        </button>
      </div>

      <div className="kasync-tracking-live shrink-0 px-4 py-2" tabIndex={0} role="region" aria-label="Gesture and audio diagnostics"><LiveGestureStatus /></div>
      <div className="kasync-tracking-content space-y-4">
        <dl className="grid grid-cols-2 gap-2 border-y border-white/10 py-3 font-mono text-[9px] text-white/60" aria-label="Live tracking performance">
          <div><dt>Actual tracking</dt><dd className="text-white">{settings.actualTrackingFps?.toFixed(1) ?? '—'} FPS</dd></div>
          <div><dt>Frame capture · avg</dt><dd className="text-white">{settings.captureLatencyMs?.toFixed(1) ?? '—'} ms</dd></div>
          <div><dt>Pipeline · avg</dt><dd className="text-white">{settings.pipelineLatencyMs?.toFixed(1) ?? '—'} ms</dd></div>
          <div><dt>Pipeline · p95</dt><dd className="text-white">{settings.pipelineP95Ms?.toFixed(1) ?? '—'} ms</dd></div>
        </dl>
        <p className="text-[9px] leading-relaxed text-white/45">Pipeline timings cover frame capture through gesture processing. They exclude camera exposure, display, and audio output delays.</p>
        <p className="font-mono text-[9px] text-white/60">Inference input: {settings.inferenceWidth && settings.inferenceHeight ? `${settings.inferenceWidth} × ${settings.inferenceHeight}` : 'Waiting for frames'}</p>
        {settings.fallbackReason && <p className="break-words text-[9px] leading-relaxed text-amber-300/80">Fallback reason: {settings.fallbackReason}</p>}
        <div className="space-y-2 border-y border-white/10 py-3">
          <label className="block text-[10px] uppercase tracking-wider text-white/70">
            Live tracking path
            <WakandanSelect aria-label="Live tracking path" value={settings.trackingEngine}
              onChange={event => { cancelBackendBenchmark(); settings.setPreference('trackingEngine', event.target.value as 'compatible' | 'resized' | 'worker'); }} className="mt-2 w-full">
              <option value="compatible">Compatible camera · recommended</option>
              <option value="resized">Resized camera · experimental</option>
              <option value="worker">Worker · experimental</option>
            </WakandanSelect>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="w-full rounded border border-[var(--color-primary)]/50 px-2.5 py-2 text-[10px] uppercase tracking-wide text-[var(--color-primary-glow)] hover:bg-white/5"
              onClick={() => {
                cancelBackendBenchmark();
                settings.setPreferences({ cameraProfile: 'hd', trackingEngine: 'resized', quality: 'audio', smoothingAlpha: 0.82 });
              }}>HD + Fast AI</button>
            <button type="button" className="w-full rounded border border-[var(--color-primary)]/50 px-2.5 py-2 text-[10px] uppercase tracking-wide text-[var(--color-primary-glow)] hover:bg-white/5"
              onClick={() => {
                cancelBackendBenchmark();
                settings.setPreferences({ cameraProfile: 'compact', trackingEngine: 'compatible', quality: 'audio', smoothingAlpha: 0.82 });
              }}>Low-latency preset</button>
          </div>
          <button type="button" className="w-full rounded border border-[var(--color-secondary)]/40 px-3 py-2 text-[10px] uppercase tracking-wide text-[var(--color-secondary)] hover:bg-white/5"
            onClick={() => {
              cancelBackendBenchmark();
              settings.setPreference('trackingEngine', 'compatible');
              settings.restartTracking();
            }}>Restore live tracking</button>
          <p className="text-[9px] leading-relaxed text-white/50">Compatible camera uses the original direct-video input. Resized camera tests smaller input on the main thread. Auto adjusts input size only on resized/worker paths. Use Restore if hands stop responding.</p>
          <label className="block text-[10px] text-white/70">Camera capture
            <WakandanSelect aria-label="Camera capture profile" value={settings.cameraProfile ?? 'standard'} onChange={event => {
              cancelBackendBenchmark(); settings.setPreference('cameraProfile', event.target.value as 'standard' | 'compact' | 'hd');
            }} className="mt-2 w-full bg-black">
              <option value="hd">HD · prefer 1920 × 1080 / 60 FPS</option>
              <option value="standard">Standard · prefer 1280 × 720 / 60 FPS</option>
              <option value="compact">Compact · prefer 640 × 480 / 60 FPS</option>
            </WakandanSelect>
          </label>
          <p className="font-mono text-[9px] text-white/60">Camera: {performance.cameraWidth ?? '?'} × {performance.cameraHeight ?? '?'} · {performance.cameraFps?.toFixed(1) ?? '?'} FPS negotiated</p>
          <p className="font-mono text-[9px] text-white/60">Gesture: {performance.gestureMs?.toFixed(1) ?? '—'} ms · dispatch/subscribers: {performance.subscribersMs?.toFixed(1) ?? '—'} ms</p>
          <p className="font-mono text-[9px] text-white/60">Inference median/p95: {performance.inferenceMedianMs?.toFixed(1) ?? '—'} / {performance.inferenceP95Ms?.toFixed(1) ?? '—'} ms · long tasks: {performance.longTasks}</p>
          <p role="status" className="text-[9px] text-white/60">{performance.protectionReason ?? 'Full visual quality'}{settings.trackingEngine === 'compatible' ? ' · original input size preserved' : ''}</p>
        </div>
        <BackendBenchmarkPanel />
        <TrackingCapturePanel />
        <label className="block text-[10px] uppercase tracking-[0.16em] text-white/70">
          <span className="mb-1.5 block">Articulation & staccato</span>
          <WakandanSelect
            aria-label="Articulation style"
            value={settings.articulationMode ?? 'finger'}
            onChange={(event) => settings.setPreference('articulationMode', event.target.value as 'finger' | 'depth' | 'pinch')}
            className="w-full text-[10px]"
          >
            <option value="finger" className="bg-[#070912] normal-case">Finger flick · fast staccato & holds</option>
            <option value="depth" className="bg-[#070912] normal-case">In / out depth · move closer or farther</option>
            <option value="pinch" className="bg-[#070912] normal-case">Pinch only · open/close thumb & index</option>
          </WakandanSelect>
        </label>

        <label className="block text-[10px] uppercase tracking-[0.16em] text-white/70">
          <span className="mb-1.5 block">Wheel pointer anchor</span>
          <WakandanSelect
            aria-label="Wheel pointer anchor"
            value={settings.pointerAnchor ?? 'auto'}
            onChange={(event) => settings.setPreference('pointerAnchor', event.target.value as 'auto' | 'palm' | 'index')}
            className="w-full text-[10px]"
          >
            <option value="auto" className="bg-[#070912] normal-case">Auto · Palm center on OK / custom pinch</option>
            <option value="palm" className="bg-[#070912] normal-case">Palm center · ignores stretched fingers</option>
            <option value="index" className="bg-[#070912] normal-case">Index fingertip · classic laser pointer</option>
          </WakandanSelect>
        </label>

        <label className="block text-[10px] uppercase tracking-[0.16em] text-white/70">
          <span className="mb-1.5 block">Tracking quality</span>
          <WakandanSelect
            aria-label="Tracking quality"
            value={settings.quality}
            onChange={(event) => settings.setPreference('quality', event.target.value as TrackingQuality)}
            className="w-full text-[10px]"
          >
            {(Object.keys(qualityLabels) as TrackingQuality[]).map((quality) => (
              <option key={quality} value={quality} className="bg-[#070912] normal-case">
                {qualityLabels[quality]}
              </option>
            ))}
          </WakandanSelect>
        </label>

        <label className="block text-[10px] uppercase tracking-[0.16em] text-white/70">
          <span className="mb-1.5 flex justify-between"><span>Motion smoothing</span><span>{Math.round(settings.smoothingAlpha * 100)}%</span></span>
          <input
            aria-label="Motion smoothing"
            type="range"
            min="0.2"
            max="0.85"
            step="0.05"
            value={settings.smoothingAlpha}
            onChange={(event) => settings.setPreference('smoothingAlpha', Number(event.target.value))}
            className="w-full accent-[var(--color-primary)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-x-5 gap-y-3 border-y border-white/10 py-3">
          <Toggle checked={settings.mirrorCamera} onChange={(value) => settings.setPreference('mirrorCamera', value)} label="Mirror" />
          <Toggle checked={settings.showHandOverlay} onChange={(value) => settings.setPreference('showHandOverlay', value)} label="Hand guide" />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--color-primary-glow)]">Pinch calibration</span>
            <span className="font-mono text-[9px] text-white/50">Live {livePinchDistance?.toFixed(2) ?? '—'}</span>
          </div>
          <div className="h-1.5 overflow-hidden bg-white/10">
            <div
              className="h-full bg-gradient-to-r from-[var(--color-secondary)] to-[var(--color-primary)] transition-[width] duration-100"
              style={{ width: `${Math.min(100, Math.max(0, (livePinchDistance ?? 0) / 1.5 * 100))}%` }}
            />
          </div>
          <p className="min-h-7 text-[9px] leading-relaxed tracking-wide text-white/50">{calibrationMessage}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={captureOpen} className="border border-white/15 px-2 py-2 text-[9px] uppercase tracking-wider text-white/70 hover:border-[var(--color-secondary)] hover:text-white">
              1 · Open hand
            </button>
            <button type="button" onClick={capturePinch} className="border border-[var(--color-primary)]/50 px-2 py-2 text-[9px] uppercase tracking-wider text-[var(--color-primary-glow)] hover:bg-[var(--color-primary)]/15">
              2 · Pinch
            </button>
          </div>
        </div>

        <div className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--color-secondary)]">Custom Gesture Trainer</span>
            <span className="font-mono text-[9px] text-white/70">{liveGestureLabel}</span>
          </div>
          <p className="min-h-7 text-[9px] leading-relaxed tracking-wide text-white/55">{poseStatus}</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => startPoseTraining('custom_pinch')}
              disabled={trainingTarget !== null}
              className="border border-[var(--color-secondary)]/50 px-2 py-2 text-[9px] uppercase tracking-wider text-[var(--color-secondary)] hover:bg-[var(--color-secondary)]/15 disabled:opacity-50"
            >
              {trainingTarget === 'custom_pinch' ? 'Training...' : hasCustomPinch ? '✓ 1 · Play Pose' : '1 · Train Play'}
            </button>
            <button
              type="button"
              onClick={() => startPoseTraining('custom_open')}
              disabled={trainingTarget !== null}
              className="border border-[var(--color-primary)]/50 px-2 py-2 text-[9px] uppercase tracking-wider text-[var(--color-primary-glow)] hover:bg-[var(--color-primary)]/15 disabled:opacity-50"
            >
              {trainingTarget === 'custom_open' ? 'Training...' : hasCustomOpen ? '✓ 2 · Rest Pose' : '2 · Train Rest'}
            </button>
          </div>
          {(hasCustomPinch || hasCustomOpen) && (
            <button
              type="button"
              onClick={resetCustomPinch}
              disabled={trainingTarget !== null}
              className="w-full border border-white/15 px-2 py-1.5 text-[9px] uppercase tracking-wider text-white/55 hover:border-white/40 hover:text-white disabled:opacity-40"
            >
              Clear Custom Poses
            </button>
          )}
        </div>

        <button type="button" onClick={reset} className="text-[9px] uppercase tracking-[0.16em] text-white/35 hover:text-white/70">
          Reset tracking defaults
        </button>
      </div>
    </section>
  );
}
