import {
  angleFromDownVertical,
  calculateAngle3D,
  getHipMidpoint,
  getShoulderMidpoint,
  getTorsoLength,
  signedLateralTiltDeg,
} from '../../core/geometry.ts';
import type { FormIssue } from '../../types/analysis.ts';
import { LandmarkIndex, type PoseFrame } from '../../types/pose.ts';
import {
  assembleRepEvaluation,
  computeMaxShrugDropRatio,
  evaluateTempoIssues,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

function getBilateralElbowAngles(frame: PoseFrame): {
  left: number | null;
  right: number | null;
} {
  const w = frame.worldLandmarks;
  return {
    left: calculateAngle3D(
      w[LandmarkIndex.LEFT_SHOULDER],
      w[LandmarkIndex.LEFT_ELBOW],
      w[LandmarkIndex.LEFT_WRIST],
    ),
    right: calculateAngle3D(
      w[LandmarkIndex.RIGHT_SHOULDER],
      w[LandmarkIndex.RIGHT_ELBOW],
      w[LandmarkIndex.RIGHT_WRIST],
    ),
  };
}

export const overheadPressRule: ExerciseRule = {
  id: 'overhead_press',
  nameZh: '推肩',
  recommendedViews: ['front'],
  bilateral: true,
  repConfig: {
    direction: 'increase_to_peak',
    firstPhase: 'concentric',
    startThreshold: 106,
    returnThreshold: 98,
    peakThreshold: 140,
    peakExitThreshold: 132,
    minRepDurationMs: 800,
  },
  reliabilityConfig: {
    criticalLandmarks: {
      bilateral: [
        LandmarkIndex.LEFT_EAR,
        LandmarkIndex.RIGHT_EAR,
        LandmarkIndex.LEFT_SHOULDER,
        LandmarkIndex.RIGHT_SHOULDER,
        LandmarkIndex.LEFT_ELBOW,
        LandmarkIndex.RIGHT_ELBOW,
        LandmarkIndex.LEFT_WRIST,
        LandmarkIndex.RIGHT_WRIST,
        LandmarkIndex.LEFT_HIP,
        LandmarkIndex.RIGHT_HIP,
      ],
    },
    allowedViews: ['front'],
  },

  extractPrimarySignal(frame) {
    const { left, right } = getBilateralElbowAngles(frame);
    if (left !== null && right !== null) return (left + right) * 0.5;
    return left ?? right;
  },

  evaluateRep({ rep, baseline, reliability, setAvgTotalMs }) {
    const frames = rep.frames;
    let minElbowAngle = Infinity;
    let maxElbowAngle = -Infinity;
    let maxShoulderElev = -Infinity;
    let maxElbowAsymmetry = 0;
    let maxWristYDiffRatio = 0;
    let maxAbsLateralTilt = 0;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const { left, right } = getBilateralElbowAngles(frame);
      if (left !== null && right !== null) {
        const avg = (left + right) * 0.5;
        if (avg < minElbowAngle) minElbowAngle = avg;
        if (avg > maxElbowAngle) maxElbowAngle = avg;
        const diff = Math.abs(left - right);
        if (diff > maxElbowAsymmetry) maxElbowAsymmetry = diff;
      }

      const lElev = angleFromDownVertical(
        w[LandmarkIndex.LEFT_SHOULDER],
        w[LandmarkIndex.LEFT_ELBOW],
      );
      const rElev = angleFromDownVertical(
        w[LandmarkIndex.RIGHT_SHOULDER],
        w[LandmarkIndex.RIGHT_ELBOW],
      );
      if (lElev !== null && rElev !== null) {
        const avgElev = (lElev + rElev) * 0.5;
        if (avgElev > maxShoulderElev) maxShoulderElev = avgElev;
      }

      const torsoLen = getTorsoLength(frame);
      if (torsoLen > 1e-4) {
        const ratio =
          Math.abs(w[LandmarkIndex.LEFT_WRIST].y - w[LandmarkIndex.RIGHT_WRIST].y) /
          torsoLen;
        if (ratio > maxWristYDiffRatio) maxWristYDiffRatio = ratio;
      }

      const lat = signedLateralTiltDeg(getHipMidpoint(frame), getShoulderMidpoint(frame));
      if (lat !== null && Math.abs(lat) > maxAbsLateralTilt) {
        maxAbsLateralTilt = Math.abs(lat);
      }
    }

    const romIssues: FormIssue[] = [];
    if (
      (Number.isFinite(maxElbowAngle) && maxElbowAngle < 156) ||
      (Number.isFinite(maxShoulderElev) && maxShoulderElev < 138)
    ) {
      romIssues.push({
        code: 'OHP_INCOMPLETE_LOCKOUT',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '推起頂端未完全鎖定，請穩定將雙臂向上推至接近伸直',
        detail: `maxElbow=${maxElbowAngle.toFixed(1)}°, maxElev=${maxShoulderElev.toFixed(1)}°`,
      });
    }
    if (Number.isFinite(minElbowAngle) && minElbowAngle > 98) {
      romIssues.push({
        code: 'OHP_SHALLOW_LOWER',
        dimension: 'rom',
        severity: 'medium',
        penalty: 25,
        messageZh: '下放幅度不足，請將手肘控制下放至接近肩線高度',
        detail: `minElbow=${minElbowAngle.toFixed(1)}°`,
      });
    }

    const symmetryIssues: FormIssue[] = [];
    if (maxElbowAsymmetry > 15 || maxWristYDiffRatio > 0.14) {
      symmetryIssues.push({
        code: 'OHP_ASYMMETRY',
        dimension: 'symmetry',
        severity: maxElbowAsymmetry > 24 ? 'high' : 'medium',
        penalty: maxElbowAsymmetry > 24 ? 45 : 30,
        messageZh: '左右推起高度不同步，請保持雙肩同時均勻向上發力',
        detail: `elbowDiff=${maxElbowAsymmetry.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const shrugDrop = computeMaxShrugDropRatio(frames, baseline, ['left', 'right']);
    if (shrugDrop > 0.25) {
      compensationIssues.push({
        code: 'OHP_SHRUG',
        dimension: 'compensation',
        severity: 'high',
        penalty: 40,
        messageZh: '推舉過程出現過度聳肩，請穩定肩胛避免斜方肌過度代償',
        detail: `shrugDrop=${(shrugDrop * 100).toFixed(0)}%`,
      });
    }

    if (maxAbsLateralTilt > 10) {
      compensationIssues.push({
        code: 'OHP_LATERAL_TILT',
        dimension: 'compensation',
        severity: 'high',
        penalty: 50,
        messageZh: '推舉時身體出現側傾，請收緊核心保持軀幹垂直中立',
        detail: `maxAbsLateralTilt=${maxAbsLateralTilt.toFixed(1)}°`,
      });
    }

    const tempoIssues = evaluateTempoIssues(rep.tempo, setAvgTotalMs);

    return assembleRepEvaluation({
      rep,
      reliability,
      romIssues,
      symmetry: {
        status: 'evaluated',
        issues: symmetryIssues,
      },
      compensationIssues,
      tempoIssues,
      metrics: {
        minElbowAngleDeg: Number.isFinite(minElbowAngle)
          ? Number(minElbowAngle.toFixed(1))
          : null,
        maxElbowAngleDeg: Number.isFinite(maxElbowAngle)
          ? Number(maxElbowAngle.toFixed(1))
          : null,
        maxElbowAsymmetryDeg: Number(maxElbowAsymmetry.toFixed(1)),
        shrugDropRatio: Number(shrugDrop.toFixed(3)),
        maxAbsLateralTiltDeg: Number(maxAbsLateralTilt.toFixed(1)),
      },
      positiveCue: '雙臂推舉對稱鎖定且軀幹垂直穩定，推肩控制品質極佳',
    });
  },
};
