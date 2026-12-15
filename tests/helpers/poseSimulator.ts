import {
  LandmarkIndex,
  MEDIAPIPE_LANDMARK_COUNT,
  type CameraView,
  type LandmarkId,
  type NormalizedLandmark,
  type PoseFrame,
  type Vec3,
  type WorldLandmark,
} from '../../src/types/pose.ts';

const DEG_TO_RAD = Math.PI / 180;

export interface BodyPoseParams {
  /** Camera view / yaw orientation. */
  view?: CameraView;
  /** Torso forward lean in degrees (+ = leaning forward/prone, - = leaning backward/supine). */
  torsoPitchDeg?: number;
  /** Torso lateral lean in degrees (+ = leaning toward anatomical left, - = toward anatomical right). */
  torsoLateralDeg?: number;
  /** Relative neck pitch in degrees (+ = forward head / chin drop / head lift off bench, - = head back / looking up). */
  neckRelPitchDeg?: number;
  /** Shrug offset in meters (positive moves shoulders toward ears along torso axis). */
  leftShrugM?: number;
  rightShrugM?: number;
  /** Left arm explicit overrides in body-local space relative to left shoulder, OR spherical angles. */
  leftUpperArmDir?: Vec3;
  rightUpperArmDir?: Vec3;
  leftForearmDir?: Vec3;
  rightForearmDir?: Vec3;
  /** Lower body angles in sagittal plane (degrees): hip flexion / knee flexion. */
  leftThighDir?: Vec3;
  rightThighDir?: Vec3;
  leftShinDir?: Vec3;
  rightShinDir?: Vec3;
  /** Default visibility for all landmarks (0..1). */
  defaultVisibility?: number;
  /** Per-landmark visibility overrides. */
  visibilityOverrides?: Partial<Record<LandmarkId, number>>;
}

function normalize(v: Vec3): Vec3 {
  const n = Math.hypot(v.x, v.y, v.z);
  if (n < 1e-8) return { x: 0, y: 1, z: 0 };
  return { x: v.x / n, y: v.y / n, z: v.z / n };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

/**
 * Rotates a vector around Y axis by yawDeg so that:
 * - yaw=0 (front): body-forward (0,0,-1) -> (0,0,-1) toward camera
 * - yaw=90 (side_right): body-forward (0,0,-1) -> (+1,0,0) facing image right, right side closer (-z)
 * - yaw=-90 (side_left): body-forward (0,0,-1) -> (-1,0,0) facing image left, left side closer (-z)
 * - yaw=180 (back): body-forward (0,0,-1) -> (0,0,+1) away from camera
 */
function rotateY(v: Vec3, yawDeg: number): Vec3 {
  const rad = yawDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: v.x * c - v.z * s,
    y: v.y,
    z: v.x * s + v.z * c,
  };
}

function viewToYawDeg(view: CameraView): number {
  switch (view) {
    case 'front':
      return 0;
    case 'side_right':
      return 90;
    case 'side_left':
      return -90;
    case 'back':
      return 180;
    case 'oblique_front':
      return 42;
    case 'oblique_back':
      return 138;
    default:
      return 0;
  }
}

/**
 * Helper to create a direction vector in the body sagittal plane (Y-Z) from straight down (0, +1, 0).
 * forwardDeg > 0 tilts toward body-forward (-z); forwardDeg < 0 tilts toward body-back (+z).
 */
export function sagittalDirFromDown(forwardDeg: number): Vec3 {
  const r = forwardDeg * DEG_TO_RAD;
  return { x: 0, y: Math.cos(r), z: -Math.sin(r) };
}

/**
 * Helper to create a direction vector in the body frontal plane (X-Y) from straight down (0, +1, 0).
 * sideSign: +1 for anatomical left (+x), -1 for anatomical right (-x).
 * abductionDeg: 0 = straight down, 90 = horizontal out to side, 180 = straight up overhead.
 */
export function frontalArmDirFromDown(
  sideSign: 1 | -1,
  abductionDeg: number,
  forwardBias = 0,
): Vec3 {
  const r = abductionDeg * DEG_TO_RAD;
  return normalize({
    x: sideSign * Math.sin(r),
    y: Math.cos(r),
    z: -forwardBias,
  });
}

/**
 * Builds a forearm unit vector given an upper-arm direction (shoulder -> elbow)
 * and a desired elbow joint angle (deg, 180 = straight, 90 = right angle) bending
 * toward `bendToward` direction.
 */
export function forearmDirForElbowAngle(
  upperArmDir: Vec3,
  elbowAngleDeg: number,
  bendToward: Vec3 = { x: 0, y: -1, z: -1 },
): Vec3 {
  const u = normalize(upperArmDir);
  // Orthogonalize bendToward against u
  const dot = bendToward.x * u.x + bendToward.y * u.y + bendToward.z * u.z;
  const perpRaw = {
    x: bendToward.x - dot * u.x,
    y: bendToward.y - dot * u.y,
    z: bendToward.z - dot * u.z,
  };
  const p = normalize(perpRaw);
  // Angle between (-u) [elbow->shoulder] and forearm [elbow->wrist] = elbowAngleDeg
  const rad = elbowAngleDeg * DEG_TO_RAD;
  // forearm = cos(rad) * (-u) + sin(rad) * p
  return normalize({
    x: -u.x * Math.cos(rad) + p.x * Math.sin(rad),
    y: -u.y * Math.cos(rad) + p.y * Math.sin(rad),
    z: -u.z * Math.cos(rad) + p.z * Math.sin(rad),
  });
}

/**
 * Synthesizes a physically consistent 33-point MediaPipe PoseFrame in body-local space,
 * then rotates it into the requested camera view.
 */
export function buildPoseFrame(timestampMs: number, params: BodyPoseParams = {}): PoseFrame {
  const view = params.view ?? 'front';
  const yawDeg = viewToYawDeg(view);
  const torsoPitchRad = (params.torsoPitchDeg ?? 0) * DEG_TO_RAD;
  const torsoLateralRad = (params.torsoLateralDeg ?? 0) * DEG_TO_RAD;
  const neckTotalPitchRad =
    ((params.torsoPitchDeg ?? 0) + (params.neckRelPitchDeg ?? 0)) * DEG_TO_RAD;

  const torsoLen = 0.5;
  const hipHalfWidth = 0.12;
  const shoulderHalfWidth = 0.18;
  const upperArmLen = 0.3;
  const forearmLen = 0.28;
  const thighLen = 0.42;
  const shinLen = 0.42;
  const neckLen = 0.16;

  // Torso axis from hip midpoint to shoulder midpoint in body-local space:
  // Upright is (0, -1, 0). Forward pitch tilts toward -z; lateral lean tilts toward +x (left).
  const torsoUnit = normalize({
    x: Math.sin(torsoLateralRad),
    y: -Math.cos(torsoPitchRad) * Math.cos(torsoLateralRad),
    z: -Math.sin(torsoPitchRad) * Math.cos(torsoLateralRad),
  });

  const neckUnit = normalize({
    x: Math.sin(torsoLateralRad),
    y: -Math.cos(neckTotalPitchRad) * Math.cos(torsoLateralRad),
    z: -Math.sin(neckTotalPitchRad) * Math.cos(torsoLateralRad),
  });

  const hipMid: Vec3 = { x: 0, y: 0, z: 0 };
  const shoulderMid = add(hipMid, scale(torsoUnit, torsoLen));

  const leftHip: Vec3 = { x: hipHalfWidth, y: 0, z: 0 };
  const rightHip: Vec3 = { x: -hipHalfWidth, y: 0, z: 0 };

  const leftShrug = scale(torsoUnit, params.leftShrugM ?? 0);
  const rightShrug = scale(torsoUnit, params.rightShrugM ?? 0);

  const leftShoulder = add(
    add(shoulderMid, { x: shoulderHalfWidth, y: 0, z: 0 }),
    leftShrug,
  );
  const rightShoulder = add(
    add(shoulderMid, { x: -shoulderHalfWidth, y: 0, z: 0 }),
    rightShrug,
  );

  // Head/ears anchored from un-shrugged shoulderMid along neckUnit so shrugging narrows ear-shoulder gap!
  const headCenter = add(shoulderMid, scale(neckUnit, neckLen));
  const leftEar = add(headCenter, { x: 0.08, y: 0, z: 0 });
  const rightEar = add(headCenter, { x: -0.08, y: 0, z: 0 });
  const noseForward = normalize({
    x: 0,
    y: Math.sin(neckTotalPitchRad),
    z: -Math.cos(neckTotalPitchRad),
  });
  const nose = add(headCenter, scale(noseForward, 0.1));

  // Arms
  const lUpperDir = normalize(params.leftUpperArmDir ?? { x: 0.05, y: 1, z: 0 });
  const rUpperDir = normalize(params.rightUpperArmDir ?? { x: -0.05, y: 1, z: 0 });
  const lForeDir = normalize(params.leftForearmDir ?? lUpperDir);
  const rForeDir = normalize(params.rightForearmDir ?? rUpperDir);

  const leftElbow = add(leftShoulder, scale(lUpperDir, upperArmLen));
  const rightElbow = add(rightShoulder, scale(rUpperDir, upperArmLen));
  const leftWrist = add(leftElbow, scale(lForeDir, forearmLen));
  const rightWrist = add(rightElbow, scale(rForeDir, forearmLen));

  // Legs
  const lThighDir = normalize(params.leftThighDir ?? { x: 0, y: 1, z: 0 });
  const rThighDir = normalize(params.rightThighDir ?? { x: 0, y: 1, z: 0 });
  const lShinDir = normalize(params.leftShinDir ?? { x: 0, y: 1, z: 0 });
  const rShinDir = normalize(params.rightShinDir ?? { x: 0, y: 1, z: 0 });

  const leftKnee = add(leftHip, scale(lThighDir, thighLen));
  const rightKnee = add(rightHip, scale(rThighDir, thighLen));
  const leftAnkle = add(leftKnee, scale(lShinDir, shinLen));
  const rightAnkle = add(rightKnee, scale(rShinDir, shinLen));

  const localPoints: Vec3[] = Array.from({ length: MEDIAPIPE_LANDMARK_COUNT }, () => ({
    x: 0,
    y: 0,
    z: 0,
  }));

  localPoints[LandmarkIndex.NOSE] = nose;
  localPoints[LandmarkIndex.LEFT_EYE_INNER] = add(nose, { x: 0.02, y: -0.02, z: 0.02 });
  localPoints[LandmarkIndex.LEFT_EYE] = add(nose, { x: 0.035, y: -0.02, z: 0.02 });
  localPoints[LandmarkIndex.LEFT_EYE_OUTER] = add(nose, { x: 0.05, y: -0.02, z: 0.02 });
  localPoints[LandmarkIndex.RIGHT_EYE_INNER] = add(nose, { x: -0.02, y: -0.02, z: 0.02 });
  localPoints[LandmarkIndex.RIGHT_EYE] = add(nose, { x: -0.035, y: -0.02, z: 0.02 });
  localPoints[LandmarkIndex.RIGHT_EYE_OUTER] = add(nose, { x: -0.05, y: -0.02, z: 0.02 });
  localPoints[LandmarkIndex.LEFT_EAR] = leftEar;
  localPoints[LandmarkIndex.RIGHT_EAR] = rightEar;
  localPoints[LandmarkIndex.MOUTH_LEFT] = add(nose, { x: 0.025, y: 0.04, z: 0.01 });
  localPoints[LandmarkIndex.MOUTH_RIGHT] = add(nose, { x: -0.025, y: 0.04, z: 0.01 });
  localPoints[LandmarkIndex.LEFT_SHOULDER] = leftShoulder;
  localPoints[LandmarkIndex.RIGHT_SHOULDER] = rightShoulder;
  localPoints[LandmarkIndex.LEFT_ELBOW] = leftElbow;
  localPoints[LandmarkIndex.RIGHT_ELBOW] = rightElbow;
  localPoints[LandmarkIndex.LEFT_WRIST] = leftWrist;
  localPoints[LandmarkIndex.RIGHT_WRIST] = rightWrist;
  localPoints[LandmarkIndex.LEFT_PINKY] = add(leftWrist, scale(lForeDir, 0.06));
  localPoints[LandmarkIndex.RIGHT_PINKY] = add(rightWrist, scale(rForeDir, 0.06));
  localPoints[LandmarkIndex.LEFT_INDEX] = add(leftWrist, scale(lForeDir, 0.07));
  localPoints[LandmarkIndex.RIGHT_INDEX] = add(rightWrist, scale(rForeDir, 0.07));
  localPoints[LandmarkIndex.LEFT_THUMB] = add(leftWrist, scale(lForeDir, 0.04));
  localPoints[LandmarkIndex.RIGHT_THUMB] = add(rightWrist, scale(rForeDir, 0.04));
  localPoints[LandmarkIndex.LEFT_HIP] = leftHip;
  localPoints[LandmarkIndex.RIGHT_HIP] = rightHip;
  localPoints[LandmarkIndex.LEFT_KNEE] = leftKnee;
  localPoints[LandmarkIndex.RIGHT_KNEE] = rightKnee;
  localPoints[LandmarkIndex.LEFT_ANKLE] = leftAnkle;
  localPoints[LandmarkIndex.RIGHT_ANKLE] = rightAnkle;
  localPoints[LandmarkIndex.LEFT_HEEL] = add(leftAnkle, { x: 0, y: 0.05, z: 0.05 });
  localPoints[LandmarkIndex.RIGHT_HEEL] = add(rightAnkle, { x: 0, y: 0.05, z: 0.05 });
  localPoints[LandmarkIndex.LEFT_FOOT_INDEX] = add(leftAnkle, { x: 0, y: 0.05, z: -0.14 });
  localPoints[LandmarkIndex.RIGHT_FOOT_INDEX] = add(rightAnkle, { x: 0, y: 0.05, z: -0.14 });

  const defaultVis = params.defaultVisibility ?? 0.95;
  const overrides = params.visibilityOverrides ?? {};

  const worldLandmarks: WorldLandmark[] = localPoints.map((pt, idx) => {
    const rotated = rotateY(pt, yawDeg);
    const vis = overrides[idx as LandmarkId] ?? defaultVis;
    return {
      x: rotated.x,
      y: rotated.y,
      z: rotated.z,
      visibility: vis,
    };
  });

  // Simple perspective-like normalized 2D projection
  const landmarks: NormalizedLandmark[] = worldLandmarks.map((w) => ({
    x: 0.5 + w.x * 0.4,
    y: 0.5 + w.y * 0.4,
    z: w.z,
    visibility: w.visibility,
  }));

  return {
    timestampMs,
    landmarks,
    worldLandmarks,
  };
}

/**
 * Generates a multi-rep PoseFrame sequence by interpolating phase progress p in [0, 1] -> [1, 0].
 * Uses real timestamps derived from exact phase durations (ms).
 */
export function generateRepSequence(options: {
  reps: number;
  phase1Ms: number;
  phase2Ms: number;
  restMs?: number;
  fps?: number;
  buildFrameAtProgress: (progress: number, repIndex: number, timestampMs: number) => PoseFrame;
}): PoseFrame[] {
  const { reps, phase1Ms, phase2Ms, restMs = 200, fps = 30, buildFrameAtProgress } = options;
  const stepMs = Math.round(1000 / fps);
  const frames: PoseFrame[] = [];
  let t = 0;

  // Initial rest baseline frames
  const initSteps = Math.max(3, Math.round(restMs / stepMs));
  for (let i = 0; i < initSteps; i++) {
    frames.push(buildFrameAtProgress(0, 0, t));
    t += stepMs;
  }

  for (let r = 0; r < reps; r++) {
    const p1Steps = Math.max(4, Math.round(phase1Ms / stepMs));
    for (let i = 1; i <= p1Steps; i++) {
      const p = i / p1Steps;
      frames.push(buildFrameAtProgress(p, r, t));
      t += stepMs;
    }

    const p2Steps = Math.max(4, Math.round(phase2Ms / stepMs));
    for (let i = 1; i <= p2Steps; i++) {
      const p = 1 - i / p2Steps;
      frames.push(buildFrameAtProgress(p, r, t));
      t += stepMs;
    }

    const pauseSteps = Math.max(2, Math.round(restMs / stepMs));
    for (let i = 0; i < pauseSteps; i++) {
      frames.push(buildFrameAtProgress(0, r, t));
      t += stepMs;
    }
  }

  return frames;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
