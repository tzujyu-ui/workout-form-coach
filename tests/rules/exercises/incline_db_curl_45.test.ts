import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  forearmDirForElbowAngle,
  generateRepSequence,
  lerp,
  sagittalDirFromDown,
} from '../../helpers/poseSimulator.ts';

function makeInclineCurl(opts?: {
  peakElbowDeg?: number;
  armSwingDeg?: number;
  headForwardDeg?: number;
  view?: 'side_right' | 'front';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1300,
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      const uaDeg = lerp(0, opts?.armSwingDeg ?? 4, p);
      const elbowDeg = lerp(168, opts?.peakElbowDeg ?? 46, p);
      const uaDir = sagittalDirFromDown(uaDeg);
      const faDir = forearmDirForElbowAngle(uaDir, elbowDeg, { x: 0, y: -1, z: -1 });
      return buildPoseFrame(t, {
        view: opts?.view ?? 'side_right',
        torsoPitchDeg: -45, // supine on 45° incline bench
        neckRelPitchDeg: (opts?.headForwardDeg ?? 0) * p,
        rightUpperArmDir: uaDir,
        rightForearmDir: faDir,
        leftUpperArmDir: uaDir,
        leftForearmDir: faDir,
      });
    },
  });
}

describe('incline_db_curl_45 (45° 上斜啞鈴彎舉)', () => {
  it('scores high on full-ROM curl with stable upper arm and relaxed head', () => {
    const { report, repEvaluations } = analyzeSet('incline_db_curl_45', makeInclineCurl());
    expect(report.reliable).toBe(true);
    expect(repEvaluations).toHaveLength(1);
    expect(repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(repEvaluations[0].dimensions.symmetry.status).toBe('na');
  });

  it('penalizes shallow flexion, upper arm forward swing, and forward head poke', () => {
    const shallow = analyzeSet('incline_db_curl_45', makeInclineCurl({ peakElbowDeg: 78 }));
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_CURL_SHALLOW_TOP')).toBe(true);

    const swing = analyzeSet('incline_db_curl_45', makeInclineCurl({ armSwingDeg: 32 }));
    expect(swing.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_CURL_UPPER_ARM_SWING')).toBe(true);
    expect(swing.repEvaluations[0].primaryCue).toContain('上臂向前甩動');

    const headFwd = analyzeSet('incline_db_curl_45', makeInclineCurl({ headForwardDeg: 34 }));
    expect(headFwd.repEvaluations[0].issues.some((i) => i.code === 'INCLINE_CURL_HEAD_FORWARD')).toBe(true);
    expect(headFwd.repEvaluations[0].primaryCue).toContain('頭部過度前探');
  });

  it('rejects front view with null score', () => {
    const { report } = analyzeSet('incline_db_curl_45', makeInclineCurl({ view: 'front' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
