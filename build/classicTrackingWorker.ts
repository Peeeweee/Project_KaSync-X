import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build, type Plugin } from 'vite';

/** MediaPipe 0.10.3 loads its WASM glue with importScripts, requiring a classic worker. */
export function classicTrackingWorker(): Plugin {
  let compiled: Promise<string> | null = null;
  let outputDirectory = '';
  const entry = fileURLToPath(new URL('../src/tracking/handTracking.worker.ts', import.meta.url));
  const compile = () => compiled ??= (async () => {
    const result = await build({
      configFile: false, publicDir: false, logLevel: 'error',
      build: {
        write: false, target: 'es2022', minify: true,
        lib: { entry, name: 'KasyncHandTrackingWorker', formats: ['iife'] },
      },
    });
    const output = Array.isArray(result) ? result[0] : result;
    if (!('output' in output)) throw new Error('Tracking worker build did not produce a bundle.');
    const chunk = output.output.find(item => item.type === 'chunk');
    if (!chunk || chunk.type !== 'chunk') throw new Error('Tracking worker bundle is missing.');
    return chunk.code;
  })();
  return {
    name: 'kasync-classic-tracking-worker',
    configResolved(config) { outputDirectory = resolve(config.root, config.build.outDir); },
    configureServer(server) {
      server.watcher.on('change', path => { if (path.replaceAll('\\', '/').includes('/src/')) compiled = null; });
      server.middlewares.use('/hand-tracking.worker.js', (_request, response, next) => {
        void compile().then(code => {
          response.setHeader('Content-Type', 'application/javascript');
          response.setHeader('Cache-Control', 'no-cache');
          response.end(code);
        }).catch(error => { compiled = null; next(error); });
      });
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'hand-tracking.worker.js', source: await compile() });
    },
    async writeBundle(_options, bundle) {
      const workerPath = resolve(outputDirectory, 'sw.js');
      const source = await readFile(workerPath, 'utf8');
      const hash = createHash('sha256').update(source);
      for (const [name, output] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
        hash.update(name);
        hash.update(output.type === 'chunk' ? output.code : output.source);
      }
      // Include non-hashed tracking and audio worklet assets so updates change cache generation.
      for (const name of ['manifest.webmanifest', 'favicon.svg', 'icons.svg', 'chord-synth.worklet.js', 'hand_landmarker.task', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm', 'wasm/vision_wasm_nosimd_internal.js', 'wasm/vision_wasm_nosimd_internal.wasm']) {
        hash.update(await readFile(resolve(outputDirectory, name)));
      }
      await writeFile(workerPath, source.replace('__KASYNC_BUILD_ID__', hash.digest('hex').slice(0, 16)));
    },
  };
}
