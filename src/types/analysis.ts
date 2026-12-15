import type { BodySide, CameraView, LandmarkId, PoseFrame } from './pose.ts';

export type ExerciseId =
  | 'lat_pulldown'
  | 'incline_db_row_30'
  | 'reverse_fly'
  | 'incline_db_curl_45'
  | 'standing_hammer_curl'
  | 'bulgarian_split_squat'
  | 'db_rdl'
  | 'overhead_press'
  | 'cable_face_pull'
  | 'seated_close_grip_row'
  | 'single_arm_cable_lateral_raise'
  | 'incline_db_press_30';

export type RepDirection = 'decrease_to_peak' | 'increase_to_peak';
export type FirstPhase = 'eccentric' | 'concentric';

export type RepState = 'IDLE' | 'MOVING_TO_PEAK' | 'PEAK' | 'RETURNING' | 'COMPLETED';

export interface RepTempo {
  eccentricMs: number;
  concentricMs: number;
  totalMs: number;
  eccentricToConcentricRatio: number | null;
}

export interface RepSegment {
  repIndex: number;
  startFrameIndex: number;
  peakFrameIndex: number;
  endFrameIndex: number;
  startTimeMs: number;
  peakTimeMs: number;
  endTimeMs: number;
  startValue: number;
  peakValue: number;
  endValue: number;
  tempo: RepTempo;
  frames: PoseFrame[];
}

export interface RejectedRep {
  reason: 'TOO_SHORT' | 'HALF_REP';
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
  peakValue: number;
}

export type ReliabilityReasonCode =
  | 'LOW_CONFIDENCE'
  | 'OCCLUDED_KEYPOINTS'
  | 'INVALID_CAMERA_VIEW'
  | 'INSUFFICIENT_FRAMES';

export interface ReliabilityMetrics {
  avgVisibility: number;
  maxConsecutiveOcclusionRatio: number;
  detectedView: CameraView;
  activeSide: BodySide;
  frameCount: number;
  bilateralVisible: boolean;
}

export interface ReliabilityResult {
  reliable: boolean;
  reasons: ReliabilityReasonCode[];
  messages: string[];
  metrics: ReliabilityMetrics;
}

export interface CriticalLandmarkSet {
  /** Landmarks required regardless of camera side (e.g., both shoulders/hips for frontal exercises). */
  bilateral?: LandmarkId[];
  /** Left-side landmarks used when viewing from left side or lifting left arm/leg. */
  left?: LandmarkId[];
  /** Right-side landmarks used when viewing from right side or lifting right arm/leg. */
  right?: LandmarkId[];
}

export interface ReliabilityConfig {
  criticalLandmarks: CriticalLandmarkSet;
  allowedViews: CameraView[];
  /** Minimum average visibility across critical landmarks. Defaults to 0.6. */
  minAvgVisibility?: number;
  /** Maximum consecutive occluded frame ratio (0..1). Defaults to 0.3 (30%). */
  maxConsecutiveOcclusionRatio?: number;
  /** Per-landmark visibility threshold below which a point is considered occluded. Defaults to 0.5. */
  pointVisibilityThreshold?: number;
  /** Minimum frames required to evaluate reliability. Defaults to 5. */
  minFrames?: number;
}

export type Severity = 'high' | 'medium' | 'low';

export type DimensionKey = 'rom' | 'symmetry' | 'compensation' | 'tempo';

export interface FormIssue {
  code: string;
  dimension: DimensionKey;
  severity: Severity;
  penalty: number;
  messageZh: string;
  detail?: string;
}

export interface DimensionEvaluation {
  status: 'evaluated' | 'na';
  /** 0-100 dimension score, or null if N/A or unreliable. */
  score: number | null;
  /** Effective weight applied in overall score calculation (0 when N/A). */
  weight: number;
  reasonZh?: string;
  issues: FormIssue[];
}

export interface RepEvaluation {
  repIndex: number;
  reliable: boolean;
  /** 0-100 overall rep score, strictly null when unreliable. */
  score: number | null;
  /** Single highest-priority Traditional Chinese coaching cue. */
  primaryCue: string;
  dimensions: Record<DimensionKey, DimensionEvaluation>;
  issues: FormIssue[];
  tempo: RepTempo;
  reliability: ReliabilityResult;
  metrics: Record<string, number | null>;
}

export interface TopIssueSummary {
  code: string;
  dimension: DimensionKey;
  messageZh: string;
  count: number;
  maxSeverity: Severity;
  avgPenalty: number;
}

export interface SetReport {
  exerciseId: ExerciseId;
  exerciseNameZh: string;
  reliable: boolean;
  unreliableReasons: string[];
  /** 0-100 average score across reliable reps, strictly null when unreliable. */
  overallScore: number | null;
  totalReps: number;
  reliableReps: number;
  repScores: Array<{
    repIndex: number;
    score: number | null;
    reliable: boolean;
    primaryCue: string;
    tempo: RepTempo;
    dimensions: Record<DimensionKey, DimensionEvaluation>;
    issues: FormIssue[];
  }>;
  /** 0-100 consistency across reps (score + tempo stability), null when unreliable. */
  consistencyScore: number | null;
  averageTempo: {
    eccentricMs: number;
    concentricMs: number;
    totalMs: number;
  } | null;
  topIssues: TopIssueSummary[];
  nextTrainingAdvice: string[];
  setReliability: ReliabilityResult;
}
