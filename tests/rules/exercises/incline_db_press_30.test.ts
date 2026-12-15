import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  forearmDirForElbowAngle,
  generateRepSequence,
  lerp,
} from '../../helpers/poseSimulator.ts';

function makeInclinePress(opts?: {
  bottomElbowDeg?: number;
  leftBottomLagDeg?: number;
  shrugM?: number;
  headLiftDeg?: number;
  view?: 'side_right' | 'oblique_front' | 'back';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1200, // eccentric lowering
    phase2Ms: 1000, // concentric press up
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      // Supine on 30° incline bench (torsoPitch = -60° from vertical).
      // Pressing straight up (-y): at top upper arm points up (-y), at bottom elbows drop back (+z) & slightly down.
      const rElbow = lerp(168, opts?.bottomElbowDeg ?? 80, p);
      const lElbow = lerp(168, (opts?.bottomElbowDeg ?? 80) + (opts?.leftBottomLagDeg ?? 0), p);
      const rUpper = { x: -0.35 * p, y: lerp(-1, 0.25, p), z: lerp(0, 0.75, p) };
      const lUpper = { x: 0.35 * p, y: lerp(-1, 0.25, p), z: lerp(0, 0.75, p) };
      const shrug = (opts?.shrugM ?? 0) * p;
      return buildPoseFrame(t, {
        view: opts?.view ?? 'side_right',
        torsoPitchDeg: -60,
        neckRelPitchDeg: (opts?.headLiftDeg ?? 0) * p,
        rightShrugM: shrug,
        leftShrugM: shrug,
        rightUpperArmDir: rUpper,
        rightForearmDir: forearmDirForElbowAngle(rUpper, rElbow, { x: 0, y: -1, z: 0 }),
        leftUpperArmDir: lUpper,
        leftForearmDir: forearmDirForElbowAngle(lUpper, lElbow, { x: 0, y: -1, z: 0 }),
      });
    },
  });
}

describe('incline_db_press_30 (30° 上斜啞鈴臥推)', () => {
  it('scores high on full-ROM press in side view (symmetry N/A) and oblique_front (symmetry evaluated)', () => {
    const sideRes = analyzeSet('incline_db_press_30', makeInclinePress({ view: 'side_right' }));
    expect(sideRes.report.reliable).toBe(true);
    expect(sideRes.repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(sideRes.repEvaluations[0].dimensions.symmetry.status).toBe('na');

    const obliqueRes = analyzeSet(
      'incline_db_press_30',
      makeInclinePress({ view: 'oblique_front' }),
    );
    expect(obliqueRes.report.reliable).toBe(true);
    expect(obliqueRes.repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(obliqueRes.repEvaluations[0].dimensions.symmetry.status).toBe('evaluated');
  });

  it('penalizes shallow bottom depth, shrugging, lifting head off bench, and oblique asymmetry', () => {
    const shallow = analyzeSet('incline_db_press_30', makeInclinePress({ bottomElbowDeg: 108 }));
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_PRESS_SHALLOW_BOTTOM')).toBe(true);

    const shrug = analyzeSet('incline_db_press_30', makeInclinePress({ shrugM: 0.06 }));
    expect(shrug.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_PRESS_SHRUG')).toBe(true);
    expect(shrug.repEvaluations[0].primaryCue).toContain('聳肩');

    const headLift = analyzeSet('incline_db_press_30', makeInclinePress({ headLiftDeg: 32 }));
    expect(headLift.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_PRESS_HEAD_LIFT')).toBe(true);
    expect(headLift.repEvaluations[0].primaryCue).toContain('抬頭離椅');

    const asym = analyzeSet(
      'incline_db_press_30',
      makeInclinePress({ view: 'oblique_front', leftBottomLagDeg: 28 }),
    );
    expect(asym.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_PRESS_ASYMMETRY')).toBe(true);
  });

  it('rejects back view with null score', () => {
    const { report } = analyzeSet('incline_db_press_30', makeInclinePress({ view: 'back' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
