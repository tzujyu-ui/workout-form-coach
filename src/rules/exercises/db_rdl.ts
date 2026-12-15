import { calculateAngle3D, getSideLandmarks } from '../../core/geometry.ts';
import type { FormIssue } from '../../types/analysis.ts';
import { LandmarkIndex } from '../../types/pose.ts';
import {
  assembleRepEvaluation,
  evaluateTempoIssues,
  getRelativeNeckSagittalDeg,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

export const dbRdlRule: ExerciseRule = {
  id: 'db_rdl',
  nameZh: '啞鈴羅馬尼亞硬拉',
  recommendedViews: ['side_left', 'side_right'],
  bilateral: false,
  repConfig: {
    direction: 'decrease_to_peak',
    firstPhase: 'eccentric',
    startThreshold: 152,
    returnThreshold: 160,
    peakThreshold: 128,
    peakExitThreshold: 136,
    minRepDurationMs: 800,
  },
  reliabilityConfig: {
    criticalLandmarks: {
      left: [
        LandmarkIndex.LEFT_EAR,
        LandmarkIndex.LEFT_SHOULDER,
        LandmarkIndex.LEFT_HIP,
        LandmarkIndex.LEFT_KNEE,
        LandmarkIndex.LEFT_ANKLE,
      ],
      right: [
        LandmarkIndex.RIGHT_EAR,
        LandmarkIndex.RIGHT_SHOULDER,
        LandmarkIndex.RIGHT_HIP,
        LandmarkIndex.RIGHT_KNEE,
        LandmarkIndex.RIGHT_ANKLE,
      ],
    },
    allowedViews: ['side_left', 'side_right'],
  },

  extractPrimarySignal(frame, activeSide) {
    const s = getSideLandmarks(activeSide);
    const w = frame.worldLandmarks;
    return calculateAngle3D(w[s.shoulder], w[s.hip], w[s.knee]);
  },

  evaluateRep({ rep, baseline, reliability, setAvgTotalMs }) {
    const side = baseline.activeSide;
    const lm = getSideLandmarks(side);
    const frames = rep.frames;

    let minHipAngle = Infinity;
    let maxHipAngle = -Infinity;
    let minKneeAngle = Infinity;
    let maxKneeAngle = -Infinity;
    let minNeckRelDeg = Infinity;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const hipAng = calculateAngle3D(w[lm.shoulder], w[lm.hip], w[lm.knee]);
      if (hipAng !== null) {
        if (hipAng < minHipAngle) minHipAngle = hipAng;
        if (hipAng > maxHipAngle) maxHipAngle = hipAng;
      }

      const kneeAng = calculateAngle3D(w[lm.hip], w[lm.knee], w[lm.ankle]);
      if (kneeAng !== null) {
        if (kneeAng < minKneeAngle) minKneeAngle = kneeAng;
        if (kneeAng > maxKneeAngle) maxKneeAngle = kneeAng;
      }

      const neckRel = getRelativeNeckSagittalDeg(frame, side, baseline.facingDirX);
      if (neckRel !== null && neckRel < minNeckRelDeg) {
        minNeckRelDeg = neckRel;
      }
    }

    const romIssues: FormIssue[] = [];
    if (Number.isFinite(minHipAngle) && minHipAngle > 120) {
      romIssues.push({
        code: 'RDL_SHALLOW_HIP_HINGE',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '髖鉸鏈摺疊角度不足，請將臀部向後推至腿後側有明顯拉伸感',
        detail: `minHipAngle=${minHipAngle.toFixed(1)}°`,
      });
    }
    if (Number.isFinite(maxHipAngle) && maxHipAngle < 158) {
      romIssues.push({
        code: 'RDL_INCOMPLETE_LOCKOUT',
        dimension: 'rom',
        severity: 'medium',
        penalty: 25,
        messageZh: '站起頂端未完全伸髖，請夾緊臀部回到直立鎖定位置',
        detail: `maxHipAngle=${maxHipAngle.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const kneeRange = Number.isFinite(minKneeAngle) ? maxKneeAngle - minKneeAngle : 0;
    if ((Number.isFinite(minKneeAngle) && minKneeAngle < 138) || kneeRange > 22) {
      compensationIssues.push({
        code: 'RDL_EXCESSIVE_KNEE_BEND',
        dimension: 'compensation',
        severity: 'high',
        penalty: 50,
        messageZh: '下放時屈膝過多變成深蹲，請維持膝蓋微彎鎖定並專注向後推臀',
        detail: `minKnee=${minKneeAngle.toFixed(1)}°, kneeRange=${kneeRange.toFixed(1)}°`,
      });
    }

    if (Number.isFinite(minNeckRelDeg) && minNeckRelDeg < -20) {
      compensationIssues.push({
        code: 'RDL_HEAD_UP_EXTENSION',
        dimension: 'compensation',
        severity: 'high',
        penalty: 40,
        messageZh: '下放時抬頭導致頸椎後仰，請讓視線隨軀幹下移保持頸椎中立',
        detail: `minNeckRelDeg=${minNeckRelDeg.toFixed(1)}°`,
      });
    }

    const tempoIssues = evaluateTempoIssues(rep.tempo, setAvgTotalMs, {
      minEccentricMs: 700,
    });

    return assembleRepEvaluation({
      rep,
      reliability,
      romIssues,
      symmetry: {
        status: 'na',
        reasonZh: '側面視角對側肢體被遮擋，左右同步標記為 N/A',
        issues: [],
      },
      compensationIssues,
      tempoIssues,
      metrics: {
        minHipAngleDeg: Number.isFinite(minHipAngle)
          ? Number(minHipAngle.toFixed(1))
          : null,
        maxHipAngleDeg: Number.isFinite(maxHipAngle)
          ? Number(maxHipAngle.toFixed(1))
          : null,
        minKneeAngleDeg: Number.isFinite(minKneeAngle)
          ? Number(minKneeAngle.toFixed(1))
          : null,
        kneeRangeDeg: Number(kneeRange.toFixed(1)),
        minNeckRelDeg: Number.isFinite(minNeckRelDeg)
          ? Number(minNeckRelDeg.toFixed(1))
          : null,
      },
      positiveCue: '髖鉸鏈流暢且膝微彎鎖定穩定，頸椎維持自然中立',
    });
  },
};
