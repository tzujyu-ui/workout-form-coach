import { getExerciseRule } from '../rules/index.ts';
import { computePoseBaseline } from '../rules/helpers.ts';
import type {
  ExerciseId,
  RejectedRep,
  RepEvaluation,
  RepSegment,
  SetReport,
} from '../types/analysis.ts';
import type { BodySide, PoseFrame } from '../types/pose.ts';
import {
  detectCameraViewSequence,
  mean,
  PoseLandmarkSmoother,
  type PoseSmootherOptions,
} from './geometry.ts';
import { evaluateReliability } from './reliability.ts';
import { countReps } from './repCounter.ts';
import { buildSetReport } from './report.ts';

export interface AnalyzeSetOptions {
  smoother?: PoseSmootherOptions;
  activeSideOverride?: BodySide;
}

export interface AnalyzeSetResult {
  report: SetReport;
  repEvaluations: RepEvaluation[];
  completedReps: RepSegment[];
  rejectedReps: RejectedRep[];
}

/**
 * End-to-end analysis pipeline for a recorded exercise set:
 * 1. Smooth 3D landmarks (One Euro / EMA)
 * 2. Detect camera view & working side
 * 3. Run set-level reliability gate (never fabricate scores if unreliable)
 * 4. Segment reps via dual-threshold hysteresis state machine
 * 5. Evaluate each rep with per-rep reliability check + exercise-specific rule
 * 6. Aggregate into SetReport
 */
export function analyzeSet(
  exerciseId: ExerciseId,
  rawFrames: readonly PoseFrame[],
  options: AnalyzeSetOptions = {},
): AnalyzeSetResult {
  const rule = getExerciseRule(exerciseId);
  const smoother = new PoseLandmarkSmoother(options.smoother ?? { mode: 'one_euro' });
  const frames = smoother.smoothSequence(rawFrames);

  const initialView = detectCameraViewSequence(frames);
  const activeSide =
    options.activeSideOverride ??
    (rule.detectActiveSide
      ? rule.detectActiveSide(frames, initialView.activeSide)
      : initialView.activeSide);

  const setReliability = evaluateReliability(frames, rule.reliabilityConfig, activeSide);

  if (!setReliability.reliable) {
    const report = buildSetReport({
      exerciseId,
      exerciseNameZh: rule.nameZh,
      setReliability,
      repEvaluations: [],
    });
    return {
      report,
      repEvaluations: [],
      completedReps: [],
      rejectedReps: [],
    };
  }

  const repSnapshot = countReps(
    frames,
    (frame) => rule.extractPrimarySignal(frame, activeSide),
    rule.repConfig,
  );

  const baseline = computePoseBaseline(frames, setReliability);
  const setAvgTotalMs =
    repSnapshot.completedReps.length >= 2
      ? mean(repSnapshot.completedReps.map((r) => r.tempo.totalMs))
      : null;

  const repReliabilityConfig = {
    ...rule.reliabilityConfig,
    minFrames: Math.min(3, rule.reliabilityConfig.minFrames ?? 5),
  };

  const repEvaluations = repSnapshot.completedReps.map((rep) => {
    const repReliability = evaluateReliability(rep.frames, repReliabilityConfig, activeSide);
    return rule.evaluateRep({
      rep,
      baseline,
      reliability: repReliability,
      setAvgTotalMs,
    });
  });

  const report = buildSetReport({
    exerciseId,
    exerciseNameZh: rule.nameZh,
    setReliability,
    repEvaluations,
  });

  return {
    report,
    repEvaluations,
    completedReps: repSnapshot.completedReps,
    rejectedReps: repSnapshot.rejectedReps,
  };
}
