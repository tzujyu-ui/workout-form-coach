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
  computeMaxShrugDropRatio,
  evaluateTempoIssues,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

export const seatedCloseGripRowRule: ExerciseRule = {
  id: 'seated_close_grip_row',
  nameZh: '坐姿窄握划船',
  recommendedViews: ['side_left', 'side_right'],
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
    let maxElbowBehindRatio = -Infinity;
    let minTorsoSagittal = Infinity;
    let maxTorsoSagittal = -Infinity;

    for (const frame of frames) {
      const w = frame.worldLandmarks;
      const elbowAng = calculateAngle3D(w[lm.shoulder], w[lm.elbow], w[lm.wrist]);
      if (elbowAng !== null && elbowAng < minElbowAngle) {
        minElbowAngle = elbowAng;
      }

      const torsoLen = getTorsoLength(frame);
      if (torsoLen > 1e-4) {
        // Positive when elbow pulls behind shoulder along -facingDirX
        const behindRatio =
          ((w[lm.shoulder].x - w[lm.elbow].x) * baseline.facingDirX) / torsoLen;
        if (behindRatio > maxElbowBehindRatio) {
          maxElbowBehindRatio = behindRatio;
        }
      }

      const torsoSag = signedSagittalTiltDeg(
        getHipMidpoint(frame),
        getShoulderMidpoint(frame),
        baseline.facingDirX,
      );
      if (torsoSag !== null) {
        if (torsoSag < minTorsoSagittal) minTorsoSagittal = torsoSag;
        if (torsoSag > maxTorsoSagittal) maxTorsoSagittal = torsoSag;
      }
    }

    const romIssues: FormIssue[] = [];
    if (
      (Number.isFinite(maxElbowBehindRatio) && maxElbowBehindRatio < 0.04) ||
      (Number.isFinite(minElbowAngle) && minElbowAngle > 105)
    ) {
      romIssues.push({
        code: 'SEATED_ROW_SHALLOW_PULL',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '手肘後拉幅度不足，請收緊肩胛並將手肘拉過身體側線',
        detail: `behindRatio=${maxElbowBehindRatio.toFixed(2)}, minElbow=${minElbowAngle.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const torsoSwingRange = Number.isFinite(minTorsoSagittal)
      ? maxTorsoSagittal - minTorsoSagittal
      : 0;
    if (torsoSwingRange > 16) {
      compensationIssues.push({
        code: 'SEATED_ROW_TORSO_ROCK',
        dimension: 'compensation',
        severity: 'high',
        penalty: 50,
        messageZh: '軀幹前後搖擺借力過大，請收緊核心固定上半身角度',
        detail: `torsoSwingRange=${torsoSwingRange.toFixed(1)}°`,
      });
    }

    const shrugDrop = computeMaxShrugDropRatio(frames, baseline, [side]);
    if (shrugDrop > 0.22) {
      compensationIssues.push({
        code: 'SEATED_ROW_SHRUG',
        dimension: 'compensation',
        severity: 'high',
        penalty: 45,
        messageZh: '划船過程出現聳肩代償，請先下沉肩胛再用背肌帶動後拉',
        detail: `shrugDrop=${(shrugDrop * 100).toFixed(0)}%`,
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
        maxElbowBehindRatio: Number.isFinite(maxElbowBehindRatio)
          ? Number(maxElbowBehindRatio.toFixed(3))
          : null,
        torsoSwingRangeDeg: Number(torsoSwingRange.toFixed(1)),
        shrugDropRatio: Number(shrugDrop.toFixed(3)),
      },
      positiveCue: '手肘後拉到位且軀幹穩定無搖擺，背部發力控制良好',
    });
  },
};
