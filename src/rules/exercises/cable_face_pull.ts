import {
  calculateAngle3D,
  getHipMidpoint,
  getShoulderMidpoint,
  getSideLandmarks,
  getTorsoLength,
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

export const cableFacePullRule: ExerciseRule = {
  id: 'cable_face_pull',
  nameZh: '繩索面拉',
  recommendedViews: ['side_left', 'side_right', 'oblique_front', 'oblique_back'],
  bilateral: false,
  repConfig: {
    direction: 'decrease_to_peak',
    firstPhase: 'concentric',
    startThreshold: 140,
    returnThreshold: 148,
    peakThreshold: 112,
    peakExitThreshold: 120,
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
    allowedViews: ['side_left', 'side_right', 'oblique_front', 'oblique_back'],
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
    let peakFrame = frames[0];
    let minTorsoSagittal = Infinity;
    let maxNeckRelDeg = -Infinity;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const elbowAng = calculateAngle3D(w[lm.shoulder], w[lm.elbow], w[lm.wrist]);
      if (elbowAng !== null && elbowAng < minElbowAngle) {
        minElbowAngle = elbowAng;
        peakFrame = frame;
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
      if (neckRel !== null && neckRel > maxNeckRelDeg) {
        maxNeckRelDeg = neckRel;
      }
    }

    const peakTorsoLen = getTorsoLength(peakFrame);
    const pw = peakFrame.worldLandmarks;
    // MediaPipe +y is down: negative or near-zero means wrist/elbow is at or above shoulder height
    const peakWristBelowShoulderRatio =
      peakTorsoLen > 1e-4
        ? (pw[lm.wrist].y - pw[lm.shoulder].y) / peakTorsoLen
        : 0;
    const peakElbowBelowShoulderRatio =
      peakTorsoLen > 1e-4
        ? (pw[lm.elbow].y - pw[lm.shoulder].y) / peakTorsoLen
        : 0;

    const romIssues: FormIssue[] = [];
    if (
      peakWristBelowShoulderRatio > 0.14 ||
      peakElbowBelowShoulderRatio > 0.2 ||
      (Number.isFinite(minElbowAngle) && minElbowAngle > 105)
    ) {
      romIssues.push({
        code: 'FACE_PULL_LOW_PULL_OR_ELBOW',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '拉至臉部高度與肘高不足，請抬高手肘並將繩索拉向額頭與雙耳兩側',
        detail: `wristBelow=${peakWristBelowShoulderRatio.toFixed(2)}, elbowBelow=${peakElbowBelowShoulderRatio.toFixed(2)}`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const baseTorso = baseline.initialTorsoSagittalDeg ?? 0;
    const backwardLeanDelta = Number.isFinite(minTorsoSagittal)
      ? baseTorso - minTorsoSagittal
      : 0;
    if (backwardLeanDelta > 12 || (Number.isFinite(minTorsoSagittal) && minTorsoSagittal < -14)) {
      compensationIssues.push({
        code: 'FACE_PULL_LEAN_BACK',
        dimension: 'compensation',
        severity: 'high',
        penalty: 50,
        messageZh: '身體後仰借力拉動繩索，請穩定核心保持軀幹直立勿往後倒',
        detail: `minTorsoSagittal=${minTorsoSagittal.toFixed(1)}°`,
      });
    }

    if (Number.isFinite(maxNeckRelDeg) && maxNeckRelDeg > 20) {
      compensationIssues.push({
        code: 'FACE_PULL_HEAD_FORWARD',
        dimension: 'compensation',
        severity: 'high',
        penalty: 40,
        messageZh: '拉至頂峰時頭部過度前伸，請維持頸椎中立勿用臉迎向繩索',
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
        reasonZh: '側面/斜側視角對側肢體易遮擋，左右同步標記為 N/A',
        issues: [],
      },
      compensationIssues,
      tempoIssues,
      metrics: {
        minElbowAngleDeg: Number.isFinite(minElbowAngle)
          ? Number(minElbowAngle.toFixed(1))
          : null,
        peakWristBelowShoulderRatio: Number(peakWristBelowShoulderRatio.toFixed(3)),
        peakElbowBelowShoulderRatio: Number(peakElbowBelowShoulderRatio.toFixed(3)),
        backwardLeanDeltaDeg: Number(backwardLeanDelta.toFixed(1)),
        maxNeckRelDeg: Number.isFinite(maxNeckRelDeg)
          ? Number(maxNeckRelDeg.toFixed(1))
          : null,
      },
      positiveCue: '手肘高度與面拉外旋到位，且核心與頸部保持穩定',
    });
  },
};
