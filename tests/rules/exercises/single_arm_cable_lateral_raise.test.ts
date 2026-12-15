import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  frontalArmDirFromDown,
  generateRepSequence,
  lerp,
} from '../../helpers/poseSimulator.ts';

function makeSingleArmLateralRaise(opts?: {
  peakAbductionDeg?: number;
  shrugM?: number;
  contralateralLeanDeg?: number;
  view?: 'front' | 'back' | 'side_right';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1300,
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      // Lifting anatomical LEFT arm (+x in body-local space); right arm stays down at side
      const lAbd = lerp(14, opts?.peakAbductionDeg ?? 86, p);
      // Leaning away from left arm -> toward anatomical right -> negative torsoLateralDeg
      const latLean = -(opts?.contralateralLeanDeg ?? 0) * p;
      const lUpper = frontalArmDirFromDown(1, lAbd);
      const rUpper = frontalArmDirFromDown(-1, 10);
      return buildPoseFrame(t, {
        view: opts?.view ?? 'front',
        torsoLateralDeg: latLean,
        leftShrugM: (opts?.shrugM ?? 0) * p,
        leftUpperArmDir: lUpper,
        leftForearmDir: lUpper,
        rightUpperArmDir: rUpper,
        rightForearmDir: rUpper,
      });
    },
  });
}

describe('single_arm_cable_lateral_raise (龍門架單臂側平舉)', () => {
  it('auto-detects working arm in front and back views, scores high, and marks symmetry N/A', () => {
    const frontRes = analyzeSet(
      'single_arm_cable_lateral_raise',
      makeSingleArmLateralRaise({ view: 'front' }),
    );
    expect(frontRes.report.reliable).toBe(true);
    expect(frontRes.repEvaluations).toHaveLength(1);
    expect(frontRes.repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(frontRes.repEvaluations[0].dimensions.symmetry.status).toBe('na');

    const backRes = analyzeSet(
      'single_arm_cable_lateral_raise',
      makeSingleArmLateralRaise({ view: 'back' }),
    );
    expect(backRes.report.reliable).toBe(true);
    expect(backRes.repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
  });

  it('penalizes shallow abduction, shrugging, and contralateral torso lean', () => {
    const shallow = analyzeSet(
      'single_arm_cable_lateral_raise',
      makeSingleArmLateralRaise({ peakAbductionDeg: 66 }),
    );
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'LATERAL_RAISE_SHALLOW_HEIGHT')).toBe(true);

    const shrug = analyzeSet(
      'single_arm_cable_lateral_raise',
      makeSingleArmLateralRaise({ shrugM: 0.06 }),
    );
    expect(shrug.repEvaluations[0].issues.some((i) => i.code === 'LATERAL_RAISE_SHRUG')).toBe(true);
    expect(shrug.repEvaluations[0].primaryCue).toContain('聳肩');

    const lean = analyzeSet(
      'single_arm_cable_lateral_raise',
      makeSingleArmLateralRaise({ contralateralLeanDeg: 18 }),
    );
    expect(lean.repEvaluations[0].issues.some((i) => i.code === 'LATERAL_RAISE_CONTRALATERAL_LEAN')).toBe(true);
    expect(lean.repEvaluations[0].primaryCue).toContain('對側傾斜');
  });

  it('rejects side view with null score', () => {
    const { report } = analyzeSet(
      'single_arm_cable_lateral_raise',
      makeSingleArmLateralRaise({ view: 'side_right' }),
    );
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
