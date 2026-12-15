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
  getUpperArmSagittalFromDownDeg,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

export const standingHammerCurlRule: ExerciseRule = {
  id: 'standing_hammer_curl',
  nameZh: '站姿錘式彎舉',
  recommendedViews: ['side_left', 'side_right', 'oblique_front'],
  bilateral: true,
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
    allowedViews: ['side_left', 'side_right', 'oblique_front'],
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
    let maxElbowAsymmetry = 0;
    let minTorsoSagittal = Infinity;
    let minUpperArm = Infinity;
    let maxUpperArm = -Infinity;

    const canCheckSymmetry =
      baseline.detectedView === 'oblique_front' && baseline.bilateralVisible;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const elbowAng = calculateAngle3D(w[lm.shoulder], w[lm.elbow], w[lm.wrist]);
      if (elbowAng !== null) {
        if (elbowAng < minElbowAngle) minElbowAngle = elbowAng;
        if (elbowAng > maxElbowAngle) maxElbowAngle = elbowAng;
      }

      if (canCheckSymmetry) {
        const lAng = calculateAngle3D(
          w[LandmarkIndex.LEFT_SHOULDER],
          w[LandmarkIndex.LEFT_ELBOW],
          w[LandmarkIndex.LEFT_WRIST],
        );
        const rAng = calculateAngle3D(
          w[LandmarkIndex.RIGHT_SHOULDER],
          w[LandmarkIndex.RIGHT_ELBOW],
          w[LandmarkIndex.RIGHT_WRIST],
        );
        if (lAng !== null && rAng !== null) {
          const diff = Math.abs(lAng - rAng);
          if (diff > maxElbowAsymmetry) maxElbowAsymmetry = diff;
        }
      }

      const torsoSag = signedSagittalTiltDeg(
        getHipMidpoint(frame),
        getShoulderMidpoint(frame),
        baseline.facingDirX,
      );
      if (torsoSag !== null && torsoSag < minTorsoSagittal) {
        minTorsoSagittal = torsoSag;
      }

      const ua = getUpperArmSagittalFromDownDeg(frame, side, baseline.facingDirX);
      if (ua !== null) {
        if (ua < minUpperArm) minUpperArm = ua;
        if (ua > maxUpperArm) maxUpperArm = ua;
      }
    }

    const romIssues: FormIssue[] = [];
    if (Number.isFinite(minElbowAngle) && minElbowAngle > 68) {
      romIssues.push({
        code: 'HAMMER_CURL_SHALLOW_TOP',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '錘式彎舉頂峰幅度不足，請完整屈肘收縮手臂前側',
        detail: `minElbowAngle=${minElbowAngle.toFixed(1)}°`,
      });
    }
    if (Number.isFinite(maxElbowAngle) && maxElbowAngle < 146) {
      romIssues.push({
        code: 'HAMMER_CURL_SHALLOW_BOTTOM',
        dimension: 'rom',
        severity: 'medium',
        penalty: 25,
        messageZh: '下放不夠充分，底部請將手肘放至接近自然伸直',
        detail: `maxElbowAngle=${maxElbowAngle.toFixed(1)}°`,
      });
    }

    const symmetryIssues: FormIssue[] = [];
    if (canCheckSymmetry && maxElbowAsymmetry > 16) {
      symmetryIssues.push({
        code: 'HAMMER_CURL_ASYMMETRY',
        dimension: 'symmetry',
        severity: 'medium',
        penalty: 35,
        messageZh: '雙臂彎舉不同步，請維持左右對稱發力與節奏',
        detail: `angleDiff=${maxElbowAsymmetry.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const baseTorso = baseline.initialTorsoSagittalDeg ?? 0;
    const backwardLeanDelta = Number.isFinite(minTorsoSagittal)
      ? baseTorso - minTorsoSagittal
      : 0;
    if (backwardLeanDelta > 12 || (Number.isFinite(minTorsoSagittal) && minTorsoSagittal < -12)) {
      compensationIssues.push({
        code: 'HAMMER_CURL_TORSO_LEAN_BACK',
        dimension: 'compensation',
        severity: 'high',
        penalty: 50,
        messageZh: '軀幹後仰借力過大，請收緊核心與臀部保持身體直立',
        detail: `minTorsoSagittal=${minTorsoSagittal.toFixed(1)}°`,
      });
    }

    const upperArmRange = Number.isFinite(minUpperArm) ? maxUpperArm - minUpperArm : 0;
    if (upperArmRange > 20) {
      compensationIssues.push({
        code: 'HAMMER_CURL_UPPER_ARM_SWING',
        dimension: 'compensation',
        severity: 'high',
        penalty: 40,
        messageZh: '上臂前後晃動過大，請將手肘穩穩夾在身體兩側',
        detail: `upperArmRange=${upperArmRange.toFixed(1)}°`,
      });
    }

    const tempoIssues = evaluateTempoIssues(rep.tempo, setAvgTotalMs);

    return assembleRepEvaluation({
      rep,
      reliability,
      romIssues,
      symmetry: canCheckSymmetry
        ? { status: 'evaluated', issues: symmetryIssues }
        : {
            status: 'na',
            reasonZh: '側面視角對側手臂被遮擋，左右同步標記為 N/A',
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
        backwardLeanDeltaDeg: Number(backwardLeanDelta.toFixed(1)),
        upperArmRangeDeg: Number(upperArmRange.toFixed(1)),
      },
      positiveCue: '站姿直立且手肘固定良好，錘式彎舉全程控制精準',
    });
  },
};
