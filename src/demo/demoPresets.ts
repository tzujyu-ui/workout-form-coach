import type { ExerciseId } from '../types/analysis.ts';
import {
  LandmarkIndex,
  MEDIAPIPE_LANDMARK_COUNT,
  type CameraView,
  type LandmarkId,
  type NormalizedLandmark,
  type PoseFrame,
  type Vec3,
  type WorldLandmark,
} from '../types/pose.ts';

const DEG_TO_RAD = Math.PI / 180;

export type DemoPresetId =
  | 'standard_bulgarian_split_squat'
  | 'low_confidence_occlusion'
  | 'compensation_lat_pulldown';

export interface DemoPreset {
  id: DemoPresetId;
  titleZh: string;
  subtitleZh: string;
  tagZh: string;
  exerciseId: ExerciseId;
  expectedOutcomeZh: string;
  generateFrames: () => PoseFrame[];
}

function normalize(v: Vec3): Vec3 {
  const n = Math.hypot(v.x, v.y, v.z);
  return n < 1e-8 ? { x: 0, y: 1, z: 0 } : { x: v.x / n, y: v.y / n, z: v.z / n };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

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

function sagittalDir(forwardDeg: number): Vec3 {
  const r = forwardDeg * DEG_TO_RAD;
  return { x: 0, y: Math.cos(r), z: -Math.sin(r) };
}

function frontalArmDir(sideSign: 1 | -1, abductionDeg: number): Vec3 {
  const r = abductionDeg * DEG_TO_RAD;
  return normalize({ x: sideSign * Math.sin(r), y: Math.cos(r), z: 0 });
}

interface SyntheticFrameParams {
  view: CameraView;
  hipDropY?: number;
  torsoPitchDeg?: number;
  torsoLateralDeg?: number;
  neckRelPitchDeg?: number;
  leftShrugM?: number;
  rightShrugM?: number;
  leftUpperArmDir?: Vec3;
  rightUpperArmDir?: Vec3;
  leftForearmDir?: Vec3;
  rightForearmDir?: Vec3;
  leftThighDir?: Vec3;
  rightThighDir?: Vec3;
  leftShinDir?: Vec3;
  rightShinDir?: Vec3;
  defaultVisibility?: number;
  visibilityOverrides?: Partial<Record<LandmarkId, number>>;
}

function synthesizeDemoFrame(timestampMs: number, params: SyntheticFrameParams): PoseFrame {
  const yawDeg = params.view === 'side_right' ? 90 : params.view === 'front' ? 0 : 90;
  const pitchRad = (params.torsoPitchDeg ?? 0) * DEG_TO_RAD;
  const latRad = (params.torsoLateralDeg ?? 0) * DEG_TO_RAD;
  const neckRad = ((params.torsoPitchDeg ?? 0) + (params.neckRelPitchDeg ?? 0)) * DEG_TO_RAD;

  const torsoUnit = normalize({
    x: Math.sin(latRad),
    y: -Math.cos(pitchRad) * Math.cos(latRad),
    z: -Math.sin(pitchRad) * Math.cos(latRad),
  });
  const neckUnit = normalize({
    x: Math.sin(latRad),
    y: -Math.cos(neckRad) * Math.cos(latRad),
    z: -Math.sin(neckRad) * Math.cos(latRad),
  });

  const hipMid: Vec3 = { x: 0, y: 0, z: 0 };
  const shoulderMid = add(hipMid, scale(torsoUnit, 0.5));
  const leftHip: Vec3 = { x: 0.12, y: 0, z: 0 };
  const rightHip: Vec3 = { x: -0.12, y: 0, z: 0 };

  const leftShoulder = add(
    add(shoulderMid, { x: 0.18, y: 0, z: 0 }),
    scale(torsoUnit, params.leftShrugM ?? 0),
  );
  const rightShoulder = add(
    add(shoulderMid, { x: -0.18, y: 0, z: 0 }),
    scale(torsoUnit, params.rightShrugM ?? 0),
  );

  const headCenter = add(shoulderMid, scale(neckUnit, 0.16));
  const leftEar = add(headCenter, { x: 0.08, y: 0, z: 0 });
  const rightEar = add(headCenter, { x: -0.08, y: 0, z: 0 });
  const nose = add(
    headCenter,
    scale(normalize({ x: 0, y: Math.sin(neckRad), z: -Math.cos(neckRad) }), 0.1),
  );

  const lUpper = normalize(params.leftUpperArmDir ?? { x: 0.06, y: 1, z: 0 });
  const rUpper = normalize(params.rightUpperArmDir ?? { x: -0.06, y: 1, z: 0 });
  const lFore = normalize(params.leftForearmDir ?? lUpper);
  const rFore = normalize(params.rightForearmDir ?? rUpper);

  const leftElbow = add(leftShoulder, scale(lUpper, 0.3));
  const rightElbow = add(rightShoulder, scale(rUpper, 0.3));
  const leftWrist = add(leftElbow, scale(lFore, 0.28));
  const rightWrist = add(rightElbow, scale(rFore, 0.28));

  const lThigh = normalize(params.leftThighDir ?? { x: 0, y: 1, z: 0 });
  const rThigh = normalize(params.rightThighDir ?? { x: 0, y: 1, z: 0 });
  const lShin = normalize(params.leftShinDir ?? { x: 0, y: 1, z: 0 });
  const rShin = normalize(params.rightShinDir ?? { x: 0, y: 1, z: 0 });

  const leftKnee = add(leftHip, scale(lThigh, 0.42));
  const rightKnee = add(rightHip, scale(rThigh, 0.42));
  const leftAnkle = add(leftKnee, scale(lShin, 0.42));
  const rightAnkle = add(rightKnee, scale(rShin, 0.42));

  const local: Vec3[] = Array.from({ length: MEDIAPIPE_LANDMARK_COUNT }, () => ({
    x: 0,
    y: 0,
    z: 0,
  }));

  local[LandmarkIndex.NOSE] = nose;
  local[LandmarkIndex.LEFT_EYE_INNER] = add(nose, { x: 0.02, y: -0.02, z: 0.02 });
  local[LandmarkIndex.LEFT_EYE] = add(nose, { x: 0.035, y: -0.02, z: 0.02 });
  local[LandmarkIndex.LEFT_EYE_OUTER] = add(nose, { x: 0.05, y: -0.02, z: 0.02 });
  local[LandmarkIndex.RIGHT_EYE_INNER] = add(nose, { x: -0.02, y: -0.02, z: 0.02 });
  local[LandmarkIndex.RIGHT_EYE] = add(nose, { x: -0.035, y: -0.02, z: 0.02 });
  local[LandmarkIndex.RIGHT_EYE_OUTER] = add(nose, { x: -0.05, y: -0.02, z: 0.02 });
  local[LandmarkIndex.LEFT_EAR] = leftEar;
  local[LandmarkIndex.RIGHT_EAR] = rightEar;
  local[LandmarkIndex.MOUTH_LEFT] = add(nose, { x: 0.025, y: 0.04, z: 0.01 });
  local[LandmarkIndex.MOUTH_RIGHT] = add(nose, { x: -0.025, y: 0.04, z: 0.01 });
  local[LandmarkIndex.LEFT_SHOULDER] = leftShoulder;
  local[LandmarkIndex.RIGHT_SHOULDER] = rightShoulder;
  local[LandmarkIndex.LEFT_ELBOW] = leftElbow;
  local[LandmarkIndex.RIGHT_ELBOW] = rightElbow;
  local[LandmarkIndex.LEFT_WRIST] = leftWrist;
  local[LandmarkIndex.RIGHT_WRIST] = rightWrist;
  local[LandmarkIndex.LEFT_PINKY] = add(leftWrist, scale(lFore, 0.06));
  local[LandmarkIndex.RIGHT_PINKY] = add(rightWrist, scale(rFore, 0.06));
  local[LandmarkIndex.LEFT_INDEX] = add(leftWrist, scale(lFore, 0.07));
  local[LandmarkIndex.RIGHT_INDEX] = add(rightWrist, scale(rFore, 0.07));
  local[LandmarkIndex.LEFT_THUMB] = add(leftWrist, scale(lFore, 0.04));
  local[LandmarkIndex.RIGHT_THUMB] = add(rightWrist, scale(rFore, 0.04));
  local[LandmarkIndex.LEFT_HIP] = leftHip;
  local[LandmarkIndex.RIGHT_HIP] = rightHip;
  local[LandmarkIndex.LEFT_KNEE] = leftKnee;
  local[LandmarkIndex.RIGHT_KNEE] = rightKnee;
  local[LandmarkIndex.LEFT_ANKLE] = leftAnkle;
  local[LandmarkIndex.RIGHT_ANKLE] = rightAnkle;
  local[LandmarkIndex.LEFT_HEEL] = add(leftAnkle, { x: 0, y: 0.05, z: 0.05 });
  local[LandmarkIndex.RIGHT_HEEL] = add(rightAnkle, { x: 0, y: 0.05, z: 0.05 });
  local[LandmarkIndex.LEFT_FOOT_INDEX] = add(leftAnkle, { x: 0, y: 0.05, z: -0.14 });
  local[LandmarkIndex.RIGHT_FOOT_INDEX] = add(rightAnkle, { x: 0, y: 0.05, z: -0.14 });

  const defaultVis = params.defaultVisibility ?? 0.94;
  const overrides = params.visibilityOverrides ?? {};
  const hipDropY = params.hipDropY ?? 0;

  const worldLandmarks: WorldLandmark[] = local.map((pt, idx) => {
    const r = rotateY(pt, yawDeg);
    return {
      x: r.x,
      y: r.y,
      z: r.z,
      visibility: overrides[idx as LandmarkId] ?? defaultVis,
    };
  });

  // Project nicely into 2D canvas coordinates [0, 1] centered in the portrait viewport
  const landmarks: NormalizedLandmark[] = worldLandmarks.map((w) => ({
    x: 0.48 + w.x * 0.48,
    y: 0.44 + hipDropY + w.y * 0.42,
    z: w.z,
    visibility: w.visibility,
  }));

  return { timestampMs, landmarks, worldLandmarks };
}

function generateBulgarianSplitSquatDemo(lowConfidenceMode: boolean): PoseFrame[] {
  const fps = 18;
  const dt = Math.round(1000 / fps);
  const frames: PoseFrame[] = [];
  let t = 0;

  const pushPose = (pRaw: number, frameIdx: number, totalEst: number) => {
    const p = smoothstep(pRaw);
    const thighDeg = lerp(12, 80, p);
    const shinDeg = lerp(2, -12, p);
    const hipDropY = lerp(0, 0.14, p);

    let defaultVis = 0.95;
    let visibilityOverrides: Partial<Record<LandmarkId, number>> | undefined;

    if (lowConfidenceMode) {
      // Simulate severe low confidence & prolonged knee/hip occlusion (> 45% frames)
      defaultVis = 0.42;
      const inOccludedSpan = frameIdx > totalEst * 0.18 && frameIdx < totalEst * 0.72;
      visibilityOverrides = {
        [LandmarkIndex.RIGHT_KNEE]: inOccludedSpan ? 0.18 : 0.46,
        [LandmarkIndex.RIGHT_ANKLE]: inOccludedSpan ? 0.2 : 0.48,
        [LandmarkIndex.RIGHT_HIP]: inOccludedSpan ? 0.32 : 0.5,
      };
    }

    frames.push(
      synthesizeDemoFrame(t, {
        view: 'side_right',
        hipDropY,
        torsoPitchDeg: lerp(10, 18, p),
        neckRelPitchDeg: 2,
        rightThighDir: sagittalDir(thighDeg),
        rightShinDir: sagittalDir(shinDeg),
        leftThighDir: sagittalDir(-32),
        leftShinDir: sagittalDir(-78),
        rightUpperArmDir: sagittalDir(4),
        rightForearmDir: sagittalDir(6),
        leftUpperArmDir: sagittalDir(4),
        leftForearmDir: sagittalDir(6),
        defaultVisibility: defaultVis,
        visibilityOverrides,
      }),
    );
    t += dt;
  };

  const reps = 3;
  const eccSteps = 18; // ~1000ms
  const conSteps = 16; // ~890ms
  const restSteps = 5;
  const totalEst = restSteps + reps * (eccSteps + conSteps + restSteps);

  for (let i = 0; i < restSteps; i++) pushPose(0, frames.length, totalEst);

  for (let r = 0; r < reps; r++) {
    for (let i = 1; i <= eccSteps; i++) pushPose(i / eccSteps, frames.length, totalEst);
    for (let i = 1; i <= conSteps; i++) pushPose(1 - i / conSteps, frames.length, totalEst);
    for (let i = 0; i < restSteps; i++) pushPose(0, frames.length, totalEst);
  }

  return frames;
}

function generateCompensationLatPulldownDemo(): PoseFrame[] {
  const fps = 18;
  const dt = Math.round(1000 / fps);
  const frames: PoseFrame[] = [];
  let t = 0;

  const pushPose = (pRaw: number, repIdx: number) => {
    const p = smoothstep(pRaw);
    const lAbd = lerp(156, 44, p);
    // Rep 2 & 3 show left/right lag and shrugging compensation
    const rAbd = lerp(156, repIdx === 2 ? 72 : 44, p);
    const shrug = repIdx >= 1 ? 0.065 * p : 0;
    const sway = repIdx === 2 ? 15 * Math.sin(p * Math.PI) : 0;

    frames.push(
      synthesizeDemoFrame(t, {
        view: 'front',
        torsoLateralDeg: sway,
        leftShrugM: shrug,
        rightShrugM: shrug,
        leftUpperArmDir: frontalArmDir(1, lAbd),
        rightUpperArmDir: frontalArmDir(-1, rAbd),
        leftForearmDir: { x: 0.08, y: -1, z: 0 },
        rightForearmDir: { x: -0.08, y: -1, z: 0 },
      }),
    );
    t += dt;
  };

  for (let i = 0; i < 5; i++) pushPose(0, 0);
  for (let r = 0; r < 3; r++) {
    for (let i = 1; i <= 16; i++) pushPose(i / 16, r);
    for (let i = 1; i <= 20; i++) pushPose(1 - i / 20, r);
    for (let i = 0; i < 5; i++) pushPose(0, r);
  }

  return frames;
}

export const DEMO_PRESETS: readonly DemoPreset[] = [
  {
    id: 'standard_bulgarian_split_squat',
    titleZh: '標準保加利亞分腿蹲（3 下）',
    subtitleZh: '完整側面骨架、穩定離心與深蹲幅度',
    tagZh: '標準範例',
    exerciseId: 'bulgarian_split_squat',
    expectedOutcomeZh: '高分通過・即時顯示次數與正面回饋',
    generateFrames: () => generateBulgarianSplitSquatDemo(false),
  },
  {
    id: 'low_confidence_occlusion',
    titleZh: '低信心度遮擋模擬',
    subtitleZh: '關鍵關節信心低落與連續遮擋（虛線紅黃警示）',
    tagZh: '拒判測試',
    exerciseId: 'bulgarian_split_squat',
    expectedOutcomeZh: '觸發可信度閘門・顯示無法可靠分析（無假分數）',
    generateFrames: () => generateBulgarianSplitSquatDemo(true),
  },
  {
    id: 'compensation_lat_pulldown',
    titleZh: '代償扣分示範（寬握高位下拉）',
    subtitleZh: '第 2-3 下出現聳肩、左右不同步與軀幹晃動',
    tagZh: '代償示範',
    exerciseId: 'lat_pulldown',
    expectedOutcomeZh: '偵測聳肩與不對稱・產出 Top 問題與修正提示',
    generateFrames: () => generateCompensationLatPulldownDemo(),
  },
];
