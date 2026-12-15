import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  generateRepSequence,
  lerp,
  sagittalDirFromDown,
} from '../../helpers/poseSimulator.ts';

function makeBulgarianSplitSquat(opts?: {
  peakThighForwardDeg?: number;
  peakShinBackDeg?: number;
  torsoForwardDeg?: number;
  headDropDeg?: number;
  view?: 'side_right' | 'front';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1200, // eccentric lowering
    phase2Ms: 1000, // concentric standing
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      // Front leg (right): thigh swings forward up to ~80 deg, shin stays near vertical -> knee angle ~90 deg
      const thighDeg = lerp(12, opts?.peakThighForwardDeg ?? 78, p);
      const shinDeg = lerp(2, opts?.peakShinBackDeg ?? -12, p);
      return buildPoseFrame(t, {
        view: opts?.view ?? 'side_right',
        torsoPitchDeg: lerp(10, opts?.torsoForwardDeg ?? 18, p),
        neckRelPitchDeg: (opts?.headDropDeg ?? 0) * p,
        rightThighDir: sagittalDirFromDown(thighDeg),
        rightShinDir: sagittalDirFromDown(shinDeg),
        // Rear leg elevated behind
        leftThighDir: sagittalDirFromDown(-30),
        leftShinDir: sagittalDirFromDown(-75),
      });
    },
  });
}

describe('bulgarian_split_squat (保加利亞分腿蹲)', () => {
  it('scores high on deep controlled split squat and marks symmetry N/A', () => {
    const { report, repEvaluations } = analyzeSet(
      'bulgarian_split_squat',
      makeBulgarianSplitSquat(),
    );
    expect(report.reliable).toBe(true);
    expect(repEvaluations).toHaveLength(1);
    expect(repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(repEvaluations[0].dimensions.symmetry.status).toBe('na');
  });

  it('penalizes shallow depth, excessive forward torso collapse, and head drooping', () => {
    const shallow = analyzeSet(
      'bulgarian_split_squat',
      makeBulgarianSplitSquat({ peakThighForwardDeg: 58, peakShinBackDeg: -4 }),
    );
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'BSS_SHALLOW_KNEE_DEPTH')).toBe(true);

    const collapse = analyzeSet(
      'bulgarian_split_squat',
      makeBulgarianSplitSquat({ torsoForwardDeg: 45 }),
    );
    expect(collapse.repEvaluations[0].issues.some((i) => i.code === 'BSS_TORSO_COLLAPSE')).toBe(true);
    expect(collapse.repEvaluations[0].primaryCue).toContain('軀幹過度前傾');

    const headDrop = analyzeSet(
      'bulgarian_split_squat',
      makeBulgarianSplitSquat({ headDropDeg: 32 }),
    );
    expect(headDrop.repEvaluations[0].issues.some((i) => i.code === 'BSS_HEAD_DROP')).toBe(true);
    expect(headDrop.repEvaluations[0].primaryCue).toContain('頭部低垂');
  });

  it('rejects front view with null score', () => {
    const { report } = analyzeSet(
      'bulgarian_split_squat',
      makeBulgarianSplitSquat({ view: 'front' }),
    );
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
