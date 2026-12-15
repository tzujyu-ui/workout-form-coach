import { getExerciseRule } from '../rules/index.ts';
import { computePoseBaseline } from '../rules/helpers.ts';
import type { ExerciseRule, PoseBaseline } from '../rules/types.ts';
import type {
  ExerciseId,
  ReliabilityResult,
  RepEvaluation,
  SetReport,
} from '../types/analysis.ts';
import type { BodySide, PoseFrame } from '../types/pose.ts';
import { analyzeSet } from './analyzer.ts';
import {
  detectCameraViewSequence,
  mean,
  PoseLandmarkSmoother,
  type PoseSmootherOptions,
} from './geometry.ts';
import { evaluateReliability } from './reliability.ts';
import { RepCounter } from './repCounter.ts';

export interface LiveSessionSnapshot {
  exerciseId: ExerciseId;
  frameCount: number;
  repCount: number;
  activeSide: BodySide;
  liveReliability: ReliabilityResult | null;
  latestRep: RepEvaluation | null;
  repEvaluations: RepEvaluation[];
  currentSignal: number | null;
}

/**
 * Streaming real-time analysis session used by both live MediaPipe video analysis
 * and the built-in demo simulator.
 *
 * Guarantees consistency: `finalize()` invokes `analyzeSet` on all accumulated frames
 * so the final report matches the Phase 1 batch engine identically.
 */
export class LiveAnalysisSession {
  private readonly exerciseId: ExerciseId;
  private readonly rule: ExerciseRule;
  private readonly smootherOptions: PoseSmootherOptions;
  private readonly smoother: PoseLandmarkSmoother;
  private readonly counter: RepCounter;

  private rawFrames: PoseFrame[] = [];
  private smoothedFrames: PoseFrame[] = [];
  private repEvaluations: RepEvaluation[] = [];
  private activeSide: BodySide = 'right';
  private baseline: PoseBaseline | null = null;
  private liveReliability: ReliabilityResult | null = null;
  private latestRep: RepEvaluation | null = null;
  private currentSignal: number | null = null;

  constructor(exerciseId: ExerciseId, smootherOptions: PoseSmootherOptions = { mode: 'one_euro' }) {
    this.exerciseId = exerciseId;
    this.rule = getExerciseRule(exerciseId);
    this.smootherOptions = smootherOptions;
    this.smoother = new PoseLandmarkSmoother(smootherOptions);
    this.counter = new RepCounter(this.rule.repConfig);
  }

  /**
   * Pushes a single frame (with real timestampMs = video.currentTime * 1000) and returns
   * the updated live UI snapshot.
   */
  pushFrame(rawFrame: PoseFrame): LiveSessionSnapshot {
    this.rawFrames.push(rawFrame);
    const smoothed = this.smoother.smoothFrame(rawFrame);
    this.smoothedFrames.push(smoothed);

    // Determine active side & baseline early, and update active side before first rep if needed
    const windowFrames = this.smoothedFrames.slice(-24);
    if (this.smoothedFrames.length <= 15 || this.repEvaluations.length === 0) {
      const viewInfo = detectCameraViewSequence(windowFrames);
      this.activeSide = this.rule.detectActiveSide
        ? this.rule.detectActiveSide(this.smoothedFrames, viewInfo.activeSide)
        : viewInfo.activeSide;
    }

    // Evaluate rolling live reliability (once we have >= 5 frames)
    if (this.smoothedFrames.length >= 5) {
      this.liveReliability = evaluateReliability(
        windowFrames,
        this.rule.reliabilityConfig,
        this.activeSide,
      );
      if (this.baseline === null) {
        this.baseline = computePoseBaseline(
          this.smoothedFrames.slice(0, Math.min(5, this.smoothedFrames.length)),
          this.liveReliability,
        );
      }
    }

    const signal = this.rule.extractPrimarySignal(smoothed, this.activeSide);
    this.currentSignal = signal;

    const completedRep = this.counter.update(smoothed, signal);
    if (completedRep) {
      const repReliability = evaluateReliability(
        completedRep.frames,
        {
          ...this.rule.reliabilityConfig,
          minFrames: Math.min(3, this.rule.reliabilityConfig.minFrames ?? 5),
        },
        this.activeSide,
      );

      const base =
        this.baseline ?? computePoseBaseline(this.smoothedFrames.slice(0, 5), repReliability);

      const allTotals = [...this.repEvaluations.map((r) => r.tempo.totalMs), completedRep.tempo.totalMs];
      const setAvgTotalMs = allTotals.length >= 2 ? mean(allTotals) : null;

      const evalResult = this.rule.evaluateRep({
        rep: completedRep,
        baseline: base,
        reliability: repReliability,
        setAvgTotalMs,
      });

      this.repEvaluations.push(evalResult);
      this.latestRep = evalResult;
    }

    return this.getSnapshot();
  }

  getSnapshot(): LiveSessionSnapshot {
    return {
      exerciseId: this.exerciseId,
      frameCount: this.rawFrames.length,
      repCount: this.repEvaluations.length,
      activeSide: this.activeSide,
      liveReliability: this.liveReliability,
      latestRep: this.latestRep,
      repEvaluations: [...this.repEvaluations],
      currentSignal: this.currentSignal,
    };
  }

  /**
   * Produces the definitive SetReport by running the Phase 1 full-set pipeline over
   * all captured raw frames (guaranteeing zero discrepancy between live & final evaluation).
   */
  finalize(): SetReport {
    const { report } = analyzeSet(this.exerciseId, this.rawFrames, {
      smoother: this.smootherOptions,
    });
    return report;
  }

  getRawFrames(): readonly PoseFrame[] {
    return this.rawFrames;
  }
}
