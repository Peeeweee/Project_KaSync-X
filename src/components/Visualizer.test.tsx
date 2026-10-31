import { render, act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Visualizer } from './Visualizer';
import { useMusicStore } from '../store/musicState';

it('sleeps when settled, wakes for notes, and cancels pending work on unmount', () => {
  const gradient = { addColorStop: vi.fn() };
  const context = { createLinearGradient: () => gradient, createRadialGradient: () => gradient,
    fillRect: vi.fn(), drawImage: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    closePath: vi.fn(), stroke: vi.fn(), strokeRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), restore: vi.fn() };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  let pending: FrameRequestCallback | null = null;
  const request = vi.fn((callback: FrameRequestCallback) => { pending = callback; return 1; });
  const cancel = vi.fn();
  vi.stubGlobal('requestAnimationFrame', request);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  useMusicStore.setState({ playingNotes: [] });
  const view = render(<Visualizer />);
  try {
    expect(request).not.toHaveBeenCalled();
    act(() => useMusicStore.setState({ playingNotes: ['C4'] }));
    for (let index = 0; index < 100 && pending; index++) {
      const frame = pending as FrameRequestCallback; pending = null; act(() => frame(index * 16));
    }
    expect(pending).toBeNull();
    const count = request.mock.calls.length;
    act(() => useMusicStore.setState({ hoveredRoot: 'D4' }));
    expect(request).toHaveBeenCalledTimes(count);
    act(() => useMusicStore.setState({ playingNotes: [] }));
    expect(pending).not.toBeNull();
    view.unmount();
    expect(cancel).toHaveBeenCalled();
  } finally {
    view.unmount();
    useMusicStore.setState({ playingNotes: [] });
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  }
});
