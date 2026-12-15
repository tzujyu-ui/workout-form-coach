import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  generateRepSequence,
  lerp,
  sagittalDirFromDown,
} from '../../helpers/poseSimulator.ts';

function makeDbRdl(opts?: {
  peakTorsoPitchDeg?: number;
  peakKneeBendDeg?: number;
  headUpDeg?: number;
  view?: 'side_right' | 'front';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1300, // eccentric hinge down
    phase2Ms: 1000, // concentric lockout
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      const torsoPitch = lerp(4, opts?.peakTorsoPitchDeg ?? 70, p);
      // Soft knee bend ~162 deg (thigh +10°, shin -8°); excessive squat bend e.g. thigh +42°, shin -20° -> knee ~118°
      const extraBend = (opts?.peakKneeBendDeg ?? 0) * p;
      const thighDir = sagittalDirFromDown(10 + extraBend * 0.65);
      const shinDir = sagittalDirFromDown(-8 - extraBend * 0.35);
      return buildPoseFrame(t, {
        view: opts?.view ?? 'side_right',
        torsoPitchDeg: torsoPitch,
        neckRelPitchDeg: -(opts?.headUpDeg ?? 0) * p,
        rightThighDir: thighDir,
        rightShinDir: shinDir,
        leftThighDir: thighDir,
        leftShinDir: shinDir,
      });
    },
  });
}

describe('db_rdl (啞鈴羅馬尼亞硬拉)', () => {
  it('scores high on clean hip hinge with soft-locked knees and neutral cervical spine', () => {
    const { report, repEvaluations } = analyzeSet('db_rdl', makeDbRdl());
    expect(report.reliable).toBe(true);
    expect(repEvaluations).toHaveLength(1);
    expect(repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(repEvaluations[0].dimensions.symmetry.status).toBe('na');
  });

  it('penalizes shallow hip hinge, excessive knee bending, and looking up (neck extension)', () => {
    const shallow = analyzeSet('db_rdl', makeDbRdl({ peakTorsoPitchDeg: 45 }));
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'RDL_SHALLOW_HIP_HINGE')).toBe(true);

    const squatty = analyzeSet('db_rdl', makeDbRdl({ peakKneeBendDeg: 45 }));
    expect(squatty.repEvaluations[0].issues.some((i) => i.code === 'RDL_EXCESSIVE_KNEE_BEND')).toBe(true);
    expect(squatty.repEvaluations[0].primaryCue).toContain('屈膝過多');

    const headUp = analyzeSet('db_rdl', makeDbRdl({ headUpDeg: 35 }));
    expect(headUp.repEvaluations[0].issues.some((i) => i.code === 'RDL_HEAD_UP_EXTENSION')).toBe(true);
    expect(headUp.repEvaluations[0].primaryCue).toContain('抬頭');
  });

  it('rejects front view with null score', () => {
    const { report } = analyzeSet('db_rdl', makeDbRdl({ view: 'front' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
