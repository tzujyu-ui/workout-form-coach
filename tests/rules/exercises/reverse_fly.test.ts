import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  forearmDirForElbowAngle,
  generateRepSequence,
  lerp,
} from '../../helpers/poseSimulator.ts';

function makeReverseFly(opts?: {
  peakSweepDeg?: number;
  rightSweepLagDeg?: number;
  elbowBendDeg?: number;
  shrugM?: number;
  view?: 'back' | 'oblique_back' | 'front';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1200,
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      // Horizontal sweep from forward (-z, 0 deg) out to side (±x, 85 deg)
      const lSweep = lerp(5, opts?.peakSweepDeg ?? 82, p) * (Math.PI / 180);
      const rSweep =
        lerp(5, (opts?.peakSweepDeg ?? 82) - (opts?.rightSweepLagDeg ?? 0), p) *
        (Math.PI / 180);

      const lUpper = { x: Math.sin(lSweep), y: 0.12, z: -Math.cos(lSweep) };
      const rUpper = { x: -Math.sin(rSweep), y: 0.12, z: -Math.cos(rSweep) };

      const elbowDeg = opts?.elbowBendDeg ?? 160;
      const lFore = forearmDirForElbowAngle(lUpper, elbowDeg, { x: 0, y: 0, z: -1 });
      const rFore = forearmDirForElbowAngle(rUpper, elbowDeg, { x: 0, y: 0, z: -1 });
      const shrug = (opts?.shrugM ?? 0) * p;

      return buildPoseFrame(t, {
        view: opts?.view ?? 'back',
        leftShrugM: shrug,
        rightShrugM: shrug,
        leftUpperArmDir: lUpper,
        rightUpperArmDir: rUpper,
        leftForearmDir: lFore,
        rightForearmDir: rFore,
      });
    },
  });
}

describe('reverse_fly (反向飛鳥)', () => {
  it('scores high from back and oblique_back views with symmetric abduction and soft elbow bend', () => {
    const backRes = analyzeSet('reverse_fly', makeReverseFly({ view: 'back' }));
    expect(backRes.report.reliable).toBe(true);
    expect(backRes.repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(backRes.repEvaluations[0].dimensions.symmetry.status).toBe('evaluated');

    const obliqueRes = analyzeSet('reverse_fly', makeReverseFly({ view: 'oblique_back' }));
    expect(obliqueRes.report.reliable).toBe(true);
    expect(obliqueRes.repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
  });

  it('penalizes shallow abduction, asymmetry, shrugging, and excessive elbow bend', () => {
    const shallow = analyzeSet('reverse_fly', makeReverseFly({ peakSweepDeg: 52 }));
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'REVERSE_FLY_SHALLOW_ABDUCTION')).toBe(true);

    const asym = analyzeSet('reverse_fly', makeReverseFly({ rightSweepLagDeg: 30 }));
    expect(asym.repEvaluations[0].issues.some((i) => i.code === 'REVERSE_FLY_ASYMMETRY')).toBe(true);

    const shrug = analyzeSet('reverse_fly', makeReverseFly({ shrugM: 0.06 }));
    expect(shrug.repEvaluations[0].issues.some((i) => i.code === 'REVERSE_FLY_SHRUG')).toBe(true);

    const bent = analyzeSet('reverse_fly', makeReverseFly({ elbowBendDeg: 95 }));
    expect(bent.repEvaluations[0].issues.some((i) => i.code === 'REVERSE_FLY_EXCESSIVE_ELBOW_BEND')).toBe(true);
    expect(bent.repEvaluations[0].primaryCue).toContain('手肘過度彎曲');
  });

  it('rejects front view with null score', () => {
    const { report } = analyzeSet('reverse_fly', makeReverseFly({ view: 'front' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
