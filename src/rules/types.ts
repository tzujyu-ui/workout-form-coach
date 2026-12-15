import type { RepCounterConfig } from '../core/repCounter.ts';
import type {
  ExerciseId,
  ReliabilityConfig,
  ReliabilityResult,
  RepEvaluation,
  RepSegment,
} from '../types/analysis.ts';
import type { BodySide, CameraView, PoseFrame } from '../types/pose.ts';

export interface PoseBaseline {
  activeSide: BodySide;
  facingDirX: 1 | -1;
  detectedView: CameraView;
  bilateralVisible: boolean;
  initialTorsoSagittalDeg: number | null;
  initialTorsoLateralDeg: number | null;
  initialTorsoDepthDeg: number | null;
  initialEarShoulderGapLeft: number | null;
  initialEarShoulderGapRight: number | null;
  initialUpperArmSagittalDeg: number | null;
}

export interface RepEvaluationContext {
  rep: RepSegment;
  baseline: PoseBaseline;
  reliability: ReliabilityResult;
  setAvgTotalMs: number | null;
}

export interface ExerciseRule {
  readonly id: ExerciseId;
  readonly nameZh: string;
  readonly recommendedViews: readonly CameraView[];
  readonly bilateral: boolean;
  readonly repConfig: RepCounterConfig;
  readonly reliabilityConfig: ReliabilityConfig;
  /**
   * Optional exercise-specific active side detector (e.g., for unilateral exercises
   * viewed from the front/back where both arms are visible but only one moves).
   */
  detectActiveSide?: (frames: readonly PoseFrame[], defaultSide: BodySide) => BodySide;
  /**
   * Extracts the primary 1D signal (typically a 3D joint angle in degrees) driving the RepCounter.
   */
  extractPrimarySignal: (frame: PoseFrame, activeSide: BodySide) => number | null;
  /**
   * Evaluates a single completed rep across ROM, symmetry, compensation, and tempo.
   */
  evaluateRep: (context: RepEvaluationContext) => RepEvaluation;
}
