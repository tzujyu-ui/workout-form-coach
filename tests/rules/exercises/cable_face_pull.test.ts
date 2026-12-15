import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  forearmDirForElbowAngle,
  generateRepSequence,
  lerp,
} from '../../helpers/poseSimulator.ts';

function makeFacePull(opts?: {
  lowElbow?: boolean;
  leanBackDeg?: number;
  headForwardDeg?: number;
  view?: 'side_right' | 'oblique_front' | 'front';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1200,
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      // Arms start extended forward (-z) at shoulder level, pull elbows back & high with external rotation
      const elbowDeg = lerp(168, 78, p);
      const yDrop = opts?.lowElbow ? lerp(0.05, 0.72, p) : 0.0;
      const uaDir = {
        x: -0.35 * p,
        y: yDrop,
        z: lerp(-1, 0.25, p),
      };
      const bendTarget = opts?.lowElbow ? { x: 0, y: 1, z: -1 } : { x: 0, y: -1, z: -0.3 };
      const faDir = forearmDirForElbowAngle(uaDir, elbowDeg, bendTarget);
      return buildPoseFrame(t, {
        view: opts?.view ?? 'side_right',
        torsoPitchDeg: -(opts?.leanBackDeg ?? 0) * p,
        neckRelPitchDeg: (opts?.headForwardDeg ?? 0) * p,
        rightUpperArmDir: uaDir,
        rightForearmDir: faDir,
        leftUpperArmDir: { x: -uaDir.x, y: uaDir.y, z: uaDir.z },
        leftForearmDir: forearmDirForElbowAngle(
          { x: -uaDir.x, y: uaDir.y, z: uaDir.z },
          elbowDeg,
          bendTarget,
        ),
      });
    },
  });
}

describe('cable_face_pull (繩索面拉)', () => {
  it('scores high when pulling to face height with high elbows and marks symmetry N/A', () => {
    const { report, repEvaluations } = analyzeSet('cable_face_pull', makeFacePull());
    expect(report.reliable).toBe(true);
    expect(repEvaluations).toHaveLength(1);
    expect(repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(repEvaluations[0].dimensions.symmetry.status).toBe('na');
  });

  it('penalizes low pull/dropped elbows, leaning back momentum, and forward head poke', () => {
    const lowPull = analyzeSet('cable_face_pull', makeFacePull({ lowElbow: true }));
    expect(lowPull.repEvaluations[0].issues.some((i) => i.code === 'FACE_PULL_LOW_PULL_OR_ELBOW')).toBe(true);

    const leanBack = analyzeSet('cable_face_pull', makeFacePull({ leanBackDeg: 22 }));
    expect(leanBack.repEvaluations[0].issues.some((i) => i.code === 'FACE_PULL_LEAN_BACK')).toBe(true);
    expect(leanBack.repEvaluations[0].primaryCue).toContain('後仰借力');

    const headFwd = analyzeSet('cable_face_pull', makeFacePull({ headForwardDeg: 30 }));
    expect(headFwd.repEvaluations[0].issues.some((i) => i.code === 'FACE_PULL_HEAD_FORWARD')).toBe(true);
    expect(headFwd.repEvaluations[0].primaryCue).toContain('頭部過度前伸');
  });

  it('rejects front view with null score', () => {
    const { report } = analyzeSet('cable_face_pull', makeFacePull({ view: 'front' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
