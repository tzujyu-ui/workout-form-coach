import {
  angleFromDownVertical,
  getHipMidpoint,
  getShoulderMidpoint,
  getSideLandmarks,
  vecDot,
  vecSub,
} from '../../core/geometry.ts';
import type { FormIssue } from '../../types/analysis.ts';
import { LandmarkIndex, type BodySide, type PoseFrame } from '../../types/pose.ts';
import {
  assembleRepEvaluation,
  computeMaxShrugDropRatio,
  detectActiveArmByAbductionRange,
  evaluateTempoIssues,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

function computeContralateralTorsoTiltDeg(frame: PoseFrame, activeSide: BodySide): number | null {
  const w = frame.worldLandmarks;
  const activeShoulder =
    w[activeSide === 'left' ? LandmarkIndex.LEFT_SHOULDER : LandmarkIndex.RIGHT_SHOULDER];
  const otherShoulder =
    w[activeSide === 'left' ? LandmarkIndex.RIGHT_SHOULDER : LandmarkIndex.LEFT_SHOULDER];

  // Horizontal direction pointing from working shoulder toward contralateral (non-working) side
  const dx = otherShoulder.x - activeShoulder.x;
  const dz = otherShoulder.z - activeShoulder.z;
  const horizNorm = Math.hypot(dx, dz);
  if (horizNorm < 1e-6) return null;

  const contraUnit = { x: dx / horizNorm, y: 0, z: dz / horizNorm };
  const hipMid = getHipMidpoint(frame);
  const shoulderMid = getShoulderMidpoint(frame);
  const torsoVec = vecSub(shoulderMid, hipMid);

  const contraComp = vecDot(torsoVec, contraUnit);
  const upComp = hipMid.y - shoulderMid.y;
  if (Math.hypot(contraComp, upComp) < 1e-6) return null;

  return Math.atan2(contraComp, upComp) * (180 / Math.PI);
}

export const singleArmCableLateralRaiseRule: ExerciseRule = {
  id: 'single_arm_cable_lateral_raise',
  nameZh: '龍門架單臂側平舉',
  recommendedViews: ['front', 'back'],
  bilateral: false,
  repConfig: {
    direction: 'increase_to_peak',
    firstPhase: 'concentric',
    startThreshold: 32,
    returnThreshold: 24,
    peakThreshold: 62,
    peakExitThreshold: 54,
    minRepDurationMs: 800,
  },
  reliabilityConfig: {
    criticalLandmarks: {
      bilateral: [
        LandmarkIndex.LEFT_SHOULDER,
        LandmarkIndex.RIGHT_SHOULDER,
        LandmarkIndex.LEFT_HIP,
        LandmarkIndex.RIGHT_HIP,
      ],
      left: [LandmarkIndex.LEFT_EAR, LandmarkIndex.LEFT_ELBOW, LandmarkIndex.LEFT_WRIST],
      right: [LandmarkIndex.RIGHT_EAR, LandmarkIndex.RIGHT_ELBOW, LandmarkIndex.RIGHT_WRIST],
    },
    allowedViews: ['front', 'back'],
  },

  detectActiveSide: detectActiveArmByAbductionRange,

  extractPrimarySignal(frame, activeSide) {
    const s = getSideLandmarks(activeSide);
    const w = frame.worldLandmarks;
    return angleFromDownVertical(w[s.shoulder], w[s.elbow]);
  },

  evaluateRep({ rep, baseline, reliability, setAvgTotalMs }) {
    const side = baseline.activeSide;
    const lm = getSideLandmarks(side);
    const frames = rep.frames;

    let maxAbduction = -Infinity;
    let maxContralateralTilt = -Infinity;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const abd = angleFromDownVertical(w[lm.shoulder], w[lm.elbow]);
      if (abd !== null && abd > maxAbduction) {
        maxAbduction = abd;
      }

      const contraTilt = computeContralateralTorsoTiltDeg(frame, side);
      if (contraTilt !== null && contraTilt > maxContralateralTilt) {
        maxContralateralTilt = contraTilt;
      }
    }

    const romIssues: FormIssue[] = [];
    if (Number.isFinite(maxAbduction) && maxAbduction < 74) {
      romIssues.push({
        code: 'LATERAL_RAISE_SHALLOW_HEIGHT',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '外展高度未達肩平，請穩定將手臂側舉至與肩膀同高',
        detail: `maxAbduction=${maxAbduction.toFixed(1)}°`,
      });
    } else if (Number.isFinite(maxAbduction) && maxAbduction > 115) {
      romIssues.push({
        code: 'LATERAL_RAISE_TOO_HIGH',
        dimension: 'rom',
        severity: 'low',
        penalty: 15,
        messageZh: '手臂舉過高易讓斜方肌過度介入，外展至肩平高度即可',
        detail: `maxAbduction=${maxAbduction.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const shrugDrop = computeMaxShrugDropRatio(frames, baseline, [side]);
    if (shrugDrop > 0.22) {
      compensationIssues.push({
        code: 'LATERAL_RAISE_SHRUG',
        dimension: 'compensation',
        severity: 'high',
        penalty: 45,
        messageZh: '側舉時出現聳肩代償，請壓低肩膀並專注以中三角肌向外延伸',
        detail: `shrugDrop=${(shrugDrop * 100).toFixed(0)}%`,
      });
    }

    if (Number.isFinite(maxContralateralTilt) && maxContralateralTilt > 10) {
      compensationIssues.push({
        code: 'LATERAL_RAISE_CONTRALATERAL_LEAN',
        dimension: 'compensation',
        severity: 'high',
        penalty: 50,
        messageZh: '軀幹向對側傾斜借力，請收緊核心保持身體直立穩定',
        detail: `maxContralateralTilt=${maxContralateralTilt.toFixed(1)}°`,
      });
    }

    const tempoIssues = evaluateTempoIssues(rep.tempo, setAvgTotalMs);

    return assembleRepEvaluation({
      rep,
      reliability,
      romIssues,
      symmetry: {
        status: 'na',
        reasonZh: '單臂孤立動作，左右同步標記為 N/A',
        issues: [],
      },
      compensationIssues,
      tempoIssues,
      metrics: {
        maxAbductionDeg: Number.isFinite(maxAbduction)
          ? Number(maxAbduction.toFixed(1))
          : null,
        shrugDropRatio: Number(shrugDrop.toFixed(3)),
        maxContralateralTiltDeg: Number.isFinite(maxContralateralTilt)
          ? Number(maxContralateralTilt.toFixed(1))
          : null,
      },
      positiveCue: '手臂平順外展至肩平且無聳肩側傾，中三角肌孤立控制優秀',
    });
  },
};
