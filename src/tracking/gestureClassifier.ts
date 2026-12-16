import type { Landmark } from '@mediapipe/tasks-vision';

export type GestureId =
  | 'custom_pinch'
  | 'ok_pinch'
  | 'pinch'
  | 'open_palm'
  | 'fist'
  | 'peace'
  | 'rock_on'
  | 'point'
  | 'none';

export interface ClassifiedGesture {
  id: GestureId;
  label: string;
  confidence: number;
  customSimilarity: number | null;
}

export interface StoredCustomPose {
  name: string;
  vector: number[];
  sampleCount: number;
  trainedAt: number;
}

const STORAGE_KEY = 'kasync-custom-poses-v1';
const CUSTOM_MATCH_THRESHOLD = 0.93;

/**
 * Extracts a wrist-relative, scale-invariant, aspect-corrected unit vector from 21 landmarks
 * plus amplified thumb-to-fingertip & finger-curl geometry so subtle pinch shapes separate cleanly
 * from open hands. Inspired by Kinivi/hand-gesture-recognition-mediapipe (<0.05ms in browser).
 */
export function extractPoseEmbedding(
  landmarks: Landmark[],
  imageYScale = 1,
  flipX = false,
): number[] | null {
  if (!landmarks || landmarks.length < 21) return null;
  const wrist = landmarks[0];
  if (!wrist || !Number.isFinite(wrist.x) || !Number.isFinite(wrist.y)) return null;

  const signX = flipX ? -1 : 1;
  // 21 wrist-relative landmarks (63) + 4 thumb-to-tip vectors (12) + 5 tip-to-MCP curl vectors (15) = 90 features
  const raw: number[] = new Array(90);
  let sumSq = 0;
  let offset = 0;

  const pushVec = (dx: number, dy: number, dz: number, weight = 1) => {
    const wx = dx * weight;
    const wy = dy * weight;
    const wz = dz * weight;
    raw[offset++] = wx;
    raw[offset++] = wy;
    raw[offset++] = wz;
    sumSq += wx * wx + wy * wy + wz * wz;
  };

  for (let i = 0; i < 21; i++) {
    const p = landmarks[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return null;
    pushVec((p.x - wrist.x) * signX, (p.y - wrist.y) * imageYScale, (p.z - wrist.z) * 0.25, 1);
  }

  // Amplified thumb-to-fingertip vectors distinguish OK-sign / pinch cleanly from open palm
  const thumb = landmarks[4];
  for (const tipIdx of [8, 12, 16, 20]) {
    const tip = landmarks[tipIdx];
    const weight = tipIdx === 8 ? 3.0 : 1.5;
    pushVec((tip.x - thumb.x) * signX, (tip.y - thumb.y) * imageYScale, (tip.z - thumb.z) * 0.25, weight);
  }

  // Amplified tip-to-MCP curl vectors capture which fingers are bent vs stretched upright
  for (const [mcpIdx, tipIdx] of [[2, 4], [5, 8], [9, 12], [13, 16], [17, 20]]) {
    const mcp = landmarks[mcpIdx];
    const tip = landmarks[tipIdx];
    pushVec((tip.x - mcp.x) * signX, (tip.y - mcp.y) * imageYScale, (tip.z - mcp.z) * 0.25, 2.0);
  }

  const norm = Math.sqrt(sumSq);
  if (norm < 1e-6 || !Number.isFinite(norm)) return null;
  for (let i = 0; i < raw.length; i++) raw[i] /= norm;
  return raw;
}

function dotProduct(a: number[], b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

function averageEmbeddings(embeddings: number[][]): number[] | null {
  if (embeddings.length === 0) return null;
  const len = embeddings[0].length;
  const avg = new Array(len).fill(0);
  for (const vec of embeddings) {
    for (let i = 0; i < len; i++) avg[i] += vec[i];
  }
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    avg[i] /= embeddings.length;
    sumSq += avg[i] * avg[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-6) return null;
  for (let i = 0; i < len; i++) avg[i] /= norm;
  return avg;
}

// ── Persistent Custom Pose Store ────────────────────────────────────────────

let cachedPoses: Record<string, StoredCustomPose> | null = null;

function loadPoses(): Record<string, StoredCustomPose> {
  if (cachedPoses) return cachedPoses;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, StoredCustomPose>;
      if (parsed && typeof parsed === 'object') {
        cachedPoses = parsed;
        return cachedPoses;
      }
    }
  } catch {
    // Storage unavailable in private mode or test environments
  }
  cachedPoses = {};
  return cachedPoses;
}

function persistPoses(poses: Record<string, StoredCustomPose>) {
  cachedPoses = poses;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(poses));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function trainCustomPose(
  name: string,
  frames: Landmark[][],
  imageYScale = 1,
): StoredCustomPose | null {
  const embeddings = frames
    .map(frame => extractPoseEmbedding(frame, imageYScale, false))
    .filter((vec): vec is number[] => vec !== null);
  const centroid = averageEmbeddings(embeddings);
  if (!centroid) return null;

  const entry: StoredCustomPose = {
    name,
    vector: centroid,
    sampleCount: embeddings.length,
    trainedAt: Date.now(),
  };
  const all = { ...loadPoses(), [name]: entry };
  persistPoses(all);
  return entry;
}

export function getCustomPose(name = 'custom_pinch'): StoredCustomPose | null {
  return loadPoses()[name] ?? null;
}

export function clearCustomPose(name?: string) {
  if (!name) {
    persistPoses({});
    return;
  }
  const next = { ...loadPoses() };
  delete next[name];
  persistPoses(next);
}

export function matchCustomPose(
  landmarks: Landmark[],
  imageYScale = 1,
  name = 'custom_pinch',
  threshold = CUSTOM_MATCH_THRESHOLD,
): { matched: boolean; similarity: number } | null {
  const stored = getCustomPose(name);
  if (!stored) return null;
  const normal = extractPoseEmbedding(landmarks, imageYScale, false);
  const flipped = extractPoseEmbedding(landmarks, imageYScale, true);
  if (!normal || !flipped) return null;
  const similarity = Math.max(dotProduct(normal, stored.vector), dotProduct(flipped, stored.vector));
  return { matched: similarity >= threshold, similarity };
}

// ── Fingerpose-Style Rule Classifier (Zero-Dependency) ──────────────────────

function isFingerExtended(
  landmarks: Landmark[],
  mcpIdx: number,
  pipIdx: number,
  tipIdx: number,
  imageYScale: number,
): boolean {
  const wrist = landmarks[0];
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];
  const dTip = Math.hypot(tip.x - wrist.x, (tip.y - wrist.y) * imageYScale);
  const dPip = Math.hypot(pip.x - wrist.x, (pip.y - wrist.y) * imageYScale);
  const dMcp = Math.hypot(mcp.x - wrist.x, (mcp.y - wrist.y) * imageYScale);
  return dTip > dPip * 1.08 && dTip > dMcp * 1.25;
}

function isFingerCurled(
  landmarks: Landmark[],
  mcpIdx: number,
  pipIdx: number,
  tipIdx: number,
  imageYScale: number,
): boolean {
  const wrist = landmarks[0];
  const pip = landmarks[pipIdx];
  const tip = landmarks[tipIdx];
  const dTip = Math.hypot(tip.x - wrist.x, (tip.y - wrist.y) * imageYScale);
  const dPip = Math.hypot(pip.x - wrist.x, (pip.y - wrist.y) * imageYScale);
  const mcp = landmarks[mcpIdx];
  const dMcp = Math.hypot(mcp.x - wrist.x, (mcp.y - wrist.y) * imageYScale);
  return dTip < dPip * 1.02 || dTip < dMcp * 1.15;
}

const GESTURE_LABELS: Record<GestureId, string> = {
  custom_pinch: 'CUSTOM PINCH',
  ok_pinch: 'OK PINCH',
  pinch: 'PINCH',
  open_palm: 'OPEN PALM',
  fist: 'FIST',
  peace: 'PEACE',
  rock_on: 'ROCK ON',
  point: 'POINT',
  none: 'FREE HAND',
};

/**
 * Classifies a 21-landmark hand into built-in Fingerpose-style gestures AND
 * checks against the user's trained custom pinch pose (if recorded).
 */
export function classifyHandGesture(
  landmarks: Landmark[],
  imageYScale = 1,
  pinchDistance?: number,
  pinchThreshold = 0.36,
): ClassifiedGesture {
  if (!landmarks || landmarks.length < 21) {
    return { id: 'none', label: GESTURE_LABELS.none, confidence: 0, customSimilarity: null };
  }

  // 1. Check user's trained custom pose(s) first (supports 2-class contrastive Play vs Rest matching!)
  const customMatch = matchCustomPose(landmarks, imageYScale, 'custom_pinch');
  const openCustomMatch = matchCustomPose(landmarks, imageYScale, 'custom_open');
  if (customMatch) {
    const contrastiveMatched = openCustomMatch
      ? customMatch.similarity >= 0.84 && customMatch.similarity > openCustomMatch.similarity + 0.025
      : customMatch.matched;
    if (contrastiveMatched) {
      return {
        id: 'custom_pinch',
        label: GESTURE_LABELS.custom_pinch,
        confidence: Math.min(1, customMatch.similarity),
        customSimilarity: customMatch.similarity,
      };
    }
  }

  // 2. Evaluate finger extension states (Fingerpose-style descriptors)
  const indexUp = isFingerExtended(landmarks, 5, 6, 8, imageYScale);
  const middleUp = isFingerExtended(landmarks, 9, 10, 12, imageYScale);
  const ringUp = isFingerExtended(landmarks, 13, 14, 16, imageYScale);
  const pinkyUp = isFingerExtended(landmarks, 17, 18, 20, imageYScale);

  const indexDown = isFingerCurled(landmarks, 5, 6, 8, imageYScale);
  const middleDown = isFingerCurled(landmarks, 9, 10, 12, imageYScale);
  const ringDown = isFingerCurled(landmarks, 13, 14, 16, imageYScale);
  const pinkyDown = isFingerCurled(landmarks, 17, 18, 20, imageYScale);

  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];
  const palmLength = Math.max(
    0.04,
    Math.hypot(landmarks[9].x - landmarks[0].x, (landmarks[9].y - landmarks[0].y) * imageYScale),
  );
  const gap = pinchDistance ?? (Math.hypot(thumbTip.x - indexTip.x, (thumbTip.y - indexTip.y) * imageYScale) / (palmLength * 1.5));

  // OK Sign: thumb & index pinched + at least 2 of middle/ring/pinky extended upright
  const uprightFreeCount = (middleUp ? 1 : 0) + (ringUp ? 1 : 0) + (pinkyUp ? 1 : 0);
  if (gap < pinchThreshold * 1.15 && uprightFreeCount >= 2) {
    return {
      id: 'ok_pinch',
      label: GESTURE_LABELS.ok_pinch,
      confidence: Math.max(0.75, 1 - gap),
      customSimilarity: customMatch?.similarity ?? null,
    };
  }

  // Classic Pinch
  if (gap < pinchThreshold) {
    return {
      id: 'pinch',
      label: GESTURE_LABELS.pinch,
      confidence: Math.max(0.7, 1 - gap),
      customSimilarity: customMatch?.similarity ?? null,
    };
  }

  // Open Palm: all 4 fingers up + thumb wide apart from index
  const thumbSpread = Math.hypot(thumbTip.x - indexTip.x, (thumbTip.y - indexTip.y) * imageYScale) / palmLength;
  if (indexUp && middleUp && ringUp && pinkyUp && thumbSpread >= 0.62) {
    return {
      id: 'open_palm',
      label: GESTURE_LABELS.open_palm,
      confidence: 0.92,
      customSimilarity: customMatch?.similarity ?? null,
    };
  }

  // Fist: all 4 main fingers curled
  if (indexDown && middleDown && ringDown && pinkyDown) {
    return {
      id: 'fist',
      label: GESTURE_LABELS.fist,
      confidence: 0.88,
      customSimilarity: customMatch?.similarity ?? null,
    };
  }

  // Peace sign: index + middle up, ring + pinky curled
  if (indexUp && middleUp && ringDown && pinkyDown) {
    return {
      id: 'peace',
      label: GESTURE_LABELS.peace,
      confidence: 0.88,
      customSimilarity: customMatch?.similarity ?? null,
    };
  }

  // Rock On: index + pinky up, middle + ring curled
  if (indexUp && pinkyUp && middleDown && ringDown) {
    return {
      id: 'rock_on',
      label: GESTURE_LABELS.rock_on,
      confidence: 0.88,
      customSimilarity: customMatch?.similarity ?? null,
    };
  }

  // Point: index up, middle + ring + pinky curled
  if (indexUp && middleDown && ringDown && pinkyDown) {
    return {
      id: 'point',
      label: GESTURE_LABELS.point,
      confidence: 0.85,
      customSimilarity: customMatch?.similarity ?? null,
    };
  }

  return {
    id: 'none',
    label: GESTURE_LABELS.none,
    confidence: 0,
    customSimilarity: customMatch?.similarity ?? null,
  };
}
