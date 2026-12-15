import {
  LandmarkIndex,
  MEDIAPIPE_LANDMARK_COUNT,
  type BodySide,
  type CameraView,
  type LandmarkId,
  type NormalizedLandmark,
  type PoseFrame,
  type Vec3,
  type WorldLandmark,
} from '../types/pose.ts';

const EPSILON = 1e-6;
const RAD_TO_DEG = 180 / Math.PI;

/** MediaPipe world coordinates: +y is downward, so straight up is (0, -1, 0). */
export const WORLD_UP: Readonly<Vec3> = { x: 0, y: -1, z: 0 };
export const WORLD_DOWN: Readonly<Vec3> = { x: 0, y: 1, z: 0 };

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
  }
  return sum / values.length;
}

export function stdDev(values: readonly number[]): number {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  let sumSq = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - avg;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / values.length);
}

export function vecSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vecAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vecScale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vecNorm(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function vecNormalize(v: Vec3): Vec3 | null {
  const n = vecNorm(v);
  if (n < EPSILON) return null;
  return { x: v.x / n, y: v.y / n, z: v.z / n };
}

export function midpoint(a: Vec3, b: Vec3): Vec3 {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    z: (a.z + b.z) * 0.5,
  };
}

export function distance3D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function distance2D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Calculates the 3D angle (in degrees, [0, 180]) between vectors u and v.
 * Returns null for degenerate near-zero vectors instead of NaN.
 */
export function angleBetweenVectors3D(u: Vec3, v: Vec3): number | null {
  const normU = vecNorm(u);
  const normV = vecNorm(v);
  if (normU < EPSILON || normV < EPSILON) {
    return null;
  }
  const cosTheta = clamp(vecDot(u, v) / (normU * normV), -1, 1);
  return Math.acos(cosTheta) * RAD_TO_DEG;
}

/**
 * Calculates the 3D joint angle at vertex `b` formed by points `a - b - c`, in degrees [0, 180].
 */
export function calculateAngle3D(a: Vec3, b: Vec3, c: Vec3): number | null {
  const ba = vecSub(a, b);
  const bc = vecSub(c, b);
  return angleBetweenVectors3D(ba, bc);
}

/**
 * Calculates the angle (in degrees, [0, 180]) of vector `from -> to` relative to straight up (0, -1, 0).
 * For an upright torso (hip -> shoulder), 0 deg is vertical upright.
 */
export function angleFromVertical(from: Vec3, to: Vec3): number | null {
  return angleBetweenVectors3D(vecSub(to, from), WORLD_UP);
}

/**
 * Calculates the angle (in degrees, [0, 180]) of vector `from -> to` relative to straight down (0, 1, 0).
 * For an arm (shoulder -> elbow), 0 deg is hanging straight down, 90 deg is horizontal, 180 deg is overhead.
 */
export function angleFromDownVertical(from: Vec3, to: Vec3): number | null {
  return angleBetweenVectors3D(vecSub(to, from), WORLD_DOWN);
}

/**
 * Signed lateral (frontal-plane) tilt angle in degrees [-180, 180].
 * 0 deg = straight up, positive = tilted toward +x, negative = tilted toward -x.
 */
export function signedLateralTiltDeg(from: Vec3, to: Vec3): number | null {
  const dx = to.x - from.x;
  const up = from.y - to.y; // +y is down in MediaPipe world coordinates
  if (Math.hypot(dx, up) < EPSILON) return null;
  return Math.atan2(dx, up) * RAD_TO_DEG;
}

/**
 * Signed sagittal (side-view) tilt angle in degrees [-180, 180].
 * Positive = leaning forward along `facingDirX`, negative = leaning backward.
 */
export function signedSagittalTiltDeg(
  from: Vec3,
  to: Vec3,
  facingDirX: 1 | -1,
): number | null {
  const forward = (to.x - from.x) * facingDirX;
  const up = from.y - to.y;
  if (Math.hypot(forward, up) < EPSILON) return null;
  return Math.atan2(forward, up) * RAD_TO_DEG;
}

/**
 * Signed anterior-posterior tilt in frontal/back view along depth (-z toward camera).
 */
export function signedDepthTiltDeg(from: Vec3, to: Vec3): number | null {
  const towardCamera = from.z - to.z;
  const up = from.y - to.y;
  if (Math.hypot(towardCamera, up) < EPSILON) return null;
  return Math.atan2(towardCamera, up) * RAD_TO_DEG;
}

/**
 * Convenience accessor for a world landmark by index.
 */
export function getWorldLandmark(frame: PoseFrame, index: LandmarkId): WorldLandmark {
  return frame.worldLandmarks[index];
}

export function getShoulderMidpoint(frame: PoseFrame): Vec3 {
  return midpoint(
    frame.worldLandmarks[LandmarkIndex.LEFT_SHOULDER],
    frame.worldLandmarks[LandmarkIndex.RIGHT_SHOULDER],
  );
}

export function getHipMidpoint(frame: PoseFrame): Vec3 {
  return midpoint(
    frame.worldLandmarks[LandmarkIndex.LEFT_HIP],
    frame.worldLandmarks[LandmarkIndex.RIGHT_HIP],
  );
}

export function getTorsoLength(frame: PoseFrame): number {
  return distance3D(getShoulderMidpoint(frame), getHipMidpoint(frame));
}

export function getSideLandmarks(side: BodySide): {
  ear: LandmarkId;
  shoulder: LandmarkId;
  elbow: LandmarkId;
  wrist: LandmarkId;
  hip: LandmarkId;
  knee: LandmarkId;
  ankle: LandmarkId;
} {
  if (side === 'left') {
    return {
      ear: LandmarkIndex.LEFT_EAR,
      shoulder: LandmarkIndex.LEFT_SHOULDER,
      elbow: LandmarkIndex.LEFT_ELBOW,
      wrist: LandmarkIndex.LEFT_WRIST,
      hip: LandmarkIndex.LEFT_HIP,
      knee: LandmarkIndex.LEFT_KNEE,
      ankle: LandmarkIndex.LEFT_ANKLE,
    };
  }
  return {
    ear: LandmarkIndex.RIGHT_EAR,
    shoulder: LandmarkIndex.RIGHT_SHOULDER,
    elbow: LandmarkIndex.RIGHT_ELBOW,
    wrist: LandmarkIndex.RIGHT_WRIST,
    hip: LandmarkIndex.RIGHT_HIP,
    knee: LandmarkIndex.RIGHT_KNEE,
    ankle: LandmarkIndex.RIGHT_ANKLE,
  };
}

/**
 * Normalized axial distance between ear and shoulder along the torso spine axis,
 * divided by torso length. Invariant to bench incline or torso hinge angle.
 * Smaller values indicate shoulder elevation (shrugging toward ears).
 */
export function getNormalizedEarShoulderGap(frame: PoseFrame, side: BodySide): number | null {
  const { ear, shoulder } = getSideLandmarks(side);
  const shoulderMid = getShoulderMidpoint(frame);
  const hipMid = getHipMidpoint(frame);
  const torsoVec = vecSub(shoulderMid, hipMid);
  const torsoLen = vecNorm(torsoVec);
  if (torsoLen < EPSILON) return null;

  const torsoUnit = vecScale(torsoVec, 1 / torsoLen);
  const earPt = frame.worldLandmarks[ear];
  const shoulderPt = frame.worldLandmarks[shoulder];
  const axialGap = vecDot(vecSub(earPt, shoulderPt), torsoUnit);
  return axialGap / torsoLen;
}

/**
 * Detects subject facing direction along X (+1 = facing right/+x, -1 = facing left/-x)
 * for sagittal-plane (side/oblique) analysis.
 */
export function detectFacingDirectionX(frame: PoseFrame, activeSide: BodySide): 1 | -1 {
  const nose = frame.worldLandmarks[LandmarkIndex.NOSE];
  const { ear, shoulder } = getSideLandmarks(activeSide);
  const earPt = frame.worldLandmarks[ear];
  const shoulderPt = frame.worldLandmarks[shoulder];

  if (nose.visibility >= 0.4 && earPt.visibility >= 0.4) {
    return nose.x >= earPt.x ? 1 : -1;
  }
  return nose.x >= shoulderPt.x ? 1 : -1;
}

export interface DetectedViewInfo {
  view: CameraView;
  activeSide: BodySide;
  facingDirX: 1 | -1;
  bilateralVisible: boolean;
  yawDeg: number;
}

/**
 * Estimates camera view relative to the subject from 3D shoulder/hip geometry and visibility.
 */
export function detectCameraView(frame: PoseFrame): DetectedViewInfo {
  const ls = frame.worldLandmarks[LandmarkIndex.LEFT_SHOULDER];
  const rs = frame.worldLandmarks[LandmarkIndex.RIGHT_SHOULDER];
  const lh = frame.worldLandmarks[LandmarkIndex.LEFT_HIP];
  const rh = frame.worldLandmarks[LandmarkIndex.RIGHT_HIP];
  const nose = frame.worldLandmarks[LandmarkIndex.NOSE];

  const sVec = vecSub(ls, rs);
  const hVec = vecSub(lh, rh);

  // Average shoulder & hip axis for stability
  const dx = Math.abs(sVec.x) * 0.65 + Math.abs(hVec.x) * 0.35;
  const dz = Math.abs(sVec.z) * 0.65 + Math.abs(hVec.z) * 0.35;

  if (dx < EPSILON && dz < EPSILON) {
    return {
      view: 'unknown',
      activeSide: 'right',
      facingDirX: 1,
      bilateralVisible: false,
      yawDeg: 0,
    };
  }

  // 0 deg = facing directly front/back, 90 deg = pure side profile
  const yawDeg = Math.atan2(dz, dx) * RAD_TO_DEG;

  const leftEar = frame.worldLandmarks[LandmarkIndex.LEFT_EAR];
  const rightEar = frame.worldLandmarks[LandmarkIndex.RIGHT_EAR];
  const earMid = midpoint(leftEar, rightEar);
  const earsVisible = leftEar.visibility >= 0.4 && rightEar.visibility >= 0.4;

  let isFacingCamera: boolean;
  if (nose.visibility >= 0.45 && earsVisible && Math.abs(earMid.z - nose.z) > 0.02) {
    isFacingCamera = nose.z < earMid.z;
  } else {
    // In standard camera coords facing camera, anatomical left shoulder is on image-right (+x)
    isFacingCamera = ls.x > rs.x;
  }

  // Determine which body side is closer to the camera (more visible / smaller z)
  const leftVis =
    (ls.visibility +
      frame.worldLandmarks[LandmarkIndex.LEFT_ELBOW].visibility +
      lh.visibility) /
    3;
  const rightVis =
    (rs.visibility +
      frame.worldLandmarks[LandmarkIndex.RIGHT_ELBOW].visibility +
      rh.visibility) /
    3;

  let activeSide: BodySide;
  if (Math.abs(ls.z - rs.z) > 0.04) {
    activeSide = ls.z < rs.z ? 'left' : 'right';
  } else {
    activeSide = leftVis >= rightVis ? 'left' : 'right';
  }

  let view: CameraView;
  if (yawDeg >= 58) {
    view = activeSide === 'left' ? 'side_left' : 'side_right';
  } else if (yawDeg <= 28) {
    view = isFacingCamera ? 'front' : 'back';
  } else {
    view = isFacingCamera ? 'oblique_front' : 'oblique_back';
  }

  const bilateralVisible =
    view !== 'side_left' &&
    view !== 'side_right' &&
    leftVis >= 0.55 &&
    rightVis >= 0.55 &&
    frame.worldLandmarks[LandmarkIndex.LEFT_WRIST].visibility >= 0.5 &&
    frame.worldLandmarks[LandmarkIndex.RIGHT_WRIST].visibility >= 0.5;

  const facingDirX = detectFacingDirectionX(frame, activeSide);

  return {
    view,
    activeSide,
    facingDirX,
    bilateralVisible,
    yawDeg,
  };
}

/**
 * Aggregates camera view detection across a sequence of frames via majority vote.
 */
export function detectCameraViewSequence(frames: readonly PoseFrame[]): DetectedViewInfo {
  if (frames.length === 0) {
    return {
      view: 'unknown',
      activeSide: 'right',
      facingDirX: 1,
      bilateralVisible: false,
      yawDeg: 0,
    };
  }

  const viewCounts = new Map<CameraView, number>();
  let leftVotes = 0;
  let rightVotes = 0;
  let facingPosVotes = 0;
  let bilateralVotes = 0;
  let yawSum = 0;

  for (const frame of frames) {
    const info = detectCameraView(frame);
    viewCounts.set(info.view, (viewCounts.get(info.view) ?? 0) + 1);
    if (info.activeSide === 'left') leftVotes++;
    else rightVotes++;
    if (info.facingDirX === 1) facingPosVotes++;
    if (info.bilateralVisible) bilateralVotes++;
    yawSum += info.yawDeg;
  }

  let bestView: CameraView = 'unknown';
  let bestCount = -1;
  for (const [view, count] of viewCounts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestView = view;
    }
  }

  const activeSide: BodySide =
    bestView === 'side_left'
      ? 'left'
      : bestView === 'side_right'
        ? 'right'
        : leftVotes >= rightVotes
          ? 'left'
          : 'right';

  return {
    view: bestView,
    activeSide,
    facingDirX: facingPosVotes >= frames.length / 2 ? 1 : -1,
    bilateralVisible: bilateralVotes >= frames.length * 0.6,
    yawDeg: yawSum / frames.length,
  };
}

// ============================================================================
// Smoothing Filters (EMA & One Euro Filter)
// ============================================================================

export interface ScalarFilter {
  filter(value: number, timestampMs: number): number;
  reset(): void;
}

/**
 * Lightweight Exponential Moving Average (EMA) filter.
 * Supports fixed alpha or time-constant adaptation when timestamps vary.
 */
export class EmaFilter implements ScalarFilter {
  private readonly alpha: number;
  private prevValue: number | null = null;

  constructor(alpha = 0.35) {
    this.alpha = clamp(alpha, 0.01, 1);
  }

  filter(value: number, _timestampMs: number): number {
    if (this.prevValue === null) {
      this.prevValue = value;
      return value;
    }
    this.prevValue = this.alpha * value + (1 - this.alpha) * this.prevValue;
    return this.prevValue;
  }

  reset(): void {
    this.prevValue = null;
  }
}

export interface OneEuroFilterConfig {
  /** Minimum cutoff frequency in Hz (lower = smoother at rest). Default 1.0 Hz. */
  minCutoff?: number;
  /** Speed coefficient (higher = less lag during fast motion). Default 0.05. */
  beta?: number;
  /** Cutoff frequency for derivative low-pass filter in Hz. Default 1.0 Hz. */
  dCutoff?: number;
}

function smoothingAlpha(dtSec: number, cutoffHz: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSec);
}

/**
 * One Euro Filter (Casiez et al., CHI 2012):
 * Speed-adaptive low-pass filter that suppresses frame jitter at rest
 * while preserving responsiveness during fast athletic movement.
 */
export class OneEuroFilter implements ScalarFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;

  private prevTimestampMs: number | null = null;
  private prevX: number | null = null;
  private prevDx = 0;

  constructor(config: OneEuroFilterConfig = {}) {
    this.minCutoff = config.minCutoff ?? 2.0;
    this.beta = config.beta ?? 2.0;
    this.dCutoff = config.dCutoff ?? 1.0;
  }

  filter(value: number, timestampMs: number): number {
    if (this.prevX === null || this.prevTimestampMs === null) {
      this.prevX = value;
      this.prevTimestampMs = timestampMs;
      this.prevDx = 0;
      return value;
    }

    const dtSec = (timestampMs - this.prevTimestampMs) / 1000;
    if (dtSec <= EPSILON) {
      return this.prevX;
    }

    const dx = (value - this.prevX) / dtSec;
    const alphaD = smoothingAlpha(dtSec, this.dCutoff);
    const edx = alphaD * dx + (1 - alphaD) * this.prevDx;

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const alpha = smoothingAlpha(dtSec, cutoff);
    const filtered = alpha * value + (1 - alpha) * this.prevX;

    this.prevX = filtered;
    this.prevDx = edx;
    this.prevTimestampMs = timestampMs;
    return filtered;
  }

  reset(): void {
    this.prevTimestampMs = null;
    this.prevX = null;
    this.prevDx = 0;
  }
}

export type SmootherMode = 'one_euro' | 'ema' | 'none';

export interface PoseSmootherOptions {
  mode?: SmootherMode;
  oneEuro?: OneEuroFilterConfig;
  emaAlpha?: number;
  smooth2D?: boolean;
}

interface Vec3Filter {
  x: ScalarFilter;
  y: ScalarFilter;
  z: ScalarFilter;
}

/**
 * Per-landmark smoother for 33-point MediaPipe PoseFrames.
 */
export class PoseLandmarkSmoother {
  private readonly mode: SmootherMode;
  private readonly smooth2D: boolean;
  private readonly worldFilters: Vec3Filter[];
  private readonly imageFilters: Vec3Filter[];

  constructor(options: PoseSmootherOptions = {}) {
    this.mode = options.mode ?? 'one_euro';
    this.smooth2D = options.smooth2D ?? false;

    const createScalar = (): ScalarFilter =>
      this.mode === 'ema'
        ? new EmaFilter(options.emaAlpha ?? 0.35)
        : new OneEuroFilter(options.oneEuro);

    const createVec3List = (): Vec3Filter[] =>
      Array.from({ length: MEDIAPIPE_LANDMARK_COUNT }, () => ({
        x: createScalar(),
        y: createScalar(),
        z: createScalar(),
      }));

    this.worldFilters = createVec3List();
    this.imageFilters = createVec3List();
  }

  smoothFrame(frame: PoseFrame): PoseFrame {
    if (this.mode === 'none') {
      return frame;
    }

    const t = frame.timestampMs;
    const worldLandmarks: WorldLandmark[] = frame.worldLandmarks.map((pt, i) => {
      const f = this.worldFilters[i];
      if (!f) return { ...pt };
      return {
        x: f.x.filter(pt.x, t),
        y: f.y.filter(pt.y, t),
        z: f.z.filter(pt.z, t),
        visibility: pt.visibility,
      };
    });

    const landmarks: NormalizedLandmark[] = this.smooth2D
      ? frame.landmarks.map((pt, i) => {
          const f = this.imageFilters[i];
          if (!f) return { ...pt };
          return {
            x: f.x.filter(pt.x, t),
            y: f.y.filter(pt.y, t),
            z: f.z.filter(pt.z, t),
            visibility: pt.visibility,
          };
        })
      : frame.landmarks;

    return {
      timestampMs: t,
      landmarks,
      worldLandmarks,
    };
  }

  smoothSequence(frames: readonly PoseFrame[]): PoseFrame[] {
    this.reset();
    return frames.map((frame) => this.smoothFrame(frame));
  }

  reset(): void {
    for (const f of this.worldFilters) {
      f.x.reset();
      f.y.reset();
      f.z.reset();
    }
    for (const f of this.imageFilters) {
      f.x.reset();
      f.y.reset();
      f.z.reset();
    }
  }
}
