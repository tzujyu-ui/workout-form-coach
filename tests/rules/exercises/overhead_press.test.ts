import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  forearmDirForElbowAngle,
  frontalArmDirFromDown,
  generateRepSequence,
  lerp,
} from '../../helpers/poseSimulator.ts';

function makeOverheadPress(opts?: {
  peakElbowDeg?: number;
  rightPeakLagDeg?: number;
  shrugM?: number;
  lateralTiltDeg?: number;
  view?: 'front' | 'side_right';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1200,
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      const lElbow = lerp(82, opts?.peakElbowDeg ?? 172, p);
      const rElbow = lerp(82, (opts?.peakElbowDeg ?? 172) - (opts?.rightPeakLagDeg ?? 0), p);
      const lElev = lerp(85, 168, p);
      const rElev = lerp(85, 168 - (opts?.rightPeakLagDeg ?? 0) * 0.5, p);
      const lUpper = frontalArmDirFromDown(1, lElev);
      const rUpper = frontalArmDirFromDown(-1, rElev);
      const shrug = (opts?.shrugM ?? 0) * p;
      return buildPoseFrame(t, {
        view: opts?.view ?? 'front',
        torsoLateralDeg: (opts?.lateralTiltDeg ?? 0) * p,
        leftShrugM: shrug,
        rightShrugM: shrug,
        leftUpperArmDir: lUpper,
        rightUpperArmDir: rUpper,
        leftForearmDir: forearmDirForElbowAngle(lUpper, lElbow, { x: 0, y: -1, z: -0.2 }),
        rightForearmDir: forearmDirForElbowAngle(rUpper, rElbow, { x: 0, y: -1, z: -0.2 }),
      });
    },
  });
}

describe('overhead_press (推肩)', () => {
  it('scores high on full symmetric overhead press with vertical torso', () => {
    const { report, repEvaluations } = analyzeSet('overhead_press', makeOverheadPress());
    expect(report.reliable).toBe(true);
    expect(repEvaluations).toHaveLength(1);
    expect(repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(repEvaluations[0].dimensions.symmetry.status).toBe('evaluated');
  });

  it('penalizes incomplete lockout, asymmetry, shrugging, and lateral torso tilt', () => {
    const incomplete = analyzeSet('overhead_press', makeOverheadPress({ peakElbowDeg: 146 }));
    expect(incomplete.repEvaluations[0].issues.some((i) => i.code === 'OHP_INCOMPLETE_LOCKOUT')).toBe(true);

    const asym = analyzeSet('overhead_press', makeOverheadPress({ rightPeakLagDeg: 28 }));
    expect(asym.repEvaluations[0].issues.some((i) => i.code === 'OHP_ASYMMETRY')).toBe(true);

    const shrug = analyzeSet('overhead_press', makeOverheadPress({ shrugM: 0.06 }));
    expect(shrug.repEvaluations[0].issues.some((i) => i.code === 'OHP_SHRUG')).toBe(true);

    const tilt = analyzeSet('overhead_press', makeOverheadPress({ lateralTiltDeg: 16 }));
    expect(tilt.repEvaluations[0].issues.some((i) => i.code === 'OHP_LATERAL_TILT')).toBe(true);
    expect(tilt.repEvaluations[0].primaryCue).toContain('側傾');
  });

  it('rejects side view with null score', () => {
    const { report } = analyzeSet('overhead_press', makeOverheadPress({ view: 'side_right' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
