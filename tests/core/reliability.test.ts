import { describe, expect, it } from 'vitest';
import { analyzeSet } from '../../src/core/analyzer.ts';
import { evaluateReliability } from '../../src/core/reliability.ts';
import { latPulldownRule } from '../../src/rules/exercises/lat_pulldown.ts';
import { LandmarkIndex } from '../../src/types/pose.ts';
import { buildPoseFrame, frontalArmDirFromDown, generateRepSequence, lerp } from '../helpers/poseSimulator.ts';

function generateCleanLatPulldown(overrides?: {
  view?: 'front' | 'side_right';
  visibility?: number;
  occludeWristFromTo?: [number, number];
}) {
  const frames = generateRepSequence({
    reps: 1,
    phase1Ms: 1000,
    phase2Ms: 1200,
    fps: 20,
    buildFrameAtProgress: (p, _rep, t) => {
      const abd = lerp(155, 42, p);
      return buildPoseFrame(t, {
        view: overrides?.view ?? 'front',
        defaultVisibility: overrides?.visibility ?? 0.95,
        leftUpperArmDir: frontalArmDirFromDown(1, abd),
        rightUpperArmDir: frontalArmDirFromDown(-1, abd),
        leftForearmDir: { x: 0, y: -1, z: 0 },
        rightForearmDir: { x: 0, y: -1, z: 0 },
      });
    },
  });

  if (overrides?.occludeWristFromTo) {
    const [startRatio, endRatio] = overrides.occludeWristFromTo;
    const startIdx = Math.floor(frames.length * startRatio);
    const endIdx = Math.floor(frames.length * endRatio);
    for (let i = startIdx; i < endIdx; i++) {
      frames[i].worldLandmarks[LandmarkIndex.LEFT_ELBOW].visibility = 0.1;
    }
  }

  return frames;
}

describe('reliability.ts — Reliability Gate & Zero-Fabrication Policy', () => {
  it('passes when confidence is high, no prolonged occlusion, and camera view matches', () => {
    const frames = generateCleanLatPulldown({ view: 'front', visibility: 0.92 });
    const res = evaluateReliability(frames, latPulldownRule.reliabilityConfig);

    expect(res.reliable).toBe(true);
    expect(res.reasons).toHaveLength(0);
    expect(res.metrics.avgVisibility).toBeGreaterThanOrEqual(0.6);
    expect(res.metrics.detectedView).toBe('front');
  });

  it('rejects when average critical landmark visibility < 0.6 and strictly returns null score', () => {
    const frames = generateCleanLatPulldown({ view: 'front', visibility: 0.42 });
    const rel = evaluateReliability(frames, latPulldownRule.reliabilityConfig);

    expect(rel.reliable).toBe(false);
    expect(rel.reasons).toContain('LOW_CONFIDENCE');
    expect(rel.messages.some((m) => m.includes('骨架信心過低'))).toBe(true);

    // End-to-end pipeline must NEVER fabricate scores
    const { report } = analyzeSet('lat_pulldown', frames);
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
    expect(report.consistencyScore).toBeNull();
    expect(report.unreliableReasons.some((m) => m.includes('骨架信心過低'))).toBe(true);
  });

  it('rejects when a critical landmark is consecutively occluded > 30% of frames', () => {
    // Occlude LEFT_ELBOW for 40% consecutive frames
    const frames = generateCleanLatPulldown({
      view: 'front',
      visibility: 0.95,
      occludeWristFromTo: [0.2, 0.6],
    });
    const rel = evaluateReliability(frames, latPulldownRule.reliabilityConfig);

    expect(rel.reliable).toBe(false);
    expect(rel.reasons).toContain('OCCLUDED_KEYPOINTS');
    expect(rel.messages.some((m) => m.includes('關鍵關節被遮擋'))).toBe(true);

    const { report } = analyzeSet('lat_pulldown', frames);
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
  });

  it('rejects when camera view mismatches the exercise requirement (e.g., side view for front-only Lat Pulldown)', () => {
    const frames = generateCleanLatPulldown({ view: 'side_right', visibility: 0.95 });
    const rel = evaluateReliability(frames, latPulldownRule.reliabilityConfig);

    expect(rel.reliable).toBe(false);
    expect(rel.reasons).toContain('INVALID_CAMERA_VIEW');
    expect(rel.messages.some((m) => m.includes('拍攝角度不佳'))).toBe(true);

    const { report } = analyzeSet('lat_pulldown', frames);
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
    expect(report.unreliableReasons.some((m) => m.includes('拍攝角度不佳'))).toBe(true);
  });
});
