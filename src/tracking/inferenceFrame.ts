import type { TrackingQuality } from '../store/trackingSettings';

export function inferenceDimensions(width: number, height: number, quality: TrackingQuality, low: boolean, adaptiveLevel = 0) {
  void low;
  const target = quality === 'auto' && adaptiveLevel > 0 ? (adaptiveLevel === 1 ? 400 : 360)
    : quality === 'quality' ? 540 : quality === 'audio' || quality === 'performance' ? 400 : 460;
  const outputWidth = Math.min(width, target);
  return { width: outputWidth, height: Math.max(1, Math.round(outputWidth * height / width)) };
}

/** Reuses a single canvas; fallback inference follows the worker's resolution budget. */
export class MainInferenceFrame {
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;

  capture(video: HTMLVideoElement, quality: TrackingQuality, low: boolean, adaptiveLevel = 0): HTMLVideoElement | HTMLCanvasElement {
    const size = inferenceDimensions(video.videoWidth, video.videoHeight, quality, low, adaptiveLevel);
    if (size.width === video.videoWidth) return video;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.context = this.canvas.getContext('2d', { alpha: false, desynchronized: true });
      if (this.context && 'imageSmoothingQuality' in this.context) {
        this.context.imageSmoothingQuality = 'low';
      }
    }
    if (!this.context) return video;
    if (this.canvas.width !== size.width || this.canvas.height !== size.height) {
      this.canvas.width = size.width;
      this.canvas.height = size.height;
      // Resizing resets canvas context state; re-apply fast bilinear downscale.
      if ('imageSmoothingQuality' in this.context) {
        this.context.imageSmoothingQuality = 'low';
      }
    }
    this.context.drawImage(video, 0, 0, size.width, size.height);
    return this.canvas;
  }
}

export async function captureInferenceBitmap(video: HTMLVideoElement, quality: TrackingQuality, low: boolean, adaptiveLevel = 0): Promise<ImageBitmap> {
  // Explicit canvas rasterization avoids browser-specific video-bitmap resizing.
  // The caller keeps one request in flight, so this shared canvas is never queued.
  let frame = bitmapFrames.get(video);
  if (!frame) { frame = new MainInferenceFrame(); bitmapFrames.set(video, frame); }
  const input = frame.capture(video, quality, low, adaptiveLevel);
  if (input !== video) return createImageBitmap(input);
  const size = inferenceDimensions(video.videoWidth, video.videoHeight, quality, low, adaptiveLevel);
  if (video.videoWidth > size.width && video.videoHeight > 0) {
    try {
      return await createImageBitmap(video, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'low' });
    } catch { /* Retain browser compatibility when bitmap resize options are unsupported. */ }
  }
  return createImageBitmap(video);
}

// Weak ownership allows the camera/video and its raster buffer to be collected.
const bitmapFrames = new WeakMap<HTMLVideoElement, MainInferenceFrame>();
