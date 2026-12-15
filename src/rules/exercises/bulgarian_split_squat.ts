import {
  calculateAngle3D,
  detectFacingDirectionX,
  getHipMidpoint,
  getShoulderMidpoint,
  getSideLandmarks,
  signedSagittalTiltDeg,
} from '../../core/geometry.ts';
import type { FormIssue } from '../../types/analysis.ts';
import { LandmarkIndex, type BodySide, type PoseFrame } from '../../types/pose.ts';
import {
  assembleRepEvaluation,
  evaluateTempoIssues,
  getRelativeNeckSagittalDeg,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

function detectFrontLegSide(frames: readonly PoseFrame[], defaultSide: BodySide): BodySide {
  if (frames.length === 0) return defaultSide;
  const f = frames[0];
  const facing = detectFacingDirectionX(f, defaultSide);
  const la = f.worldLandmarks[LandmarkIndex.LEFT_ANKLE];
  const ra = f.worldLandmarks[LandmarkIndex.RIGHT_ANKLE];
  if (la.visibility >= 0.6 && ra.visibility >= 0.6) {
    const leftForward = la.x * facing;
    const rightForward = ra.x * facing;
    if (Math.abs(leftForward - rightForward) > 0.1) {
      return leftForward > rightForward ? 'left' : 'right';
    }
  }
  return defaultSide;
}

export const bulgarianSplitSquatRule: ExerciseRule = {
  id: 'bulgarian_split_squat',
  nameZh: '保加利亞分腿蹲',
  recommendedViews: ['side_left', 'side_right'],
  bilateral: false,
  repConfig: {
    direction: 'decrease_to_peak',
    firstPhase: 'eccentric',
    startThreshold: 148,
    returnThreshold: 156,
    peakThreshold: 126,
    peakExitThreshold: 134,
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

  detectActiveSide: detectFrontLegSide,

  extractPrimarySignal(frame, activeSide) {
    const s = getSideLandmarks(activeSide);
    const w = frame.worldLandmarks;
    return calculateAngle3D(w[s.hip], w[s.knee], w[s.ankle]);
  },

  evaluateRep({ rep, baseline, reliability, setAvgTotalMs }) {
    const side = baseline.activeSide;
    const lm = getSideLandmarks(side);
    const frames = rep.frames;

    let minKneeAngle = Infinity;
    let minHipAngle = Infinity;
    let minTorsoSagittal = Infinity;
    let maxTorsoSagittal = -Infinity;
    let maxNeckRelDeg = -Infinity;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const kneeAng = calculateAngle3D(w[lm.hip], w[lm.knee], w[lm.ankle]);
      if (kneeAng !== null && kneeAng < minKneeAngle) minKneeAngle = kneeAng;

      const hipAng = calculateAngle3D(w[lm.shoulder], w[lm.hip], w[lm.knee]);
      if (hipAng !== null && hipAng < minHipAngle) minHipAngle = hipAng;

      const torsoSag = signedSagittalTiltDeg(
        getHipMidpoint(frame),
        getShoulderMidpoint(frame),
        baseline.facingDirX,
      );
      if (torsoSag !== null) {
        if (torsoSag < minTorsoSagittal) minTorsoSagittal = torsoSag;
        if (torsoSag > maxTorsoSagittal) maxTorsoSagittal = torsoSag;
      }

      const neckRel = getRelativeNeckSagittalDeg(frame, side, baseline.facingDirX);
      if (neckRel !== null && neckRel > maxNeckRelDeg) {
        maxNeckRelDeg = neckRel;
      }
    }

    const romIssues: FormIssue[] = [];
    if (Number.isFinite(minKneeAngle) && minKneeAngle > 108) {
      romIssues.push({
        code: 'BSS_SHALLOW_KNEE_DEPTH',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '下蹲深度不足，請穩定下沉至前腳大腿接近水平',
        detail: `minKneeAngle=${minKneeAngle.toFixed(1)}°`,
      });
    } else if (Number.isFinite(minHipAngle) && minHipAngle > 115) {
      romIssues.push({
        code: 'BSS_SHALLOW_HIP_DEPTH',
        dimension: 'rom',
        severity: 'medium',
        penalty: 25,
        messageZh: '髖關節下沉深度略淺，可再控制重心向下延伸',
        detail: `minHipAngle=${minHipAngle.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const torsoSwing = Number.isFinite(minTorsoSagittal)
      ? maxTorsoSagittal - minTorsoSagittal
      : 0;
    if ((Number.isFinite(maxTorsoSagittal) && maxTorsoSagittal > 36) || torsoSwing > 20) {
      compensationIssues.push({
        code: 'BSS_TORSO_COLLAPSE',
        dimension: 'compensation',
        severity: 'high',
        penalty: 45,
        messageZh: '軀幹過度前傾不穩，請挺胸收緊核心維持穩定傾角',
        detail: `maxTorsoSag=${maxTorsoSagittal.toFixed(1)}°, swing=${torsoSwing.toFixed(1)}°`,
      });
    }

    if (Number.isFinite(maxNeckRelDeg) && maxNeckRelDeg > 22) {
      compensationIssues.push({
        code: 'BSS_HEAD_DROP',
        dimension: 'compensation',
        severity: 'medium',
        penalty: 35,
        messageZh: '頭部低垂過度前屈，請保持頸椎延伸並平視前下方',
        detail: `maxNeckRelDeg=${maxNeckRelDeg.toFixed(1)}°`,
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
        reasonZh: '單側分腿動作，左右同步標記為 N/A',
        issues: [],
      },
      compensationIssues,
      tempoIssues,
      metrics: {
        minKneeAngleDeg: Number.isFinite(minKneeAngle)
          ? Number(minKneeAngle.toFixed(1))
          : null,
        minHipAngleDeg: Number.isFinite(minHipAngle)
          ? Number(minHipAngle.toFixed(1))
          : null,
        maxTorsoForwardDeg: Number.isFinite(maxTorsoSagittal)
          ? Number(maxTorsoSagittal.toFixed(1))
          : null,
        torsoSwingDeg: Number(torsoSwing.toFixed(1)),
        maxNeckRelDeg: Number.isFinite(maxNeckRelDeg)
          ? Number(maxNeckRelDeg.toFixed(1))
          : null,
      },
      positiveCue: '前腳下蹲深度到位且軀幹穩定，單腳發力控制出色',
    });
  },
};
