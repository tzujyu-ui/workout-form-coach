import { describe, expect, it } from 'vitest';
import {
  angleFromDownVertical,
  angleFromVertical,
  calculateAngle3D,
  detectCameraView,
  EmaFilter,
  OneEuroFilter,
  PoseLandmarkSmoother,
  signedLateralTiltDeg,
  signedSagittalTiltDeg,
  stdDev,
} from '../../src/core/geometry.ts';
import { LandmarkIndex } from '../../src/types/pose.ts';
import { buildPoseFrame } from '../helpers/poseSimulator.ts';

describe('geometry.ts — 3D angles & smoothing filters', () => {
  it('computes exact 3D joint angles for 0°, 90°, 180° and arbitrary 3D vectors', () => {
    expect(
      calculateAngle3D({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }),
    ).toBeCloseTo(0, 5);

    expect(
      calculateAngle3D({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }),
    ).toBeCloseTo(90, 5);

    expect(
      calculateAngle3D({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }),
    ).toBeCloseTo(180, 5);

    // 3D diagonal 60° angle
    expect(
      calculateAngle3D(
        { x: 1, y: 0, z: 0 },
        { x: 0, y: 0, z: 0 },
        { x: 0.5, y: Math.sqrt(3) / 2, z: 0 },
      ),
    ).toBeCloseTo(60, 5);
  });

  it('safely returns null instead of NaN for degenerate zero-length vectors', () => {
    const p = { x: 0.2, y: 0.3, z: -0.1 };
    expect(calculateAngle3D(p, p, { x: 1, y: 0, z: 0 })).toBeNull();
    expect(calculateAngle3D({ x: 1, y: 0, z: 0 }, p, p)).toBeNull();
  });

  it('computes vertical, downward-vertical, lateral tilt, and sagittal tilt angles accurately', () => {
    // Upright torso (hip -> shoulder is straight up in MediaPipe: -y)
    expect(angleFromVertical({ x: 0, y: 0, z: 0 }, { x: 0, y: -0.5, z: 0 })).toBeCloseTo(0, 5);
    // Arm horizontal out to side
    expect(angleFromDownVertical({ x: 0, y: 0, z: 0 }, { x: 0.3, y: 0, z: 0 })).toBeCloseTo(90, 5);
    // Lateral tilt 45 deg toward +x
    expect(signedLateralTiltDeg({ x: 0, y: 0, z: 0 }, { x: 0.5, y: -0.5, z: 0 })).toBeCloseTo(45, 5);
    // Forward lean +30 deg facing +x
    expect(
      signedSagittalTiltDeg(
        { x: 0, y: 0, z: 0 },
        { x: 0.5 * Math.sin(Math.PI / 6), y: -0.5 * Math.cos(Math.PI / 6), z: 0 },
        1,
      ),
    ).toBeCloseTo(30, 4);
    // Backward lean -20 deg facing +x
    expect(
      signedSagittalTiltDeg(
        { x: 0, y: 0, z: 0 },
        { x: -0.5 * Math.sin((20 * Math.PI) / 180), y: -0.5 * Math.cos((20 * Math.PI) / 180), z: 0 },
        1,
      ),
    ).toBeCloseTo(-20, 4);
  });

  it('detects front, back, side_right, side_left, oblique_front, and oblique_back views', () => {
    expect(detectCameraView(buildPoseFrame(0, { view: 'front' })).view).toBe('front');
    expect(detectCameraView(buildPoseFrame(0, { view: 'back' })).view).toBe('back');
    expect(detectCameraView(buildPoseFrame(0, { view: 'side_right' })).view).toBe('side_right');
    expect(detectCameraView(buildPoseFrame(0, { view: 'side_left' })).view).toBe('side_left');
    expect(detectCameraView(buildPoseFrame(0, { view: 'oblique_front' })).view).toBe('oblique_front');
    expect(detectCameraView(buildPoseFrame(0, { view: 'oblique_back' })).view).toBe('oblique_back');
  });

  it('OneEuroFilter and EmaFilter significantly suppress high-frequency frame jitter', () => {
    const oneEuro = new OneEuroFilter({ minCutoff: 1.0, beta: 0.01 });
    const ema = new EmaFilter(0.25);

    const rawValues: number[] = [];
    const euroValues: number[] = [];
    const emaValues: number[] = [];

    for (let i = 0; i < 60; i++) {
      const jitter = (i % 2 === 0 ? 1 : -1) * 5.0; // ±5 deg alternating jitter
      const raw = 90 + jitter;
      const t = i * 33;
      rawValues.push(raw);
      euroValues.push(oneEuro.filter(raw, t));
      emaValues.push(ema.filter(raw, t));
    }

    // Discard first few warm-up frames
    const rawSd = stdDev(rawValues.slice(10));
    const euroSd = stdDev(euroValues.slice(10));
    const emaSd = stdDev(emaValues.slice(10));

    expect(euroSd).toBeLessThan(rawSd * 0.45);
    expect(emaSd).toBeLessThan(rawSd * 0.45);
  });

  it('PoseLandmarkSmoother smooths 33-point worldLandmarks while preserving timestamp and visibility', () => {
    const smoother = new PoseLandmarkSmoother({ mode: 'one_euro' });
    const frames = Array.from({ length: 20 }, (_, i) => {
      const f = buildPoseFrame(i * 33, { view: 'front' });
      f.worldLandmarks[LandmarkIndex.LEFT_WRIST].y += (i % 2 === 0 ? 0.06 : -0.06);
      f.worldLandmarks[LandmarkIndex.LEFT_WRIST].visibility = 0.88;
      return f;
    });

    const smoothed = smoother.smoothSequence(frames);
    expect(smoothed).toHaveLength(20);
    expect(smoothed[10].timestampMs).toBe(330);
    expect(smoothed[10].worldLandmarks[LandmarkIndex.LEFT_WRIST].visibility).toBe(0.88);

    const rawWristY = frames.slice(5).map((f) => f.worldLandmarks[LandmarkIndex.LEFT_WRIST].y);
    const smoothWristY = smoothed.slice(5).map((f) => f.worldLandmarks[LandmarkIndex.LEFT_WRIST].y);
    expect(stdDev(smoothWristY)).toBeLessThan(stdDev(rawWristY) * 0.5);
  });
});
