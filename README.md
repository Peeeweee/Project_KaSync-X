# Kasync.x (Project KaSync-X)

**Kasync.x** is a camera-driven gesture music instrument, multi-track looper, and song performance workstation built with React, TypeScript, Vite, Tone.js, MediaPipe Hand Landmarker, and Zustand.

## Features

- **Webcam Hand-Gesture Performance**: Play melodies, chords, and slash chords using real-time hand tracking (`@mediapipe/tasks-vision`) with EMA smoothing, pinch/press articulation, hand-role tracking, and dropout recovery.
- **Three Performance Modes**:
  - **Melody** — Scale-aware melodic performance with optional snap-to-scale.
  - **Chord** — Interactive **Root Wheel**, **Quality Wheel**, and outer **Slash-Chord Bass** ring.
  - **Song** — Section-based chord palette and song transport navigation.
- **Synthesizer & Effects Engine**: Built on **Tone.js** with four instruments (`Subtractive`, `FM`, `Electric Piano`, `Pad`), direct store-subscribed audio triggering (bypassing React's render cycle), toggleable effects (`reverb`, `delay`, `chorus`, `bitcrusher`, `sustain`), and open-palm **Volume** and **Effects** gesture rings.
- **Multi-Track Looper, Mixer & Arrangement**: Arm tracks, record/overdub loops with per-track undo/redo, sync with the metronome/transport, arrange sections, and export audio or MIDI (`@tonejs/midi`).
- **MIDI Support**: Web MIDI input/output, clock sync, and MIDI Learn mapping.
- **Session Persistence & Offline PWA**: Debounced asynchronous IndexedDB autosave with synchronous localStorage fallback, plus a build-versioned service worker for offline reliability.
- **Diagnostics & Performance Controls**: Live tracking metrics, GPU/CPU backend benchmarking, camera-input validation, and automatic overload protection.

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play / pause transport |
| `R` | Toggle looper recording |
| `M` | Toggle metronome |
| `1` – `4` | Select instrument (`Subtractive`, `FM`, `Electric Piano`, `Pad`) |
| `Tab` / `Shift+Tab` | Cycle instrument forward / backward |
| `←` / `→` | Previous / next section (in **Song** mode) |
| `Ctrl/Cmd + S` | Save project locally |
| `Ctrl/Cmd + Z` | Undo armed track |
| `Ctrl/Cmd + Shift + Z` or `Ctrl/Cmd + Y` | Redo armed track |
| `?` | Toggle Session panel |
| `Esc` | Close open panels |

## Tech Stack

- **UI**: React 19, TypeScript, Tailwind CSS v4, Vite
- **Audio & MIDI**: Tone.js, `@tonejs/midi`
- **Computer Vision**: `@mediapipe/tasks-vision`
- **State Management**: Zustand
- **Testing & Quality**: Vitest, Testing Library, ESLint, Oxlint, Prettier

## Getting Started

```bash
npm install
npm run dev
```

Grant webcam access when prompted, then click **Initialize Audio Engine** to unlock Web Audio. An interactive first-run tutorial walks through pinching, wheel navigation, and slash chords.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run build` | Type-check (`tsc -b`) and build for production |
| `npm run preview` | Preview the production build locally |
| `npm run check` | Run typecheck, lint, and full Vitest suite |
| `npm run typecheck` | Run TypeScript type checking |
| `npm run lint` | Run ESLint across the repository |
| `npm run test` | Run all unit and integration tests once |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run format` | Format files with Prettier |

## Project Structure

```text
src/
├── audio/        # Tone.js synth engine, presets, effects chain, transitions
├── components/   # HUD wheels, SongPalette, TransportBar, Mixer, Visualizer, panels
├── diagnostics/  # System reports, tracking capture, input & backend benchmarks
├── hooks/        # Hand tracking, audio trigger, MIDI, song transport, perf monitor
├── looper/       # Recorder, timing, track model, audio & MIDI export
├── midi/         # Web MIDI manager and MIDI Learn
├── music/        # Chords, scales, enharmonics, key analysis, transposition
├── pwa/          # Service worker registration and offline tests
├── session/      # IndexedDB async storage and session persistence manager
├── store/        # Zustand stores (music, hand, looper, song, arrangement, settings)
├── tests/        # Pipeline and articulation integration test harness
└── tracking/     # Gesture recognition, pinch/tap trackers, worker protocol, metrics
docs/             # Performance plans, articulation audits, and gesture design notes
```

## Additional Documentation

- [Performance Plan & Audit (`docs/performance-plan-2026-10-30.md`)](docs/performance-plan-2026-10-30.md)
- [Tracking Performance (`docs/tracking-performance.md`)](docs/tracking-performance.md)
- [Articulation Audit (`docs/articulation-audit.md`)](docs/articulation-audit.md)
- [Gesture Volume Design (`docs/gesture-volume.md`)](docs/gesture-volume.md)
- [Experience Improvements (`docs/experience-improvements.md`)](docs/experience-improvements.md)
