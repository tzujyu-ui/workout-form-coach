import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  forearmDirForElbowAngle,
  generateRepSequence,
  lerp,
  sagittalDirFromDown,
} from '../../helpers/poseSimulator.ts';

function makeInclineRow(opts?: {
  peakElbowDeg?: number;
  peakUpperArmBackDeg?: number;
  chestLiftDeg?: number;
  headBackDeg?: number;
  view?: 'side_right' | 'front';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1200,
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      // Prone on 30° incline bench -> torso pitched forward +60° from vertical
      const torsoPitch = 60 - (opts?.chestLiftDeg ?? 0) * p;
      const uaBack = lerp(0, opts?.peakUpperArmBackDeg ?? -48, p);
      const elbowDeg = lerp(168, opts?.peakElbowDeg ?? 82, p);
      const uaDir = sagittalDirFromDown(uaBack);
      const faDir = forearmDirForElbowAngle(uaDir, elbowDeg, { x: 0, y: 1, z: -1 });
      return buildPoseFrame(t, {
        view: opts?.view ?? 'side_right',
        torsoPitchDeg: torsoPitch,
        neckRelPitchDeg: -(opts?.headBackDeg ?? 0) * p,
        rightUpperArmDir: uaDir,
        rightForearmDir: faDir,
        leftUpperArmDir: uaDir,
        leftForearmDir: faDir,
      });
    },
  });
}

describe('incline_db_row_30 (30° 俯身斜板啞鈴划船)', () => {
  it('scores high on standard side-view row and marks symmetry N/A', () => {
    const { report, repEvaluations } = analyzeSet('incline_db_row_30', makeInclineRow());
    expect(report.reliable).toBe(true);
    expect(repEvaluations).toHaveLength(1);
    expect(repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(repEvaluations[0].dimensions.symmetry.status).toBe('na');
    expect(repEvaluations[0].dimensions.symmetry.score).toBeNull();
  });

  it('penalizes shallow pull, chest lifting off bench, and craning head back', () => {
    const shallow = analyzeSet(
      'incline_db_row_30',
      makeInclineRow({ peakElbowDeg: 108, peakUpperArmBackDeg: -10 }),
    );
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_ROW_SHALLOW_PULL')).toBe(true);

    const chestLift = analyzeSet('incline_db_row_30', makeInclineRow({ chestLiftDeg: 18 }));
    expect(chestLift.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_ROW_CHEST_LIFT')).toBe(true);
    expect(chestLift.repEvaluations[0].primaryCue).toContain('斜板');

    const headBack = analyzeSet('incline_db_row_30', makeInclineRow({ headBackDeg: 32 }));
    expect(headBack.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_ROW_HEAD_EXTENSION')).toBe(true);
    expect(headBack.repEvaluations[0].primaryCue).toContain('後仰');
  });

  it('rejects front view with null score', () => {
    const { report } = analyzeSet('incline_db_row_30', makeInclineRow({ view: 'front' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
