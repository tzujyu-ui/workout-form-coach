import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../src/core/analyzer.ts';
import { buildSetReport } from '../../src/core/report.ts';
import {
  buildPoseFrame,
  forearmDirForElbowAngle,
  generateRepSequence,
  lerp,
  sagittalDirFromDown,
} from '../helpers/poseSimulator.ts';

describe('report.ts & analyzer.ts — Set Aggregation & End-to-End Pipeline', () => {
  it('computes overallScore, repScores, consistencyScore, averageTempo, topIssues (Top 3), and training advice', () => {
    // 3 reps of standing hammer curl with intentional torso lean-back + upper arm swing
    const frames = generateRepSequence({
      reps: 3,
      phase1Ms: 900,
      phase2Ms: 1200,
      fps: 25,
      buildFrameAtProgress: (p, repIdx, t) => {
        const elbowDeg = lerp(168, 48, p);
        // Rep 0 & 1 & 2 all lean back; rep 1 & 2 also swing upper arm
        const leanBack = -20 * p;
        const uaForward = repIdx >= 1 ? 26 * p : 4 * p;
        const uaDir = sagittalDirFromDown(uaForward);
        const faDir = forearmDirForElbowAngle(uaDir, elbowDeg, { x: 0, y: -1, z: -1 });
        return buildPoseFrame(t, {
          view: 'side_right',
          torsoPitchDeg: leanBack,
          rightUpperArmDir: uaDir,
          rightForearmDir: faDir,
          leftUpperArmDir: uaDir,
          leftForearmDir: faDir,
        });
      },
    });

    const { report, repEvaluations } = analyzeSet('standing_hammer_curl', frames);

    expect(report.reliable).toBe(true);
    expect(report.totalReps).toBe(3);
    expect(report.reliableReps).toBe(3);
    expect(repEvaluations).toHaveLength(3);
    expect(report.overallScore).not.toBeNull();
    expect(report.overallScore!).toBeLessThan(90);
    expect(report.consistencyScore).not.toBeNull();
    expect(report.consistencyScore!).toBeGreaterThanOrEqual(0);
    expect(report.consistencyScore!).toBeLessThanOrEqual(100);
    expect(report.averageTempo).not.toBeNull();
    expect(report.averageTempo!.totalMs).toBeGreaterThan(1200);
    expect(report.topIssues.length).toBeGreaterThanOrEqual(1);
    expect(report.topIssues.length).toBeLessThanOrEqual(3);
    expect(report.topIssues[0].code).toBe('HAMMER_CURL_TORSO_LEAN_BACK');
    expect(report.topIssues[0].count).toBe(3);
    expect(report.nextTrainingAdvice.length).toBeGreaterThan(0);
  });

  it('clearly flags unreliable set and returns null scores when set reliability fails or 0 reps completed', () => {
    const unreliableReport = buildSetReport({
      exerciseId: 'overhead_press',
      exerciseNameZh: '推肩',
      setReliability: {
        reliable: false,
        reasons: ['LOW_CONFIDENCE'],
        messages: ['骨架信心過低，請確保光線充足且身體完整入鏡'],
        metrics: {
          avgVisibility: 0.3,
          maxConsecutiveOcclusionRatio: 0.8,
          detectedView: 'front',
          activeSide: 'right',
          frameCount: 30,
          bilateralVisible: false,
        },
      },
      repEvaluations: [],
    });

    expect(unreliableReport.reliable).toBe(false);
    expect(unreliableReport.overallScore).toBeNull();
    expect(unreliableReport.consistencyScore).toBeNull();
    expect(unreliableReport.averageTempo).toBeNull();
    expect(unreliableReport.unreliableReasons[0]).toContain('骨架信心過低');
  });
});
