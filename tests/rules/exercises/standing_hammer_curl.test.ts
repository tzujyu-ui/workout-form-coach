import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  forearmDirForElbowAngle,
  generateRepSequence,
  lerp,
  sagittalDirFromDown,
} from '../../helpers/poseSimulator.ts';

function makeHammerCurl(opts?: {
  peakElbowDeg?: number;
  leftElbowLagDeg?: number;
  leanBackDeg?: number;
  armSwingDeg?: number;
  view?: 'side_right' | 'oblique_front' | 'back';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1200,
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      const uaDeg = lerp(0, opts?.armSwingDeg ?? 4, p);
      const rElbow = lerp(168, opts?.peakElbowDeg ?? 46, p);
      const lElbow = lerp(168, (opts?.peakElbowDeg ?? 46) + (opts?.leftElbowLagDeg ?? 0), p);
      const uaDir = sagittalDirFromDown(uaDeg);
      return buildPoseFrame(t, {
        view: opts?.view ?? 'side_right',
        torsoPitchDeg: -(opts?.leanBackDeg ?? 0) * p,
        rightUpperArmDir: uaDir,
        rightForearmDir: forearmDirForElbowAngle(uaDir, rElbow, { x: 0, y: -1, z: -1 }),
        leftUpperArmDir: uaDir,
        leftForearmDir: forearmDirForElbowAngle(uaDir, lElbow, { x: 0, y: -1, z: -1 }),
      });
    },
  });
}

describe('standing_hammer_curl (站姿錘式彎舉)', () => {
  it('scores high from side view (symmetry N/A) and oblique_front view (symmetry evaluated)', () => {
    const sideRes = analyzeSet('standing_hammer_curl', makeHammerCurl({ view: 'side_right' }));
    expect(sideRes.report.reliable).toBe(true);
    expect(sideRes.repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(sideRes.repEvaluations[0].dimensions.symmetry.status).toBe('na');

    const obliqueRes = analyzeSet('standing_hammer_curl', makeHammerCurl({ view: 'oblique_front' }));
    expect(obliqueRes.report.reliable).toBe(true);
    expect(obliqueRes.repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(obliqueRes.repEvaluations[0].dimensions.symmetry.status).toBe('evaluated');
  });

  it('penalizes shallow ROM, torso lean-back momentum, upper arm swing, and oblique asymmetry', () => {
    const shallow = analyzeSet('standing_hammer_curl', makeHammerCurl({ peakElbowDeg: 78 }));
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'HAMMER_CURL_SHALLOW_TOP')).toBe(true);

    const leanBack = analyzeSet('standing_hammer_curl', makeHammerCurl({ leanBackDeg: 22 }));
    expect(leanBack.repEvaluations[0].issues.some((i) => i.code === 'HAMMER_CURL_TORSO_LEAN_BACK')).toBe(true);
    expect(leanBack.repEvaluations[0].primaryCue).toContain('後仰借力');

    const swing = analyzeSet('standing_hammer_curl', makeHammerCurl({ armSwingDeg: 30 }));
    expect(swing.repEvaluations[0].issues.some((i) => i.code === 'HAMMER_CURL_UPPER_ARM_SWING')).toBe(true);

    const asym = analyzeSet(
      'standing_hammer_curl',
      makeHammerCurl({ view: 'oblique_front', leftElbowLagDeg: 28 }),
    );
    expect(asym.repEvaluations[0].issues.some((i) => i.code === 'HAMMER_CURL_ASYMMETRY')).toBe(true);
  });

  it('rejects back view with null score', () => {
    const { report } = analyzeSet('standing_hammer_curl', makeHammerCurl({ view: 'back' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
