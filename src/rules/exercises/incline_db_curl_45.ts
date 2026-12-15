import { calculateAngle3D, getSideLandmarks } from '../../core/geometry.ts';
import type { FormIssue } from '../../types/analysis.ts';
import { LandmarkIndex } from '../../types/pose.ts';
import {
  assembleRepEvaluation,
  evaluateTempoIssues,
  getRelativeNeckSagittalDeg,
  getUpperArmSagittalFromDownDeg,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

export const inclineDbCurl45Rule: ExerciseRule = {
  id: 'incline_db_curl_45',
  nameZh: '45° 上斜啞鈴彎舉',
  recommendedViews: ['side_left', 'side_right'],
  bilateral: false,
  repConfig: {
    direction: 'decrease_to_peak',
    firstPhase: 'concentric',
    startThreshold: 140,
    returnThreshold: 148,
    peakThreshold: 85,
    peakExitThreshold: 95,
    minRepDurationMs: 800,
  },
  reliabilityConfig: {
    criticalLandmarks: {
      left: [
        LandmarkIndex.LEFT_EAR,
        LandmarkIndex.LEFT_SHOULDER,
        LandmarkIndex.LEFT_ELBOW,
        LandmarkIndex.LEFT_WRIST,
        LandmarkIndex.LEFT_HIP,
      ],
      right: [
        LandmarkIndex.RIGHT_EAR,
        LandmarkIndex.RIGHT_SHOULDER,
        LandmarkIndex.RIGHT_ELBOW,
        LandmarkIndex.RIGHT_WRIST,
        LandmarkIndex.RIGHT_HIP,
      ],
    },
    allowedViews: ['side_left', 'side_right'],
  },

  extractPrimarySignal(frame, activeSide) {
    const s = getSideLandmarks(activeSide);
    const w = frame.worldLandmarks;
    return calculateAngle3D(w[s.shoulder], w[s.elbow], w[s.wrist]);
  },

  evaluateRep({ rep, baseline, reliability, setAvgTotalMs }) {
    const side = baseline.activeSide;
    const lm = getSideLandmarks(side);
    const frames = rep.frames;

    let minElbowAngle = Infinity;
    let maxElbowAngle = -Infinity;
    let maxUpperArmForward = -Infinity;
    let maxNeckRelDeg = -Infinity;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const elbowAng = calculateAngle3D(w[lm.shoulder], w[lm.elbow], w[lm.wrist]);
      if (elbowAng !== null) {
        if (elbowAng < minElbowAngle) minElbowAngle = elbowAng;
        if (elbowAng > maxElbowAngle) maxElbowAngle = elbowAng;
      }

      const ua = getUpperArmSagittalFromDownDeg(frame, side, baseline.facingDirX);
      if (ua !== null && ua > maxUpperArmForward) {
        maxUpperArmForward = ua;
      }

      const neckRel = getRelativeNeckSagittalDeg(frame, side, baseline.facingDirX);
      if (neckRel !== null && neckRel > maxNeckRelDeg) {
        maxNeckRelDeg = neckRel;
      }
    }

    const romIssues: FormIssue[] = [];
    if (Number.isFinite(minElbowAngle) && minElbowAngle > 68) {
      romIssues.push({
        code: 'INCLINE_CURL_SHALLOW_TOP',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '彎舉頂峰屈肘不足，請再向上彎舉至二頭肌充分收縮',
        detail: `minElbowAngle=${minElbowAngle.toFixed(1)}°`,
      });
    }
    if (Number.isFinite(maxElbowAngle) && maxElbowAngle < 146) {
      romIssues.push({
        code: 'INCLINE_CURL_SHALLOW_BOTTOM',
        dimension: 'rom',
        severity: 'medium',
        penalty: 25,
        messageZh: '下放伸展幅度不足，底部請讓手臂接近自然垂放拉伸二頭肌',
        detail: `maxElbowAngle=${maxElbowAngle.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const baseUpperArm = baseline.initialUpperArmSagittalDeg ?? 0;
    const upperArmForwardSwing = Number.isFinite(maxUpperArmForward)
      ? maxUpperArmForward - baseUpperArm
      : 0;

    if (upperArmForwardSwing > 18) {
      compensationIssues.push({
        code: 'INCLINE_CURL_UPPER_ARM_SWING',
        dimension: 'compensation',
        severity: 'high',
        penalty: 50,
        messageZh: '上臂向前甩動借力，請將手肘固定垂於身體兩側勿前移',
        detail: `upperArmForwardSwing=${upperArmForwardSwing.toFixed(1)}°`,
      });
    }

    if (Number.isFinite(maxNeckRelDeg) && maxNeckRelDeg > 22) {
      compensationIssues.push({
        code: 'INCLINE_CURL_HEAD_FORWARD',
        dimension: 'compensation',
        severity: 'high',
        penalty: 40,
        messageZh: '頭部過度前探離椅，請讓後腦勺輕靠斜板放鬆頸部',
        detail: `maxNeckRelDeg=${maxNeckRelDeg.toFixed(1)}°`,
      });
    }

    const tempoIssues = evaluateTempoIssues(rep.tempo, setAvgTotalMs);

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
        minElbowAngleDeg: Number.isFinite(minElbowAngle)
          ? Number(minElbowAngle.toFixed(1))
          : null,
        maxElbowAngleDeg: Number.isFinite(maxElbowAngle)
          ? Number(maxElbowAngle.toFixed(1))
          : null,
        upperArmForwardSwingDeg: Number(upperArmForwardSwing.toFixed(1)),
        maxNeckRelDeg: Number.isFinite(maxNeckRelDeg)
          ? Number(maxNeckRelDeg.toFixed(1))
          : null,
      },
      positiveCue: '上臂固定穩定且全程屈伸完整，二頭肌孤立刺激到位',
    });
  },
};
