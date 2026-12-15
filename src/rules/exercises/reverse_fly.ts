import { calculateAngle3D, getTorsoLength } from '../../core/geometry.ts';
import type { FormIssue } from '../../types/analysis.ts';
import { LandmarkIndex, type PoseFrame } from '../../types/pose.ts';
import {
  assembleRepEvaluation,
  computeMaxShrugDropRatio,
  evaluateTempoIssues,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

function getHorizontalAbductionAngles(frame: PoseFrame): {
  left: number | null;
  right: number | null;
} {
  const w = frame.worldLandmarks;
  return {
    left: calculateAngle3D(
      w[LandmarkIndex.RIGHT_SHOULDER],
      w[LandmarkIndex.LEFT_SHOULDER],
      w[LandmarkIndex.LEFT_ELBOW],
    ),
    right: calculateAngle3D(
      w[LandmarkIndex.LEFT_SHOULDER],
      w[LandmarkIndex.RIGHT_SHOULDER],
      w[LandmarkIndex.RIGHT_ELBOW],
    ),
  };
}

export const reverseFlyRule: ExerciseRule = {
  id: 'reverse_fly',
  nameZh: '反向飛鳥',
  recommendedViews: ['back', 'oblique_back'],
  bilateral: true,
  repConfig: {
    direction: 'increase_to_peak',
    firstPhase: 'concentric',
    startThreshold: 112,
    returnThreshold: 105,
    peakThreshold: 138,
    peakExitThreshold: 130,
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
    allowedViews: ['back', 'oblique_back'],
  },

  extractPrimarySignal(frame) {
    const { left, right } = getHorizontalAbductionAngles(frame);
    if (left !== null && right !== null) return (left + right) * 0.5;
    return left ?? right;
  },

  evaluateRep({ rep, baseline, reliability, setAvgTotalMs }) {
    const frames = rep.frames;
    let maxAbduction = -Infinity;
    let maxAngleAsymmetry = 0;
    let maxElbowYDiffRatio = 0;
    let minElbowFlexion = Infinity;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const { left, right } = getHorizontalAbductionAngles(frame);
      if (left !== null && right !== null) {
        const avg = (left + right) * 0.5;
        if (avg > maxAbduction) maxAbduction = avg;
        const diff = Math.abs(left - right);
        if (diff > maxAngleAsymmetry) maxAngleAsymmetry = diff;
      }

      const torsoLen = getTorsoLength(frame);
      if (torsoLen > 1e-4) {
        const ratio =
          Math.abs(w[LandmarkIndex.LEFT_ELBOW].y - w[LandmarkIndex.RIGHT_ELBOW].y) /
          torsoLen;
        if (ratio > maxElbowYDiffRatio) maxElbowYDiffRatio = ratio;
      }

      const lElbow = calculateAngle3D(
        w[LandmarkIndex.LEFT_SHOULDER],
        w[LandmarkIndex.LEFT_ELBOW],
        w[LandmarkIndex.LEFT_WRIST],
      );
      const rElbow = calculateAngle3D(
        w[LandmarkIndex.RIGHT_SHOULDER],
        w[LandmarkIndex.RIGHT_ELBOW],
        w[LandmarkIndex.RIGHT_WRIST],
      );
      if (lElbow !== null && lElbow < minElbowFlexion) minElbowFlexion = lElbow;
      if (rElbow !== null && rElbow < minElbowFlexion) minElbowFlexion = rElbow;
    }

    const romIssues: FormIssue[] = [];
    if (Number.isFinite(maxAbduction) && maxAbduction < 148) {
      romIssues.push({
        code: 'REVERSE_FLY_SHALLOW_ABDUCTION',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '肩部水平外展幅度不足，請將雙臂向兩側展開至接近身體側面平面',
        detail: `maxAbduction=${maxAbduction.toFixed(1)}°`,
      });
    } else if (Number.isFinite(maxAbduction) && maxAbduction < 156) {
      romIssues.push({
        code: 'REVERSE_FLY_SLIGHT_SHALLOW',
        dimension: 'rom',
        severity: 'medium',
        penalty: 20,
        messageZh: '頂峰展開可再略為延伸，感受後三角肌完整收縮',
        detail: `maxAbduction=${maxAbduction.toFixed(1)}°`,
      });
    }

    const symmetryIssues: FormIssue[] = [];
    if (maxAngleAsymmetry > 15 || maxElbowYDiffRatio > 0.14) {
      symmetryIssues.push({
        code: 'REVERSE_FLY_ASYMMETRY',
        dimension: 'symmetry',
        severity: maxAngleAsymmetry > 24 ? 'high' : 'medium',
        penalty: maxAngleAsymmetry > 24 ? 45 : 30,
        messageZh: '左右手臂展開不同步，請控制雙側後三角肌對稱發力',
        detail: `angleDiff=${maxAngleAsymmetry.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const shrugDrop = computeMaxShrugDropRatio(frames, baseline, ['left', 'right']);
    if (shrugDrop > 0.22) {
      compensationIssues.push({
        code: 'REVERSE_FLY_SHRUG',
        dimension: 'compensation',
        severity: 'high',
        penalty: 45,
        messageZh: '展開時出現聳肩代償，請下壓肩胛避免上斜方肌主導發力',
        detail: `shrugDrop=${(shrugDrop * 100).toFixed(0)}%`,
      });
    }

    if (Number.isFinite(minElbowFlexion) && minElbowFlexion < 125) {
      compensationIssues.push({
        code: 'REVERSE_FLY_EXCESSIVE_ELBOW_BEND',
        dimension: 'compensation',
        severity: 'high',
        penalty: 45,
        messageZh: '手肘過度彎曲變成划船動作，請鎖定手肘微彎角度向外劃弧',
        detail: `minElbowFlexion=${minElbowFlexion.toFixed(1)}°`,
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
        maxHorizontalAbductionDeg: Number.isFinite(maxAbduction)
          ? Number(maxAbduction.toFixed(1))
          : null,
        maxAngleAsymmetryDeg: Number(maxAngleAsymmetry.toFixed(1)),
        shrugDropRatio: Number(shrugDrop.toFixed(3)),
        minElbowAngleDeg: Number.isFinite(minElbowFlexion)
          ? Number(minElbowFlexion.toFixed(1))
          : null,
      },
      positiveCue: '雙臂水平外展對稱且手肘微彎穩定，後三角肌張力控制良好',
    });
  },
};
