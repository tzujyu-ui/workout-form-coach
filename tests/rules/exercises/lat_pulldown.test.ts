import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  frontalArmDirFromDown,
  generateRepSequence,
  lerp,
} from '../../helpers/poseSimulator.ts';

function makeLatPulldown(opts?: {
  peakAngle?: number;
  rightPeakOffset?: number;
  shrugM?: number;
  lateralSwayDeg?: number;
  view?: 'front' | 'side_right';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1200,
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      const lAbd = lerp(155, opts?.peakAngle ?? 42, p);
      const rAbd = lerp(155, (opts?.peakAngle ?? 42) + (opts?.rightPeakOffset ?? 0), p);
      const shrug = (opts?.shrugM ?? 0) * p;
      const sway = (opts?.lateralSwayDeg ?? 0) * Math.sin(p * Math.PI);
      return buildPoseFrame(t, {
        view: opts?.view ?? 'front',
        torsoLateralDeg: sway,
        leftShrugM: shrug,
        rightShrugM: shrug,
        leftUpperArmDir: frontalArmDirFromDown(1, lAbd),
        rightUpperArmDir: frontalArmDirFromDown(-1, rAbd),
        leftForearmDir: { x: 0, y: -1, z: 0 },
        rightForearmDir: { x: 0, y: -1, z: 0 },
      });
    },
  });
}

describe('lat_pulldown (寬握高位下拉)', () => {
  it('scores high on standard frontal lat pulldown with symmetric ROM and stable torso', () => {
    const { report, repEvaluations } = analyzeSet('lat_pulldown', makeLatPulldown());
    expect(report.reliable).toBe(true);
    expect(repEvaluations).toHaveLength(1);
    expect(repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(repEvaluations[0].dimensions.symmetry.status).toBe('evaluated');
  });

  it('penalizes shallow ROM, asymmetry, shrugging, and torso sway', () => {
    const shallow = analyzeSet('lat_pulldown', makeLatPulldown({ peakAngle: 80 }));
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'LAT_PULLDOWN_SHALLOW_PULL')).toBe(true);
    expect(shallow.repEvaluations[0].score!).toBeLessThan(85);

    const asym = analyzeSet('lat_pulldown', makeLatPulldown({ rightPeakOffset: 32 }));
    expect(asym.repEvaluations[0].issues.some((i) => i.code === 'LAT_PULLDOWN_ASYMMETRY')).toBe(true);
    expect(asym.repEvaluations[0].score!).toBeLessThan(95);

    const shrug = analyzeSet('lat_pulldown', makeLatPulldown({ shrugM: 0.06 }));
    expect(shrug.repEvaluations[0].issues.some((i) => i.code === 'LAT_PULLDOWN_SHRUG')).toBe(true);
    expect(shrug.repEvaluations[0].primaryCue).toContain('聳肩');

    const sway = analyzeSet('lat_pulldown', makeLatPulldown({ lateralSwayDeg: 20 }));
    expect(sway.repEvaluations[0].issues.some((i) => i.code === 'LAT_PULLDOWN_TORSO_SWAY')).toBe(true);
  });

  it('returns null score when filmed from invalid camera view', () => {
    const { report } = analyzeSet('lat_pulldown', makeLatPulldown({ view: 'side_right' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
