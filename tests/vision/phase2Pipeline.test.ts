import { describe, expect, it } from 'vitest';
import { LiveAnalysisSession } from '../../src/core/liveSession.ts';
import { DEMO_PRESETS } from '../../src/demo/demoPresets.ts';
import { ALL_EXERCISE_RULES } from '../../src/rules/index.ts';
import { DISCLAIMER_TEXT_ZH, EXERCISE_METADATA } from '../../src/rules/metadata.ts';
import { LandmarkIndex } from '../../src/types/pose.ts';
import {
  buildJointLabelSpecs,
  getBoneStrokeStyle,
  MAJOR_JOINT_LABELS,
} from '../../src/vision/skeletonOverlay.ts';
import {
  describeUnknownError,
  getCandidateAssetUrls,
} from '../../src/vision/poseLandmarker.ts';
import {
  calculateInferenceDimensions,
  MAX_INFERENCE_WIDTH_PX,
} from '../../src/vision/videoAnalyzer.ts';

describe('Phase 2 — Video Pipeline, Skeleton Overlay, Live Session & Demo Presets', () => {
  it('caps inference canvas width to <= 640px while preserving aspect ratio', () => {
    const hdLandscape = calculateInferenceDimensions(1920, 1080);
    expect(hdLandscape.width).toBe(MAX_INFERENCE_WIDTH_PX);
    expect(hdLandscape.height).toBe(360);

    const hdPortrait = calculateInferenceDimensions(1080, 1920);
    expect(hdPortrait.width).toBe(MAX_INFERENCE_WIDTH_PX);
    expect(hdPortrait.height).toBe(1138);

    // Does not upscale already small videos
    const small = calculateInferenceDimensions(480, 640);
    expect(small.width).toBe(480);
    expect(small.height).toBe(640);
  });

  it('uses solid line for high confidence and dashed warning color for low-confidence critical joints', () => {
    const good = getBoneStrokeStyle(0.92, 0.88, true);
    expect(good.dashed).toBe(false);

    const low = getBoneStrokeStyle(0.52, 0.9, true);
    expect(low.dashed).toBe(true);
    expect(low.color).toBe('#F59E0B');

    const occluded = getBoneStrokeStyle(0.25, 0.9, true);
    expect(occluded.dashed).toBe(true);
    expect(occluded.color).toBe('#EF4444');
  });

  it('provides Traditional Chinese labels for all 7 major joints (肩、肘、腕、髖、膝、踝、耳)', () => {
    const labelSet = new Set(Object.values(MAJOR_JOINT_LABELS));
    for (const required of ['肩', '肘', '腕', '髖', '膝', '踝', '耳']) {
      expect(labelSet.has(required)).toBe(true);
    }

    const demoPreset = DEMO_PRESETS.find((p) => p.id === 'standard_bulgarian_split_squat')!;
    const frames = demoPreset.generateFrames();
    const specs = buildJointLabelSpecs({
      frame: frames[0],
      width: 390,
      height: 520,
      criticalSet: new Set([LandmarkIndex.RIGHT_KNEE, LandmarkIndex.RIGHT_HIP]),
      activeSide: 'right',
    });

    const renderedLabels = new Set(specs.map((s) => s.label));
    expect(renderedLabels.has('肩')).toBe(true);
    expect(renderedLabels.has('髖')).toBe(true);
    expect(renderedLabels.has('膝')).toBe(true);
    expect(renderedLabels.has('踝')).toBe(true);
  });

  it('covers all 12 exercises in Traditional Chinese UI metadata and preserves exact disclaimer copy', () => {
    expect(Object.keys(EXERCISE_METADATA)).toHaveLength(12);
    for (const rule of ALL_EXERCISE_RULES) {
      const meta = EXERCISE_METADATA[rule.id];
      expect(meta).toBeDefined();
      expect(meta.nameZh).toBe(rule.nameZh);
      expect(meta.viewHintZh.length).toBeGreaterThan(0);
    }
    expect(DISCLAIMER_TEXT_ZH).toBe('僅供訓練參考，不能取代專業教練或醫療建議。');
  });

  it('runs standard Bulgarian Split Squat demo end-to-end through LiveAnalysisSession into high-scoring report', () => {
    const preset = DEMO_PRESETS.find((p) => p.id === 'standard_bulgarian_split_squat')!;
    const frames = preset.generateFrames();
    const session = new LiveAnalysisSession(preset.exerciseId);

    let lastSnap = session.getSnapshot();
    for (const frame of frames) {
      lastSnap = session.pushFrame(frame);
    }

    expect(lastSnap.repCount).toBe(3);
    expect(lastSnap.latestRep?.reliable).toBe(true);
    expect(lastSnap.latestRep?.score!).toBeGreaterThanOrEqual(90);

    const report = session.finalize();
    expect(report.reliable).toBe(true);
    expect(report.totalReps).toBe(3);
    expect(report.overallScore!).toBeGreaterThanOrEqual(90);
    expect(report.consistencyScore!).toBeGreaterThanOrEqual(80);
  });

  it('runs low-confidence occlusion demo and rejects without fabricating scores', () => {
    const preset = DEMO_PRESETS.find((p) => p.id === 'low_confidence_occlusion')!;
    const frames = preset.generateFrames();
    const session = new LiveAnalysisSession(preset.exerciseId);

    let sawUnreliableLive = false;
    for (const frame of frames) {
      const snap = session.pushFrame(frame);
      if (snap.liveReliability && !snap.liveReliability.reliable) {
        sawUnreliableLive = true;
      }
    }

    expect(sawUnreliableLive).toBe(true);

    const report = session.finalize();
    expect(report.reliable).toBe(false);
    expect(report.overallScore).toBeNull();
    expect(report.consistencyScore).toBeNull();
    expect(report.unreliableReasons.length).toBeGreaterThan(0);
  });

  it('runs compensation Lat Pulldown demo and flags shrugging / asymmetry issues in final report', () => {
    const preset = DEMO_PRESETS.find((p) => p.id === 'compensation_lat_pulldown')!;
    const frames = preset.generateFrames();
    const session = new LiveAnalysisSession(preset.exerciseId);

    for (const frame of frames) {
      session.pushFrame(frame);
    }

    const report = session.finalize();
    expect(report.reliable).toBe(true);
    expect(report.totalReps).toBe(3);
    expect(report.overallScore!).toBeLessThan(95);
    expect(report.topIssues.some((i) => i.code === 'LAT_PULLDOWN_SHRUG')).toBe(true);
    expect(report.nextTrainingAdvice.length).toBeGreaterThan(0);
  });

  it('resolves local MediaPipe asset URLs safely without throwing on about:srcdoc or proxy paths', () => {
    const srcdocUrls = getCandidateAssetUrls(
      'mediapipe/wasm',
      'https://cdn.example.com/wasm',
      {
        baseURI: 'about:srcdoc',
        locationHref: 'about:srcdoc',
        locationOrigin: 'null',
        moduleUrl: 'https://preview.example.com/proxy/5173/src/vision/poseLandmarker.ts',
      },
    );
    expect(srcdocUrls[0]).toBe('https://preview.example.com/proxy/5173/mediapipe/wasm');
    expect(srcdocUrls).toContain('https://cdn.example.com/wasm');

    const proxyUrls = getCandidateAssetUrls(
      'mediapipe/pose_landmarker_lite.task',
      'https://cdn.example.com/model.task',
      {
        baseURI: 'https://preview.example.com/proxy/5173/',
        locationHref: 'https://preview.example.com/proxy/5173/',
        locationOrigin: 'https://preview.example.com',
        moduleUrl: 'https://preview.example.com/proxy/5173/src/vision/poseLandmarker.ts',
      },
    );
    expect(proxyUrls[0]).toBe(
      'https://preview.example.com/proxy/5173/mediapipe/pose_landmarker_lite.task',
    );
  });

  it('translates WebAssembly CSP errors into a clear Traditional Chinese message', () => {
    const cspErr = new Error(
      "WebAssembly.compile(): Compiling or instantiating WebAssembly module violates the following Content Security Policy directive because 'unsafe-eval' is not an allowed source",
    );
    const msg = describeUnknownError(cspErr);
    expect(msg).toContain('CSP');
    expect(msg).toContain('WebAssembly');
    expect(msg).toContain('載入範例測試');
  });
});
