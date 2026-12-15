import {
  calculateAngle3D,
  getHipMidpoint,
  getShoulderMidpoint,
  getSideLandmarks,
  signedSagittalTiltDeg,
} from '../../core/geometry.ts';
import type { FormIssue } from '../../types/analysis.ts';
import { LandmarkIndex } from '../../types/pose.ts';
import {
  assembleRepEvaluation,
  evaluateTempoIssues,
  getRelativeNeckSagittalDeg,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

export const inclineDbRow30Rule: ExerciseRule = {
  id: 'incline_db_row_30',
  nameZh: '30° 俯身斜板啞鈴划船',
  recommendedViews: ['side_left', 'side_right'],
  bilateral: false,
  repConfig: {
    direction: 'decrease_to_peak',
    firstPhase: 'concentric',
    startThreshold: 142,
    returnThreshold: 150,
    peakThreshold: 112,
    peakExitThreshold: 122,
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
    let minShoulderExtAngle = Infinity;
    let minTorsoSagittal = Infinity;
    let minNeckRelDeg = Infinity;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const elbowAng = calculateAngle3D(w[lm.shoulder], w[lm.elbow], w[lm.wrist]);
      if (elbowAng !== null) {
        if (elbowAng < minElbowAngle) minElbowAngle = elbowAng;
        if (elbowAng > maxElbowAngle) maxElbowAngle = elbowAng;
      }

      // Angle hip - shoulder - elbow: ~60 deg hanging down on 30° bench, drops toward <= 25 deg when rowed back
      const shoulderExt = calculateAngle3D(w[lm.hip], w[lm.shoulder], w[lm.elbow]);
      if (shoulderExt !== null && shoulderExt < minShoulderExtAngle) {
        minShoulderExtAngle = shoulderExt;
      }

      const torsoSag = signedSagittalTiltDeg(
        getHipMidpoint(frame),
        getShoulderMidpoint(frame),
        baseline.facingDirX,
      );
      if (torsoSag !== null && torsoSag < minTorsoSagittal) {
        minTorsoSagittal = torsoSag;
      }

      const neckRel = getRelativeNeckSagittalDeg(frame, side, baseline.facingDirX);
      if (neckRel !== null && neckRel < minNeckRelDeg) {
        minNeckRelDeg = neckRel;
      }
    }

    const romIssues: FormIssue[] = [];
    if (
      (Number.isFinite(minElbowAngle) && minElbowAngle > 105) ||
      (Number.isFinite(minShoulderExtAngle) && minShoulderExtAngle > 36)
    ) {
      romIssues.push({
        code: 'INCLINE_ROW_SHALLOW_PULL',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '肩伸展與手肘後拉幅度不足，請將手肘往髖部方向拉至背部平面',
        detail: `minElbow=${minElbowAngle.toFixed(1)}°, minShoulderExt=${minShoulderExtAngle.toFixed(1)}°`,
      });
    } else if (Number.isFinite(maxElbowAngle) && maxElbowAngle < 145) {
      romIssues.push({
        code: 'INCLINE_ROW_INCOMPLETE_LOWER',
        dimension: 'rom',
        severity: 'medium',
        penalty: 25,
        messageZh: '下放未充分伸展背部，底部請讓手臂自然垂放',
        detail: `maxElbow=${maxElbowAngle.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    // Prone on 30° incline bench: initialTorsoSagittal ≈ +60°. Lifting chest off bench reduces forward tilt (torso rises upright).
    const chestLiftDeg =
      baseline.initialTorsoSagittalDeg !== null && Number.isFinite(minTorsoSagittal)
        ? baseline.initialTorsoSagittalDeg - minTorsoSagittal
        : 0;
    if (chestLiftDeg > 10) {
      compensationIssues.push({
        code: 'INCLINE_ROW_CHEST_LIFT',
        dimension: 'compensation',
        severity: 'high',
        penalty: 50,
        messageZh: '胸部離開斜板借力，請全程將胸口穩穩貼緊靠墊',
        detail: `chestLiftDeg=${chestLiftDeg.toFixed(1)}°`,
      });
    }

    if (Number.isFinite(minNeckRelDeg) && minNeckRelDeg < -20) {
      compensationIssues.push({
        code: 'INCLINE_ROW_HEAD_EXTENSION',
        dimension: 'compensation',
        severity: 'high',
        penalty: 40,
        messageZh: '頭部過度後仰，請微收下巴保持頸椎與背部呈一直線',
        detail: `minNeckRelDeg=${minNeckRelDeg.toFixed(1)}°`,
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
        minShoulderExtAngleDeg: Number.isFinite(minShoulderExtAngle)
          ? Number(minShoulderExtAngle.toFixed(1))
          : null,
        chestLiftDeg: Number(chestLiftDeg.toFixed(1)),
        minNeckRelDeg: Number.isFinite(minNeckRelDeg)
          ? Number(minNeckRelDeg.toFixed(1))
          : null,
      },
      positiveCue: '胸口穩貼斜板且手肘後拉到位，背部收縮品質優良',
    });
  },
};
