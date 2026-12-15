import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../../src/core/analyzer.ts';
import {
  buildPoseFrame,
  forearmDirForElbowAngle,
  generateRepSequence,
  lerp,
  sagittalDirFromDown,
} from '../../helpers/poseSimulator.ts';

function makeSeatedRow(opts?: {
  peakElbowBackDeg?: number;
  peakElbowDeg?: number;
  torsoRockDeg?: number;
  shrugM?: number;
  view?: 'side_right' | 'front';
}) {
  return generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1200,
    fps: 25,
    buildFrameAtProgress: (p, _r, t) => {
      // Arms start extended forward (+65 deg from down), pull elbows back past torso (-35 deg)
      const uaDeg = lerp(65, opts?.peakElbowBackDeg ?? -35, p);
      const elbowDeg = lerp(168, opts?.peakElbowDeg ?? 78, p);
      const uaDir = sagittalDirFromDown(uaDeg);
      const faDir = forearmDirForElbowAngle(uaDir, elbowDeg, { x: 0, y: 0, z: -1 });
      const rock = (opts?.torsoRockDeg ?? 0) * (1 - 2 * p); // swings from +rock to -rock
      const shrug = (opts?.shrugM ?? 0) * p;
      return buildPoseFrame(t, {
        view: opts?.view ?? 'side_right',
        torsoPitchDeg: rock,
        rightShrugM: shrug,
        leftShrugM: shrug,
        rightUpperArmDir: uaDir,
        rightForearmDir: faDir,
        leftUpperArmDir: uaDir,
        leftForearmDir: faDir,
      });
    },
  });
}

describe('seated_close_grip_row (坐姿窄握划船)', () => {
  it('scores high when elbows pull behind torso with stable upright spine and marks symmetry N/A', () => {
    const { report, repEvaluations } = analyzeSet('seated_close_grip_row', makeSeatedRow());
    expect(report.reliable).toBe(true);
    expect(repEvaluations).toHaveLength(1);
    expect(repEvaluations[0].score!).toBeGreaterThanOrEqual(90);
    expect(repEvaluations[0].dimensions.symmetry.status).toBe('na');
  });

  it('penalizes shallow elbow pullback, torso rocking, and shrugging', () => {
    const shallow = analyzeSet(
      'seated_close_grip_row',
      makeSeatedRow({ peakElbowBackDeg: 18, peakElbowDeg: 108 }),
    );
    expect(shallow.repEvaluations[0].issues.some((i) => i.code === 'SEATED_ROW_SHALLOW_PULL')).toBe(true);

    const rock = analyzeSet('seated_close_grip_row', makeSeatedRow({ torsoRockDeg: 15 }));
    expect(rock.repEvaluations[0].issues.some((i) => i.code === 'SEATED_ROW_TORSO_ROCK')).toBe(true);
    expect(rock.repEvaluations[0].primaryCue).toContain('前後搖擺');

    const shrug = analyzeSet('seated_close_grip_row', makeSeatedRow({ shrugM: 0.06 }));
    expect(shrug.repEvaluations[0].issues.some((i) => i.code === 'SEATED_ROW_SHRUG')).toBe(true);
    expect(shrug.repEvaluations[0].primaryCue).toContain('聳肩');
  });

  it('rejects front view with null score', () => {
    const { report } = analyzeSet('seated_close_grip_row', makeSeatedRow({ view: 'front' }));
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });
});
