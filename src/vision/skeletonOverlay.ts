import { resolveCriticalLandmarks } from '../core/reliability.ts';
import { getExerciseRule } from '../rules/index.ts';
import type { ExerciseId } from '../types/analysis.ts';
import {
  LandmarkIndex,
  type BodySide,
  type LandmarkId,
  type PoseFrame,
} from '../types/pose.ts';

export const LOW_CONFIDENCE_THRESHOLD = 0.6;
export const CRITICAL_OCCLUSION_THRESHOLD = 0.45;

/**
 * Standard MediaPipe Pose 33-landmark anatomical skeleton connections.
 */
export const POSE_CONNECTIONS: ReadonlyArray<readonly [LandmarkId, LandmarkId]> = [
  // Head / ears
  [LandmarkIndex.LEFT_EAR, LandmarkIndex.LEFT_EYE_OUTER],
  [LandmarkIndex.LEFT_EYE_OUTER, LandmarkIndex.NOSE],
  [LandmarkIndex.NOSE, LandmarkIndex.RIGHT_EYE_OUTER],
  [LandmarkIndex.RIGHT_EYE_OUTER, LandmarkIndex.RIGHT_EAR],
  // Torso
  [LandmarkIndex.LEFT_SHOULDER, LandmarkIndex.RIGHT_SHOULDER],
  [LandmarkIndex.LEFT_SHOULDER, LandmarkIndex.LEFT_HIP],
  [LandmarkIndex.RIGHT_SHOULDER, LandmarkIndex.RIGHT_HIP],
  [LandmarkIndex.LEFT_HIP, LandmarkIndex.RIGHT_HIP],
  // Left arm
  [LandmarkIndex.LEFT_SHOULDER, LandmarkIndex.LEFT_ELBOW],
  [LandmarkIndex.LEFT_ELBOW, LandmarkIndex.LEFT_WRIST],
  [LandmarkIndex.LEFT_WRIST, LandmarkIndex.LEFT_INDEX],
  [LandmarkIndex.LEFT_WRIST, LandmarkIndex.LEFT_PINKY],
  // Right arm
  [LandmarkIndex.RIGHT_SHOULDER, LandmarkIndex.RIGHT_ELBOW],
  [LandmarkIndex.RIGHT_ELBOW, LandmarkIndex.RIGHT_WRIST],
  [LandmarkIndex.RIGHT_WRIST, LandmarkIndex.RIGHT_INDEX],
  [LandmarkIndex.RIGHT_WRIST, LandmarkIndex.RIGHT_PINKY],
  // Left leg
  [LandmarkIndex.LEFT_HIP, LandmarkIndex.LEFT_KNEE],
  [LandmarkIndex.LEFT_KNEE, LandmarkIndex.LEFT_ANKLE],
  [LandmarkIndex.LEFT_ANKLE, LandmarkIndex.LEFT_HEEL],
  [LandmarkIndex.LEFT_ANKLE, LandmarkIndex.LEFT_FOOT_INDEX],
  // Right leg
  [LandmarkIndex.RIGHT_HIP, LandmarkIndex.RIGHT_KNEE],
  [LandmarkIndex.RIGHT_KNEE, LandmarkIndex.RIGHT_ANKLE],
  [LandmarkIndex.RIGHT_ANKLE, LandmarkIndex.RIGHT_HEEL],
  [LandmarkIndex.RIGHT_ANKLE, LandmarkIndex.RIGHT_FOOT_INDEX],
];

/**
 * Traditional Chinese major joint labels required on the live skeleton overlay.
 */
export const MAJOR_JOINT_LABELS: Readonly<Partial<Record<LandmarkId, string>>> = {
  [LandmarkIndex.LEFT_EAR]: '耳',
  [LandmarkIndex.RIGHT_EAR]: '耳',
  [LandmarkIndex.LEFT_SHOULDER]: '肩',
  [LandmarkIndex.RIGHT_SHOULDER]: '肩',
  [LandmarkIndex.LEFT_ELBOW]: '肘',
  [LandmarkIndex.RIGHT_ELBOW]: '肘',
  [LandmarkIndex.LEFT_WRIST]: '腕',
  [LandmarkIndex.RIGHT_WRIST]: '腕',
  [LandmarkIndex.LEFT_HIP]: '髖',
  [LandmarkIndex.RIGHT_HIP]: '髖',
  [LandmarkIndex.LEFT_KNEE]: '膝',
  [LandmarkIndex.RIGHT_KNEE]: '膝',
  [LandmarkIndex.LEFT_ANKLE]: '踝',
  [LandmarkIndex.RIGHT_ANKLE]: '踝',
};

export interface BoneStrokeStyle {
  color: string;
  dashed: boolean;
  lineWidth: number;
}

/**
 * Computes stroke color and dashed/solid styling for a skeleton bone segment.
 * Low-confidence critical segments render as dashed amber/red warnings.
 */
export function getBoneStrokeStyle(
  visA: number,
  visB: number,
  isCritical: boolean,
): BoneStrokeStyle {
  const minVis = Math.min(visA, visB);

  if (minVis < CRITICAL_OCCLUSION_THRESHOLD) {
    return {
      color: '#EF4444', // crisp alert red
      dashed: true,
      lineWidth: isCritical ? 3 : 2,
    };
  }

  if (minVis < LOW_CONFIDENCE_THRESHOLD) {
    return {
      color: '#F59E0B', // warning amber
      dashed: true,
      lineWidth: isCritical ? 3 : 2,
    };
  }

  return {
    color: isCritical ? '#C8FF2E' : 'rgba(52, 211, 153, 0.72)',
    dashed: false,
    lineWidth: isCritical ? 3 : 2,
  };
}

export interface JointLabelSpec {
  landmarkId: LandmarkId;
  label: string;
  x: number;
  y: number;
  visibility: number;
  isCritical: boolean;
  isLowConfidence: boolean;
}

/**
 * Builds de-cluttered Traditional Chinese joint label positions so overlapping
 * left/right landmarks in side views do not collide on a 390px phone screen.
 */
export function buildJointLabelSpecs(params: {
  frame: PoseFrame;
  width: number;
  height: number;
  criticalSet: ReadonlySet<LandmarkId>;
  activeSide: BodySide;
}): JointLabelSpec[] {
  const { frame, width, height, criticalSet, activeSide } = params;
  const preferredOrder: LandmarkId[] =
    activeSide === 'left'
      ? [
          LandmarkIndex.LEFT_EAR,
          LandmarkIndex.LEFT_SHOULDER,
          LandmarkIndex.LEFT_ELBOW,
          LandmarkIndex.LEFT_WRIST,
          LandmarkIndex.LEFT_HIP,
          LandmarkIndex.LEFT_KNEE,
          LandmarkIndex.LEFT_ANKLE,
          LandmarkIndex.RIGHT_EAR,
          LandmarkIndex.RIGHT_SHOULDER,
          LandmarkIndex.RIGHT_ELBOW,
          LandmarkIndex.RIGHT_WRIST,
          LandmarkIndex.RIGHT_HIP,
          LandmarkIndex.RIGHT_KNEE,
          LandmarkIndex.RIGHT_ANKLE,
        ]
      : [
          LandmarkIndex.RIGHT_EAR,
          LandmarkIndex.RIGHT_SHOULDER,
          LandmarkIndex.RIGHT_ELBOW,
          LandmarkIndex.RIGHT_WRIST,
          LandmarkIndex.RIGHT_HIP,
          LandmarkIndex.RIGHT_KNEE,
          LandmarkIndex.RIGHT_ANKLE,
          LandmarkIndex.LEFT_EAR,
          LandmarkIndex.LEFT_SHOULDER,
          LandmarkIndex.LEFT_ELBOW,
          LandmarkIndex.LEFT_WRIST,
          LandmarkIndex.LEFT_HIP,
          LandmarkIndex.LEFT_KNEE,
          LandmarkIndex.LEFT_ANKLE,
        ];

  const placed: JointLabelSpec[] = [];

  for (const id of preferredOrder) {
    const label = MAJOR_JOINT_LABELS[id];
    const lm = frame.landmarks[id];
    if (!label || !lm) continue;

    const x = lm.x * width;
    const y = lm.y * height;

    // Skip far-side duplicate labels that are visually stacked on top of the active side
    const collides = placed.some((p) => Math.hypot(p.x - x, p.y - y) < 22);
    if (collides) continue;

    const isCritical = criticalSet.has(id);
    const vis = frame.worldLandmarks[id]?.visibility ?? lm.visibility;
    placed.push({
      landmarkId: id,
      label,
      x,
      y,
      visibility: vis,
      isCritical,
      isLowConfidence: vis < LOW_CONFIDENCE_THRESHOLD,
    });
  }

  return placed;
}

export interface DrawSkeletonOptions {
  canvas: HTMLCanvasElement;
  frame: PoseFrame | null;
  exerciseId: ExerciseId;
  activeSide: BodySide;
  /** When true, renders a subtle dark synthetic gym stage backdrop (used in Demo Mode). */
  drawSyntheticBackdrop?: boolean;
  demoSubtitle?: string;
}

/**
 * Renders the 33-point MediaPipe Pose skeleton, confidence-coded bone lines
 * (dashed warning style for low confidence), and Traditional Chinese joint tags.
 */
export function drawSkeletonOverlay(options: DrawSkeletonOptions): void {
  const {
    canvas,
    frame,
    exerciseId,
    activeSide,
    drawSyntheticBackdrop = false,
    demoSubtitle,
  } = options;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const displayWidth = canvas.clientWidth || canvas.width || 390;
  const displayHeight = canvas.clientHeight || canvas.height || 520;

  if (
    canvas.width !== Math.round(displayWidth * dpr) ||
    canvas.height !== Math.round(displayHeight * dpr)
  ) {
    canvas.width = Math.round(displayWidth * dpr);
    canvas.height = Math.round(displayHeight * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, displayWidth, displayHeight);

  if (drawSyntheticBackdrop) {
    // Sleek dark gym stage backdrop for built-in Demo Mode (no flashy grid clutter)
    const grad = ctx.createLinearGradient(0, 0, 0, displayHeight);
    grad.addColorStop(0, '#10141B');
    grad.addColorStop(1, '#080A0E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, displayWidth, displayHeight);

    // Subtle floor reference line
    const floorY = displayHeight * 0.87;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(20, floorY);
    ctx.lineTo(displayWidth - 20, floorY);
    ctx.stroke();

    if (demoSubtitle) {
      ctx.font = '600 11px "Noto Sans TC", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(demoSubtitle, 14, 14);
    }
  }

  if (!frame || frame.landmarks.length < 33) {
    ctx.restore();
    return;
  }

  const rule = getExerciseRule(exerciseId);
  const criticalIds = resolveCriticalLandmarks(
    rule.reliabilityConfig.criticalLandmarks,
    activeSide,
  );
  const criticalSet = new Set<LandmarkId>(criticalIds);

  // 1. Draw bone connections
  for (const [idxA, idxB] of POSE_CONNECTIONS) {
    const ptA = frame.landmarks[idxA];
    const ptB = frame.landmarks[idxB];
    if (!ptA || !ptB) continue;

    const visA = frame.worldLandmarks[idxA]?.visibility ?? ptA.visibility;
    const visB = frame.worldLandmarks[idxB]?.visibility ?? ptB.visibility;
    const isCritical = criticalSet.has(idxA) && criticalSet.has(idxB);
    const style = getBoneStrokeStyle(visA, visB, isCritical);

    ctx.save();
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.lineWidth;
    ctx.lineCap = 'round';
    ctx.setLineDash(style.dashed ? [6, 5] : []);
    ctx.beginPath();
    ctx.moveTo(ptA.x * displayWidth, ptA.y * displayHeight);
    ctx.lineTo(ptB.x * displayWidth, ptB.y * displayHeight);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Draw all 33 landmark nodes
  for (let i = 0; i < frame.landmarks.length; i++) {
    const id = i as LandmarkId;
    const pt = frame.landmarks[id];
    const vis = frame.worldLandmarks[id]?.visibility ?? pt.visibility;
    const isCritical = criticalSet.has(id);
    const x = pt.x * displayWidth;
    const y = pt.y * displayHeight;

    const radius = isCritical ? 4.5 : 2.8;
    let fill = '#34D399';
    if (vis < CRITICAL_OCCLUSION_THRESHOLD) {
      fill = '#EF4444';
    } else if (vis < LOW_CONFIDENCE_THRESHOLD) {
      fill = '#F59E0B';
    } else if (isCritical) {
      fill = '#C8FF2E';
    }

    // Warning dashed ring around low-confidence critical joints
    if (isCritical && vis < LOW_CONFIDENCE_THRESHOLD) {
      ctx.save();
      ctx.strokeStyle = fill;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.arc(x, y, radius + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = '#0B0D10';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // 3. Draw Traditional Chinese major joint labels (肩、肘、腕、髖、膝、踝、耳)
  const labels = buildJointLabelSpecs({
    frame,
    width: displayWidth,
    height: displayHeight,
    criticalSet,
    activeSide,
  });

  ctx.font = '700 11px "Noto Sans TC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const item of labels) {
    const labelX = Math.min(displayWidth - 16, Math.max(16, item.x + 14));
    const labelY = Math.min(displayHeight - 14, Math.max(14, item.y - 12));

    const badgeW = 20;
    const badgeH = 18;
    const r = 5;

    ctx.fillStyle = item.isLowConfidence
      ? item.visibility < CRITICAL_OCCLUSION_THRESHOLD
        ? 'rgba(239, 68, 68, 0.92)'
        : 'rgba(245, 158, 11, 0.92)'
      : 'rgba(11, 13, 16, 0.84)';

    ctx.beginPath();
    ctx.roundRect(labelX - badgeW / 2, labelY - badgeH / 2, badgeW, badgeH, r);
    ctx.fill();

    if (item.isCritical && !item.isLowConfidence) {
      ctx.strokeStyle = 'rgba(200, 255, 46, 0.65)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.fillStyle = item.isLowConfidence ? '#0B0D10' : '#F8FAFC';
    ctx.fillText(item.label, labelX, labelY + 0.5);
  }

  ctx.restore();
}
