import {
  calculateAngle3D,
  getHipMidpoint,
  getShoulderMidpoint,
  getTorsoLength,
  signedDepthTiltDeg,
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

function getShoulderAdductionAngles(frame: PoseFrame): {
  left: number | null;
  right: number | null;
} {
  const w = frame.worldLandmarks;
  return {
    left: calculateAngle3D(
      w[LandmarkIndex.LEFT_ELBOW],
      w[LandmarkIndex.LEFT_SHOULDER],
      w[LandmarkIndex.LEFT_HIP],
    ),
    right: calculateAngle3D(
      w[LandmarkIndex.RIGHT_ELBOW],
      w[LandmarkIndex.RIGHT_SHOULDER],
      w[LandmarkIndex.RIGHT_HIP],
    ),
  };
}

export const latPulldownRule: ExerciseRule = {
  id: 'lat_pulldown',
  nameZh: '寬握高位下拉',
  recommendedViews: ['front'],
  bilateral: true,
  repConfig: {
    direction: 'decrease_to_peak',
    firstPhase: 'concentric',
    startThreshold: 125,
    returnThreshold: 135,
    peakThreshold: 96,
    peakExitThreshold: 105,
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
    const { left, right } = getShoulderAdductionAngles(frame);
    if (left !== null && right !== null) return (left + right) * 0.5;
    return left ?? right;
  },

  evaluateRep({ rep, baseline, reliability, setAvgTotalMs }) {
    const frames = rep.frames;
    let minShoulderAngle = Infinity;
    let maxShoulderAngle = -Infinity;
    let maxAngleAsymmetry = 0;
    let maxElbowHeightAsymmetryRatio = 0;
    let minLateral = Infinity;
    let maxLateral = -Infinity;
    let minDepth = Infinity;
    let maxDepth = -Infinity;

    for (const frame of frames) {
      const { left, right } = getShoulderAdductionAngles(frame);
      if (left !== null && right !== null) {
        const avg = (left + right) * 0.5;
        if (avg < minShoulderAngle) minShoulderAngle = avg;
        if (avg > maxShoulderAngle) maxShoulderAngle = avg;
        const diff = Math.abs(left - right);
        if (diff > maxAngleAsymmetry) maxAngleAsymmetry = diff;
      }

      const torsoLen = getTorsoLength(frame);
      if (torsoLen > 1e-4) {
        const elbowYDiff = Math.abs(
          frame.worldLandmarks[LandmarkIndex.LEFT_ELBOW].y -
            frame.worldLandmarks[LandmarkIndex.RIGHT_ELBOW].y,
        );
        const ratio = elbowYDiff / torsoLen;
        if (ratio > maxElbowHeightAsymmetryRatio) {
          maxElbowHeightAsymmetryRatio = ratio;
        }
      }

      const hipMid = getHipMidpoint(frame);
      const shoulderMid = getShoulderMidpoint(frame);
      const lat = signedLateralTiltDeg(hipMid, shoulderMid);
      if (lat !== null) {
        if (lat < minLateral) minLateral = lat;
        if (lat > maxLateral) maxLateral = lat;
      }
      const dep = signedDepthTiltDeg(hipMid, shoulderMid);
      if (dep !== null) {
        if (dep < minDepth) minDepth = dep;
        if (dep > maxDepth) maxDepth = dep;
      }
    }

    const romIssues: FormIssue[] = [];
    if (Number.isFinite(minShoulderAngle) && minShoulderAngle > 72) {
      romIssues.push({
        code: 'LAT_PULLDOWN_SHALLOW_PULL',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '下拉幅度不足，請將手肘往下內收夾向身體兩側',
        detail: `minShoulderAngle=${minShoulderAngle.toFixed(1)}°`,
      });
    } else if (Number.isFinite(minShoulderAngle) && minShoulderAngle > 58) {
      romIssues.push({
        code: 'LAT_PULLDOWN_SLIGHT_SHALLOW',
        dimension: 'rom',
        severity: 'medium',
        penalty: 20,
        messageZh: '底部收縮略淺，可將手肘再下壓一點完整收縮背闊肌',
        detail: `minShoulderAngle=${minShoulderAngle.toFixed(1)}°`,
      });
    }

    if (Number.isFinite(maxShoulderAngle) && maxShoulderAngle < 128) {
      romIssues.push({
        code: 'LAT_PULLDOWN_INCOMPLETE_EXTENSION',
        dimension: 'rom',
        severity: 'medium',
        penalty: 25,
        messageZh: '上方回放幅度不足，請讓手臂向上伸展打開背闊肌',
        detail: `maxShoulderAngle=${maxShoulderAngle.toFixed(1)}°`,
      });
    }

    const symmetryIssues: FormIssue[] = [];
    if (maxAngleAsymmetry > 16 || maxElbowHeightAsymmetryRatio > 0.14) {
      symmetryIssues.push({
        code: 'LAT_PULLDOWN_ASYMMETRY',
        dimension: 'symmetry',
        severity: maxAngleAsymmetry > 25 ? 'high' : 'medium',
        penalty: maxAngleAsymmetry > 25 ? 45 : 30,
        messageZh: '左右下拉高度不同步，請保持雙側手肘對稱發力',
        detail: `angleDiff=${maxAngleAsymmetry.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const shrugDrop = computeMaxShrugDropRatio(frames, baseline, ['left', 'right']);
    if (shrugDrop > 0.22) {
      compensationIssues.push({
        code: 'LAT_PULLDOWN_SHRUG',
        dimension: 'compensation',
        severity: 'high',
        penalty: 45,
        messageZh: '下拉時出現聳肩代償，請先下沉肩胛再帶動手肘下拉',
        detail: `shrugDrop=${(shrugDrop * 100).toFixed(0)}%`,
      });
    }

    const lateralRange = Number.isFinite(minLateral) ? maxLateral - minLateral : 0;
    const depthRange = Number.isFinite(minDepth) ? maxDepth - minDepth : 0;
    if (lateralRange > 14 || depthRange > 18) {
      compensationIssues.push({
        code: 'LAT_PULLDOWN_TORSO_SWAY',
        dimension: 'compensation',
        severity: 'high',
        penalty: 40,
        messageZh: '軀幹晃動借力過大，請收緊核心固定上半身姿勢',
        detail: `lateralRange=${lateralRange.toFixed(1)}°, depthRange=${depthRange.toFixed(1)}°`,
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
        minShoulderAngleDeg: Number.isFinite(minShoulderAngle)
          ? Number(minShoulderAngle.toFixed(1))
          : null,
        maxShoulderAngleDeg: Number.isFinite(maxShoulderAngle)
          ? Number(maxShoulderAngle.toFixed(1))
          : null,
        maxAngleAsymmetryDeg: Number(maxAngleAsymmetry.toFixed(1)),
        shrugDropRatio: Number(shrugDrop.toFixed(3)),
        torsoLateralRangeDeg: Number(lateralRange.toFixed(1)),
        torsoDepthRangeDeg: Number(depthRange.toFixed(1)),
      },
      positiveCue: '下拉幅度完整且肩胛下沉穩定，維持目前背闊肌發力節奏',
    });
  },
};
