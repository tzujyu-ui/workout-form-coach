import { calculateAngle3D, getSideLandmarks } from '../../core/geometry.ts';
import type { FormIssue } from '../../types/analysis.ts';
import { LandmarkIndex } from '../../types/pose.ts';
import {
  assembleRepEvaluation,
  computeMaxShrugDropRatio,
  evaluateTempoIssues,
  getRelativeNeckSagittalDeg,
} from '../helpers.ts';
import type { ExerciseRule } from '../types.ts';

export const inclineDbPress30Rule: ExerciseRule = {
  id: 'incline_db_press_30',
  nameZh: '30° 上斜啞鈴臥推',
  recommendedViews: ['side_left', 'side_right', 'oblique_front'],
  bilateral: true,
  repConfig: {
    direction: 'decrease_to_peak',
    firstPhase: 'eccentric',
    startThreshold: 142,
    returnThreshold: 150,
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
    let maxNeckRelDeg = -Infinity;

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

      const neckRel = getRelativeNeckSagittalDeg(frame, side, baseline.facingDirX);
      if (neckRel !== null && neckRel > maxNeckRelDeg) {
        maxNeckRelDeg = neckRel;
      }
    }

    const romIssues: FormIssue[] = [];
    if (Number.isFinite(minElbowAngle) && minElbowAngle > 100) {
      romIssues.push({
        code: 'INCLINE_PRESS_SHALLOW_BOTTOM',
        dimension: 'rom',
        severity: 'high',
        penalty: 45,
        messageZh: '手肘下放深度不足，請控制下放至胸側充分拉伸上胸肌',
        detail: `minElbowAngle=${minElbowAngle.toFixed(1)}°`,
      });
    }
    if (Number.isFinite(maxElbowAngle) && maxElbowAngle < 150) {
      romIssues.push({
        code: 'INCLINE_PRESS_INCOMPLETE_LOCKOUT',
        dimension: 'rom',
        severity: 'medium',
        penalty: 25,
        messageZh: '推起頂端幅度不足，請穩定推高至手肘接近伸直',
        detail: `maxElbowAngle=${maxElbowAngle.toFixed(1)}°`,
      });
    }

    const symmetryIssues: FormIssue[] = [];
    if (canCheckSymmetry && maxElbowAsymmetry > 16) {
      symmetryIssues.push({
        code: 'INCLINE_PRESS_ASYMMETRY',
        dimension: 'symmetry',
        severity: 'medium',
        penalty: 35,
        messageZh: '左右推起不同步，請維持雙側啞鈴對稱發力',
        detail: `angleDiff=${maxElbowAsymmetry.toFixed(1)}°`,
      });
    }

    const compensationIssues: FormIssue[] = [];
    const shrugDrop = computeMaxShrugDropRatio(frames, baseline, [side]);
    if (shrugDrop > 0.22) {
      compensationIssues.push({
        code: 'INCLINE_PRESS_SHRUG',
        dimension: 'compensation',
        severity: 'high',
        penalty: 45,
        messageZh: '推舉時出現聳肩代償，請保持肩胛骨後收下沉穩貼斜板',
        detail: `shrugDrop=${(shrugDrop * 100).toFixed(0)}%`,
      });
    }

    if (Number.isFinite(maxNeckRelDeg) && maxNeckRelDeg > 22) {
      compensationIssues.push({
        code: 'INCLINE_PRESS_HEAD_LIFT',
        dimension: 'compensation',
        severity: 'high',
        penalty: 45,
        messageZh: '推起時抬頭離椅，請讓後腦勺全程輕靠椅背避免頸部代償',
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
        shrugDropRatio: Number(shrugDrop.toFixed(3)),
        maxNeckRelDeg: Number.isFinite(maxNeckRelDeg)
          ? Number(maxNeckRelDeg.toFixed(1))
          : null,
      },
      positiveCue: '肩胛下沉穩定且下放推起全程完整，上胸發力控制良好',
    });
  },
};
