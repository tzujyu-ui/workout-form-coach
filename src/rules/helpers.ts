import {
  angleFromDownVertical,
  clamp,
  detectFacingDirectionX,
  getHipMidpoint,
  getNormalizedEarShoulderGap,
  getShoulderMidpoint,
  getSideLandmarks,
  mean,
  signedDepthTiltDeg,
  signedLateralTiltDeg,
  signedSagittalTiltDeg,
} from '../core/geometry.ts';
import type {
  DimensionEvaluation,
  DimensionKey,
  FormIssue,
  ReliabilityResult,
  RepEvaluation,
  RepSegment,
  RepTempo,
  Severity,
} from '../types/analysis.ts';
import type { BodySide, PoseFrame } from '../types/pose.ts';
import type { PoseBaseline } from './types.ts';

export const DEFAULT_DIMENSION_WEIGHTS: Readonly<Record<DimensionKey, number>> = {
  rom: 0.4,
  symmetry: 0.2,
  compensation: 0.25,
  tempo: 0.15,
};

const SEVERITY_RANK: Record<Severity, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Normalizes an angle difference into [-180, 180] degrees.
 */
export function normalizeAngleDiffDeg(diff: number): number {
  let d = diff % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

/**
 * Computes relative cervical sagittal angle (neck angle minus torso angle) along facingDirX.
 * 0 deg = neutral cervical spine aligned with torso.
 * Positive = forward head / chin poke / head drooping / lifting head off incline bench.
 * Negative = cervical extension / craning head back / looking up.
 */
export function getRelativeNeckSagittalDeg(
  frame: PoseFrame,
  side: BodySide,
  facingDirX: 1 | -1,
): number | null {
  const w = frame.worldLandmarks;
  const { ear, shoulder, hip } = getSideLandmarks(side);
  const other = getSideLandmarks(side === 'left' ? 'right' : 'left');

  const useMidline =
    w[other.ear].visibility >= 0.45 &&
    w[other.shoulder].visibility >= 0.45 &&
    w[other.hip].visibility >= 0.45;

  const earPt = useMidline
    ? {
        x: (w[ear].x + w[other.ear].x) * 0.5,
        y: (w[ear].y + w[other.ear].y) * 0.5,
        z: (w[ear].z + w[other.ear].z) * 0.5,
      }
    : w[ear];
  const shoulderPt = useMidline ? getShoulderMidpoint(frame) : w[shoulder];
  const hipPt = useMidline ? getHipMidpoint(frame) : w[hip];

  const torsoAngle = signedSagittalTiltDeg(hipPt, shoulderPt, facingDirX);
  const neckAngle = signedSagittalTiltDeg(shoulderPt, earPt, facingDirX);
  if (torsoAngle === null || neckAngle === null) return null;

  return normalizeAngleDiffDeg(neckAngle - torsoAngle);
}

/**
 * Computes signed sagittal angle of the upper arm (shoulder -> elbow) relative to straight down (0, +1, 0).
 * 0 deg = arm hanging vertically down.
 * Positive = elbow swung forward along facingDirX.
 * Negative = elbow pulled behind the shoulder line.
 */
export function getUpperArmSagittalFromDownDeg(
  frame: PoseFrame,
  side: BodySide,
  facingDirX: 1 | -1,
): number | null {
  const { shoulder, elbow } = getSideLandmarks(side);
  const s = frame.worldLandmarks[shoulder];
  const e = frame.worldLandmarks[elbow];
  const forward = (e.x - s.x) * facingDirX;
  const down = e.y - s.y; // +y is downward
  if (Math.hypot(forward, down) < 1e-6) return null;
  return Math.atan2(forward, down) * (180 / Math.PI);
}

/**
 * Computes baseline posture metrics from the start of a set/rep.
 */
export function computePoseBaseline(
  frames: readonly PoseFrame[],
  reliability: ReliabilityResult,
): PoseBaseline {
  const sampleCount = Math.min(5, frames.length);
  const sample = frames.slice(0, sampleCount);
  const activeSide = reliability.metrics.activeSide;
  const facingDirX = sample.length > 0 ? detectFacingDirectionX(sample[0], activeSide) : 1;

  const torsoSagittals: number[] = [];
  const torsoLaterals: number[] = [];
  const torsoDepths: number[] = [];
  const leftGaps: number[] = [];
  const rightGaps: number[] = [];
  const upperArmSagittals: number[] = [];

  for (const frame of sample) {
    const hipMid = getHipMidpoint(frame);
    const shoulderMid = getShoulderMidpoint(frame);

    const sag = signedSagittalTiltDeg(hipMid, shoulderMid, facingDirX);
    if (sag !== null) torsoSagittals.push(sag);

    const lat = signedLateralTiltDeg(hipMid, shoulderMid);
    if (lat !== null) torsoLaterals.push(lat);

    const dep = signedDepthTiltDeg(hipMid, shoulderMid);
    if (dep !== null) torsoDepths.push(dep);

    const lg = getNormalizedEarShoulderGap(frame, 'left');
    if (lg !== null) leftGaps.push(lg);

    const rg = getNormalizedEarShoulderGap(frame, 'right');
    if (rg !== null) rightGaps.push(rg);

    const ua = getUpperArmSagittalFromDownDeg(frame, activeSide, facingDirX);
    if (ua !== null) upperArmSagittals.push(ua);
  }

  return {
    activeSide,
    facingDirX,
    detectedView: reliability.metrics.detectedView,
    bilateralVisible: reliability.metrics.bilateralVisible,
    initialTorsoSagittalDeg: torsoSagittals.length > 0 ? mean(torsoSagittals) : null,
    initialTorsoLateralDeg: torsoLaterals.length > 0 ? mean(torsoLaterals) : null,
    initialTorsoDepthDeg: torsoDepths.length > 0 ? mean(torsoDepths) : null,
    initialEarShoulderGapLeft: leftGaps.length > 0 ? mean(leftGaps) : null,
    initialEarShoulderGapRight: rightGaps.length > 0 ? mean(rightGaps) : null,
    initialUpperArmSagittalDeg:
      upperArmSagittals.length > 0 ? mean(upperArmSagittals) : null,
  };
}

/**
 * Computes maximum relative drop in ear-shoulder vertical gap (shrug indicator).
 * E.g., 0.30 means ear-shoulder gap shrank by 30% compared to resting baseline.
 */
export function computeMaxShrugDropRatio(
  frames: readonly PoseFrame[],
  baseline: PoseBaseline,
  sides: readonly BodySide[],
): number {
  let maxDrop = 0;
  for (const side of sides) {
    const baseGap =
      side === 'left'
        ? baseline.initialEarShoulderGapLeft
        : baseline.initialEarShoulderGapRight;
    if (baseGap === null || baseGap <= 0.05) continue;

    for (const frame of frames) {
      const gap = getNormalizedEarShoulderGap(frame, side);
      if (gap === null) continue;
      const drop = (baseGap - gap) / baseGap;
      if (drop > maxDrop) {
        maxDrop = drop;
      }
    }
  }
  return maxDrop;
}

/**
 * Helper for unilateral upper-body exercises viewed from front/back:
 * chooses the arm that exhibits the larger shoulder abduction/elevation range.
 */
export function detectActiveArmByAbductionRange(
  frames: readonly PoseFrame[],
  defaultSide: BodySide,
): BodySide {
  let leftMin = Infinity;
  let leftMax = -Infinity;
  let rightMin = Infinity;
  let rightMax = -Infinity;

  for (const frame of frames) {
    const ls = getSideLandmarks('left');
    const rs = getSideLandmarks('right');

    const la = angleFromDownVertical(
      frame.worldLandmarks[ls.shoulder],
      frame.worldLandmarks[ls.elbow],
    );
    const ra = angleFromDownVertical(
      frame.worldLandmarks[rs.shoulder],
      frame.worldLandmarks[rs.elbow],
    );

    if (la !== null) {
      if (la < leftMin) leftMin = la;
      if (la > leftMax) leftMax = la;
    }
    if (ra !== null) {
      if (ra < rightMin) rightMin = ra;
      if (ra > rightMax) rightMax = ra;
    }
  }

  const leftRange = Number.isFinite(leftMin) ? leftMax - leftMin : 0;
  const rightRange = Number.isFinite(rightMin) ? rightMax - rightMin : 0;

  if (Math.abs(leftRange - rightRange) < 5) {
    return defaultSide;
  }
  return leftRange > rightRange ? 'left' : 'right';
}

export interface TempoEvaluationOptions {
  minEccentricMs?: number;
  minTotalMs?: number;
  maxDeviationRatio?: number;
}

/**
 * Evaluates tempo control (eccentric speed, total rep duration, and consistency vs set average).
 */
export function evaluateTempoIssues(
  tempo: RepTempo,
  setAvgTotalMs: number | null,
  options: TempoEvaluationOptions = {},
): FormIssue[] {
  const minEccentricMs = options.minEccentricMs ?? 650;
  const minTotalMs = options.minTotalMs ?? 1100;
  const maxDeviationRatio = options.maxDeviationRatio ?? 0.35;

  const issues: FormIssue[] = [];

  if (tempo.eccentricMs < minEccentricMs) {
    issues.push({
      code: 'TEMPO_FAST_ECCENTRIC',
      dimension: 'tempo',
      severity: 'medium',
      penalty: 35,
      messageZh: '離心回放過快，請放慢下放速度保持張力控制',
      detail: `eccentricMs=${tempo.eccentricMs}`,
    });
  } else if (tempo.totalMs < minTotalMs) {
    issues.push({
      code: 'TEMPO_TOO_FAST',
      dimension: 'tempo',
      severity: 'low',
      penalty: 20,
      messageZh: '單下節奏偏快，建議放慢動作以確保發力穩定',
      detail: `totalMs=${tempo.totalMs}`,
    });
  }

  if (setAvgTotalMs !== null && setAvgTotalMs > 0) {
    const deviation = Math.abs(tempo.totalMs - setAvgTotalMs) / setAvgTotalMs;
    if (deviation > maxDeviationRatio) {
      issues.push({
        code: 'TEMPO_INCONSISTENT',
        dimension: 'tempo',
        severity: 'low',
        penalty: 20,
        messageZh: '本下節奏與整組平均差異偏大，請維持穩定速度',
        detail: `deviation=${(deviation * 100).toFixed(0)}%`,
      });
    }
  }

  return issues;
}

/**
 * Strictly constructs an unreliable RepEvaluation with score === null (never fabricates scores).
 */
export function buildUnreliableRepEvaluation(
  rep: RepSegment,
  reliability: ReliabilityResult,
): RepEvaluation {
  const emptyDim: DimensionEvaluation = {
    status: 'evaluated',
    score: null,
    weight: 0,
    issues: [],
  };

  return {
    repIndex: rep.repIndex,
    reliable: false,
    score: null,
    primaryCue: reliability.messages[0] ?? '影像可靠度不足，無法評分',
    dimensions: {
      rom: { ...emptyDim },
      symmetry: { ...emptyDim },
      compensation: { ...emptyDim },
      tempo: { ...emptyDim },
    },
    issues: [],
    tempo: rep.tempo,
    reliability,
    metrics: {},
  };
}

export interface AssembleRepEvaluationParams {
  rep: RepSegment;
  reliability: ReliabilityResult;
  romIssues: FormIssue[];
  symmetry: {
    status: 'evaluated' | 'na';
    reasonZh?: string;
    issues: FormIssue[];
  };
  compensationIssues: FormIssue[];
  tempoIssues: FormIssue[];
  metrics: Record<string, number | null>;
  positiveCue?: string;
}

function scoreDimensionFromIssues(issues: readonly FormIssue[]): number {
  const totalPenalty = issues.reduce((acc, item) => acc + item.penalty, 0);
  return Math.round(clamp(100 - totalPenalty, 0, 100));
}

/**
 * Assembles the final RepEvaluation, handling N/A symmetry weight redistribution,
 * score computation, and severity-ranked single primary coaching cue.
 */
export function assembleRepEvaluation(params: AssembleRepEvaluationParams): RepEvaluation {
  const {
    rep,
    reliability,
    romIssues,
    symmetry,
    compensationIssues,
    tempoIssues,
    metrics,
    positiveCue = '動作幅度與控制穩定，維持目前品質',
  } = params;

  if (!reliability.reliable) {
    return buildUnreliableRepEvaluation(rep, reliability);
  }

  let romWeight = DEFAULT_DIMENSION_WEIGHTS.rom;
  let symWeight = DEFAULT_DIMENSION_WEIGHTS.symmetry;
  let compWeight = DEFAULT_DIMENSION_WEIGHTS.compensation;
  let tempoWeight = DEFAULT_DIMENSION_WEIGHTS.tempo;

  if (symmetry.status === 'na') {
    const activeSum = romWeight + compWeight + tempoWeight;
    romWeight = romWeight / activeSum;
    compWeight = compWeight / activeSum;
    tempoWeight = tempoWeight / activeSum;
    symWeight = 0;
  }

  const romScore = scoreDimensionFromIssues(romIssues);
  const compScore = scoreDimensionFromIssues(compensationIssues);
  const tempoScore = scoreDimensionFromIssues(tempoIssues);
  const symScore =
    symmetry.status === 'evaluated' ? scoreDimensionFromIssues(symmetry.issues) : null;

  const dimensions: Record<DimensionKey, DimensionEvaluation> = {
    rom: {
      status: 'evaluated',
      score: romScore,
      weight: Number(romWeight.toFixed(4)),
      issues: romIssues,
    },
    symmetry: {
      status: symmetry.status,
      score: symScore,
      weight: Number(symWeight.toFixed(4)),
      reasonZh: symmetry.reasonZh,
      issues: symmetry.status === 'evaluated' ? symmetry.issues : [],
    },
    compensation: {
      status: 'evaluated',
      score: compScore,
      weight: Number(compWeight.toFixed(4)),
      issues: compensationIssues,
    },
    tempo: {
      status: 'evaluated',
      score: tempoScore,
      weight: Number(tempoWeight.toFixed(4)),
      issues: tempoIssues,
    },
  };

  const weightedTotal =
    romScore * romWeight +
    (symScore ?? 0) * symWeight +
    compScore * compWeight +
    tempoScore * tempoWeight;

  const score = Math.round(clamp(weightedTotal, 0, 100));

  const allIssues: FormIssue[] = [
    ...romIssues,
    ...(symmetry.status === 'evaluated' ? symmetry.issues : []),
    ...compensationIssues,
    ...tempoIssues,
  ];

  const sortedIssues = [...allIssues].sort((a, b) => {
    if (SEVERITY_RANK[b.severity] !== SEVERITY_RANK[a.severity]) {
      return SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    }
    return b.penalty - a.penalty;
  });

  const primaryCue = sortedIssues.length > 0 ? sortedIssues[0].messageZh : positiveCue;

  return {
    repIndex: rep.repIndex,
    reliable: true,
    score,
    primaryCue,
    dimensions,
    issues: sortedIssues,
    tempo: rep.tempo,
    reliability,
    metrics,
  };
}
