# Performance audit and implementation plan — 2026-10-30

Scope: repository source, tracking/audio/rendering/persistence/offline paths and local validation. No live camera or audible latency benchmark was performed. Windows CIM hardware inventory was unavailable in this sandbox. Findings below distinguish confirmed code behavior from performance hypotheses.

## Confirmed findings

1. Default tracking engine is `compatible`. It calls synchronous `detectForVideo(video, timestamp)` on the main thread, with camera constraints requesting 1280×720 at ideally 60 FPS. The quality presets do not resize this compatible input: their resolution budgets apply to worker/canvas input. Actual negotiated dimensions need runtime measurement. Raising the FPS target cannot fix an inference call that exceeds that budget.
2. Worker inference, resized transferable inputs, single-request backpressure, duplicate-frame suppression, timing metrics, capture exports and GPU/CPU benchmarks already exist. Prior tracking documentation reports empty detections on the worker path; that path must pass real-camera correctness checks before becoming a default.
3. `usePerformanceMonitor` ignores all three parameters, forces low-performance false, removes the protection CSS class and returns false. Auto quality is a fixed 30 FPS scheduling target, not adaptive inference tuning.
4. Visualizer continuously schedules animation frames and redraws even after notes/glows settle (every second display frame). CanvasOverlay skips unchanged drawing but still polls dimensions/state through a perpetual animation frame loop.
5. Audio triggers already bypass React render timing, and hand-frame listeners run after pitch-selection subscribers. Keep that ordering and preserve gesture behavior.
6. Session autosave debounces for 750 ms, then serializes a full snapshot into synchronous localStorage. Large-session stalls are a hypothesis requiring measurement, not an established present bottleneck.
7. Production worker has a fixed `/hand-tracking.worker.js` URL. Service worker uses cache-first responses and a fixed `kasync-shell-v2` cache; install discovery still searches for an older hashed worker filename. Worker precaching and stale fixed-URL assets need correction and offline/update regression checks.
8. Main App statically imports secondary panels. Separate Tone chunk output does not by itself make Tone lazy because it is statically imported. Startup benefit from lazy panels should be measured rather than assumed.

## Ordered implementation

### 1. Establish a reproducible baseline

Record actual camera width/height/FPS, backend, input size, completed inference FPS, capture/inference/pipeline median and p95, long tasks, render activity and audio base/output latency where supported. Separate detector time, gesture processing, synchronous store subscribers and note dispatch timing. Never label these timings physical motion-to-sound latency.

Run matching 30-second scenarios after warm-up: one hand, two hands, rapid press/release, navigation while held, hand crossing/dropout, effects on, loop playback, Track panel open/closed. Preserve numeric reports before every experiment. Count intended/missed/unwanted attacks and releases as well as FPS.

### 2. Remove avoidable UI work

Make piano drawing sleep once fades settle and wake on changed notes. Replace overlay polling with subscriptions and resize/video events coalesced into one pending render callback. Profile broad store subscriptions and only optimize consumers that show meaningful render cost. Preserve every raw detection and key edge; do not suppress input events to improve a UI metric.

Acceptance: no continuing canvas rendering while idle; unchanged visual appearance and note feedback; no gesture/audio regression.

### 3. Repair and validate the fast inference path

Reproduce worker empty results using the same camera frames, comparing original input, resized canvas and transferred bitmap independently of GPU/CPU. Validate orientation, dimensions, timestamps, model/runtime assets and real hand detection. Compare GPU/CPU detector timing separately from frame-transport time and end-to-end pipeline p95.

Only after correctness passes, introduce a validated fast path with a clear compatible fallback. Do not interpret empty detections alone as a backend fault: an empty camera is normal. Test timeout/error recovery without piling up in-flight work. Explore lower negotiated camera resolution on the direct-video path as a separate measured experiment.

Acceptance: improved measured cadence/p95 with gesture recall and false-trigger rate at least as good as baseline. A stable 20–30 completed observations/second is an exploratory target, not a guaranteed outcome.

### 4. Add real automatic performance control

First reduce visual cost under sustained contention, with hysteresis and recovery. Adapt tracking size/cadence only on input paths that actually support it and only from measured inference/long-task data. Show the effective input and reason for an adjustment. Avoid blindly restoring the old 18 FPS throttle, which could increase input sampling delay.

### 5. Smooth loading, persistence and updates

Correct worker precaching, version/cache invalidation and production offline tests. Lazy-load infrequently opened panels where bundle evidence supports it. Measure project snapshot/write duration for growing sessions; if material, use asynchronous persistence with migration, debouncing, dirty-state reporting and a reliable flush strategy. Profile instrument changes and effect creation before adding pools/prewarming.

## Verification and constraints

Use existing articulation, hand recovery, pitch ordering, tracking and audio regression suites for affected behavior. Add focused tests only for new scheduling, fallback, caching or persistence behavior. Run typecheck, lint, tests and production build per implementation stage. Validate deployed production behavior and real camera/audio after source checks.

Do not change pinch thresholds, smoothing, finger articulation contracts or hand ownership as an incidental performance optimization. Do not promise a multiplier from source review or infer live accuracy from mocked tests.

## Audit validation result

Typecheck, ESLint and production build passed. Production output includes approximately 459 kB app JS, 265 kB Tone JS, 874 kB MediaPipe JS and an 877 kB classic tracking worker (uncompressed). These sizes alone do not establish startup duration. Build reports dependency eval and large-chunk warnings.

The initial test run reported 45 passing tests in one file, with 38 suites failing during setup due to a missing sandbox temporary client file (ENOENT). Test correctness remains unverified; repair/reproduce the runner environment before implementation. The npm wrapper did not forward the attempted maxWorkers flag, so that retry does not establish single-worker behavior.

## Implementation — 2026-10-31

Implemented across all five source stages:

- **Baseline diagnostics:** negotiated camera width/height/FPS; bounded inference median/p95 and pipeline median; per-frame gesture and synchronous subscriber/dispatch timings; long-task totals; audio startup, instrument switching and live dispatch durations; save snapshot/commit timing. System reports and numeric tracking captures include the relevant metadata. These remain software timings, not physical motion-to-sound measurements.
- **Rendering:** the piano visualizer sleeps once note fades settle, wakes for changed notes/visibility and cleans up pending work. The overlay coalesces hand/settings/resize/video events into one pending render instead of polling forever.
- **Tracking:** worker capture explicitly rasterizes a reused, per-video canvas before bitmap transfer. A stalled request terminates the worker and restores direct-video inference, maintaining one request in flight. Resized main-thread input is an explicit experimental path. A compact camera profile separately requests 640×480/30 FPS; negotiated values are displayed. Standard compatible input remains the default.
- **Input validation:** Track → Compare camera inputs pauses playing and compares 12 snapshots across direct video, full/resized canvas, and full/resized worker bitmap input using an explicitly requested delegate. Exports contain numeric hand counts only. Empty baselines cannot establish correctness; temporal tracking history and sequential processing limit this diagnostic. It does not switch live settings or claim accuracy. GPU/CPU timing comparison remains separate.
- **Automatic control:** sustained overload first reduces visual effects. Auto can then lower input width on resized/active-worker paths, with bounded levels and delayed recovery. Compatible input and explicit quality presets retain their size. Visual protection no longer silently reduces gesture sampling to 18 FPS. Paused benchmarks/background tabs do not count toward overload duration.
- **Loading:** Song, MIDI, Arrangement and Tracking panels load when opened. The production app entry fell from about 459 kB to about 402 kB uncompressed in the measured build; this is a bundle-size reduction, not measured startup latency.
- **Persistence:** ordinary debounced autosaves wait for idle time where supported and use IndexedDB structured-clone writes. Writes are serialized; revisions prevent an older completion from marking newer changes saved. Restore selects the newest async/legacy copy and migrates legacy storage without deleting it. Explicit saves and dirty page-exit flushes retain the synchronous local fallback. Open/transaction timeouts and storage failures have fallback paths. Instruments are measured rather than pooled/prewarmed without device evidence.
- **Offline/update consistency:** build-generated cache names include release output and tracking-asset digests. The fixed worker and all manifest chunks are required precache assets. An incomplete release fails installation; cached navigation remains on its release. Updates activate naturally after old tabs close, preserving running sessions. Registration handles boot completing after the load event.
- **Test runner:** threads plus workspace-local transformed-module caching resolve the sandbox temporary-file failures while preserving per-file isolation.

### Validation and remaining device work

The existing 39-file/219-test suite passed after runner recovery. The expanded suite passed 44 files/232 tests before final persistence/controller refinements, and affected focused tests passed afterward. Final validation results are reported in the chat.

The production build passed. Existing MediaPipe eval and bundle-size warnings remain. No model/runtime upgrade or gesture threshold/articulation/ownership changes were made.

Browser smoke testing was attempted but unavailable: in-app localhost navigation timed out, and native browser access approval timed out. Loopback HTTP validation was also unavailable from the tool environment. No live camera gesture recall, audible latency, CPU/GPU winner or device FPS improvement has been established.

Device acceptance remains required: warm up, capture matching one-/two-hand sessions with navigation, rapid finger cuts, hand loss/crossing, effects and loops; compare intended/missed/unwanted events and pipeline p95. Run the camera-input diagnostic before trying resized/worker modes, and retain the compatible path if counts or playability regress. Use Restore live tracking to return to direct-video input. Compact capture is an independent experiment and stays selected until changed back to Standard.

### Final automated result

`npm run check` passed: typecheck, lint, and all **45 test files / 236 tests**. `npm run build` passed. The final main app entry is **401.99 kB** uncompressed (121.43 kB gzip), compared with 459.18 kB (135.66 kB gzip) in the baseline. A small shared JSX chunk is now separate, so entry reduction is not an equivalent total-download or latency improvement. The production service worker contains a resolved release digest, and whitespace checks passed with CRLF line endings recognized.
