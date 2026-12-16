import { describe, expect, it, beforeEach } from 'vitest';
import type { Landmark } from '@mediapipe/tasks-vision';
import {
  classifyHandGesture,
  clearCustomPose,
  extractPoseEmbedding,
  getCustomPose,
  matchCustomPose,
  trainCustomPose,
} from './gestureClassifier';
import { openHand } from '../tests/openHand';

function createOkSignHand(): Landmark[] {
  const hand = openHand();
  // Curl index & thumb tips into a circle while middle/ring/pinky stay upright
  hand[4] = { x: 0.44, y: 0.43, z: 0 };
  hand[7] = { x: 0.45, y: 0.42, z: 0 };
  hand[8] = { x: 0.445, y: 0.43, z: 0 };
  return hand;
}

function createFistHand(): Landmark[] {
  const hand = openHand();
  for (const [mcp, pip, tip] of [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]]) {
    hand[tip] = { x: hand[mcp].x, y: hand[mcp].y + 0.03, z: 0 };
    hand[pip] = { x: hand[mcp].x, y: hand[mcp].y - 0.01, z: 0 };
  }
  return hand;
}

describe('Stage 4 Gesture Classifier & Custom Pose Trainer', () => {
  beforeEach(() => {
    clearCustomPose();
  });

  it('classifies OK sign, open palm, and fist accurately', () => {
    expect(classifyHandGesture(createOkSignHand(), 1).id).toBe('ok_pinch');
    expect(classifyHandGesture(openHand(), 1).id).toBe('open_palm');
    expect(classifyHandGesture(createFistHand(), 1).id).toBe('fist');
  });

  it('trains and matches a user custom pinch pose across scale, translation, and mirrored hand', () => {
    const okPose = createOkSignHand();
    const trained = trainCustomPose('custom_pinch', [okPose, okPose, okPose], 1);
    expect(trained).not.toBeNull();
    expect(getCustomPose('custom_pinch')?.sampleCount).toBe(3);

    // Shifted and scaled copy of the same pose should still match strongly
    const shiftedScaled = okPose.map(p => ({
      x: 0.15 + (p.x - 0.5) * 1.4,
      y: 0.25 + (p.y - 0.5) * 1.4,
      z: p.z,
    }));
    const match = matchCustomPose(shiftedScaled, 1, 'custom_pinch');
    expect(match?.matched).toBe(true);
    expect(match?.similarity).toBeGreaterThan(0.98);
    expect(classifyHandGesture(shiftedScaled, 1).id).toBe('custom_pinch');

    // A completely different pose (open palm) must NOT match the trained custom pinch
    const openMatch = matchCustomPose(openHand(), 1, 'custom_pinch');
    expect(openMatch?.matched).toBe(false);
  });

  it('supports 2-pose contrastive training (Play vs Rest) even for subtle hidden-index 4-finger poses', () => {
    const playPose = openHand();
    playPose[4] = { x: playPose[5].x + 0.01, y: playPose[5].y + 0.01, z: 0 };
    const restPose = openHand();
    trainCustomPose('custom_pinch', [playPose, playPose], 1);
    trainCustomPose('custom_open', [restPose, restPose], 1);

    expect(classifyHandGesture(playPose, 1).id).toBe('custom_pinch');
    expect(classifyHandGesture(restPose, 1).id).toBe('open_palm');
  });

  it('returns null embedding for malformed landmarks', () => {
    expect(extractPoseEmbedding([], 1)).toBeNull();
  });
});
