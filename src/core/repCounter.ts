import type {
  FirstPhase,
  RejectedRep,
  RepDirection,
  RepSegment,
  RepState,
  RepTempo,
} from '../types/analysis.ts';
import type { PoseFrame } from '../types/pose.ts';

export interface RepCounterConfig {
  direction: RepDirection;
  /** Whether moving from IDLE -> PEAK is the eccentric or concentric phase. */
  firstPhase: FirstPhase;
  /** Threshold to transition from IDLE -> MOVING_TO_PEAK. */
  startThreshold: number;
  /** Threshold to return to IDLE / COMPLETE (forms hysteresis band with startThreshold). */
  returnThreshold: number;
  /** Threshold that must be reached to enter PEAK (prevents half-reps from counting). */
  peakThreshold: number;
  /** Threshold to transition from PEAK -> RETURNING (forms hysteresis band with peakThreshold). */
  peakExitThreshold: number;
  /** Minimum total rep duration in milliseconds. Defaults to 800 ms. */
  minRepDurationMs?: number;
  /** Optional minimum dwell/moving lookback cap in ms. Defaults to 300 ms. */
  maxOnsetLookbackMs?: number;
}

export interface RepCounterSnapshot {
  state: RepState;
  completedReps: RepSegment[];
  rejectedReps: RejectedRep[];
}

const DEFAULT_MIN_REP_DURATION_MS = 800;
const DEFAULT_MAX_ONSET_LOOKBACK_MS = 300;

/**
 * Dual-threshold hysteresis state machine for rep counting.
 * All phase durations and tempo metrics are computed strictly from real frame timestamps (ms).
 */
export class RepCounter {
  private readonly config: Required<RepCounterConfig>;
  private state: RepState = 'IDLE';

  private frames: PoseFrame[] = [];
  private completedReps: RepSegment[] = [];
  private rejectedReps: RejectedRep[] = [];

  private lastRestFrameIndex: number | null = null;
  private currentStartFrameIndex = 0;
  private currentPeakFrameIndex = 0;
  private currentPeakValue = 0;
  private currentStartValue = 0;

  constructor(config: RepCounterConfig) {
    this.validateConfig(config);
    this.config = {
      ...config,
      minRepDurationMs: config.minRepDurationMs ?? DEFAULT_MIN_REP_DURATION_MS,
      maxOnsetLookbackMs: config.maxOnsetLookbackMs ?? DEFAULT_MAX_ONSET_LOOKBACK_MS,
    };
  }

  private validateConfig(cfg: RepCounterConfig): void {
    if (cfg.direction === 'decrease_to_peak') {
      if (cfg.returnThreshold < cfg.startThreshold) {
        throw new Error(
          'Invalid decrease_to_peak hysteresis: returnThreshold must be >= startThreshold',
        );
      }
      if (cfg.peakExitThreshold < cfg.peakThreshold) {
        throw new Error(
          'Invalid decrease_to_peak hysteresis: peakExitThreshold must be >= peakThreshold',
        );
      }
      if (cfg.startThreshold <= cfg.peakThreshold) {
        throw new Error(
          'Invalid decrease_to_peak config: startThreshold must be > peakThreshold',
        );
      }
    } else {
      if (cfg.returnThreshold > cfg.startThreshold) {
        throw new Error(
          'Invalid increase_to_peak hysteresis: returnThreshold must be <= startThreshold',
        );
      }
      if (cfg.peakExitThreshold > cfg.peakThreshold) {
        throw new Error(
          'Invalid increase_to_peak hysteresis: peakExitThreshold must be <= peakThreshold',
        );
      }
      if (cfg.startThreshold >= cfg.peakThreshold) {
        throw new Error(
          'Invalid increase_to_peak config: startThreshold must be < peakThreshold',
        );
      }
    }
  }

  private isInRestZone(value: number): boolean {
    return this.config.direction === 'decrease_to_peak'
      ? value >= this.config.returnThreshold
      : value <= this.config.returnThreshold;
  }

  private hasCrossedStart(value: number): boolean {
    return this.config.direction === 'decrease_to_peak'
      ? value <= this.config.startThreshold
      : value >= this.config.startThreshold;
  }

  private hasReachedPeak(value: number): boolean {
    return this.config.direction === 'decrease_to_peak'
      ? value <= this.config.peakThreshold
      : value >= this.config.peakThreshold;
  }

  private hasExitedPeak(value: number): boolean {
    return this.config.direction === 'decrease_to_peak'
      ? value >= this.config.peakExitThreshold
      : value <= this.config.peakExitThreshold;
  }

  private isDeeperPeak(candidate: number, current: number): boolean {
    return this.config.direction === 'decrease_to_peak'
      ? candidate < current
      : candidate > current;
  }

  /**
   * Feeds a single frame with its extracted primary motion metric (e.g., joint angle in degrees).
   * Returns the newly completed RepSegment if this frame completed a valid rep, otherwise null.
   */
  update(frame: PoseFrame, signalValue: number | null): RepSegment | null {
    const frameIndex = this.frames.length;
    this.frames.push(frame);

    if (signalValue === null || !Number.isFinite(signalValue)) {
      return null;
    }

    if (this.state === 'IDLE') {
      if (this.isInRestZone(signalValue)) {
        this.lastRestFrameIndex = frameIndex;
      }

      if (this.hasCrossedStart(signalValue)) {
        let startIdx = frameIndex;
        if (this.lastRestFrameIndex !== null) {
          const dt = frame.timestampMs - this.frames[this.lastRestFrameIndex].timestampMs;
          if (dt >= 0 && dt <= this.config.maxOnsetLookbackMs) {
            startIdx = this.lastRestFrameIndex;
          }
        }
        this.state = 'MOVING_TO_PEAK';
        this.currentStartFrameIndex = startIdx;
        this.currentStartValue = signalValue;
        this.currentPeakFrameIndex = frameIndex;
        this.currentPeakValue = signalValue;

        if (this.hasReachedPeak(signalValue)) {
          this.state = 'PEAK';
        }
      }
      return null;
    }

    if (this.state === 'MOVING_TO_PEAK') {
      if (this.isDeeperPeak(signalValue, this.currentPeakValue)) {
        this.currentPeakValue = signalValue;
        this.currentPeakFrameIndex = frameIndex;
      }

      if (this.hasReachedPeak(signalValue)) {
        this.state = 'PEAK';
        return null;
      }

      // Returned to rest without ever reaching peak threshold -> half-rep, do not count.
      if (this.isInRestZone(signalValue)) {
        const startTimeMs = this.frames[this.currentStartFrameIndex].timestampMs;
        this.rejectedReps.push({
          reason: 'HALF_REP',
          startTimeMs,
          endTimeMs: frame.timestampMs,
          durationMs: Math.max(0, frame.timestampMs - startTimeMs),
          peakValue: this.currentPeakValue,
        });
        this.state = 'IDLE';
        this.lastRestFrameIndex = frameIndex;
      }
      return null;
    }

    if (this.state === 'PEAK') {
      if (this.isDeeperPeak(signalValue, this.currentPeakValue)) {
        this.currentPeakValue = signalValue;
        this.currentPeakFrameIndex = frameIndex;
      }

      if (this.hasExitedPeak(signalValue)) {
        this.state = 'RETURNING';
        // Handle large step where frame jumps directly into rest zone
        if (this.isInRestZone(signalValue)) {
          return this.finalizeRep(frameIndex, signalValue);
        }
      }
      return null;
    }

    if (this.state === 'RETURNING') {
      // If user dips back into peak zone without completing return, stay in the same rep.
      if (this.hasReachedPeak(signalValue)) {
        this.state = 'PEAK';
        if (this.isDeeperPeak(signalValue, this.currentPeakValue)) {
          this.currentPeakValue = signalValue;
          this.currentPeakFrameIndex = frameIndex;
        }
        return null;
      }

      if (this.isInRestZone(signalValue)) {
        return this.finalizeRep(frameIndex, signalValue);
      }
      return null;
    }

    return null;
  }

  private finalizeRep(endFrameIndex: number, endValue: number): RepSegment | null {
    const startFrame = this.frames[this.currentStartFrameIndex];
    const peakFrame = this.frames[this.currentPeakFrameIndex];
    const endFrame = this.frames[endFrameIndex];

    const startTimeMs = startFrame.timestampMs;
    const peakTimeMs = peakFrame.timestampMs;
    const endTimeMs = endFrame.timestampMs;
    const totalMs = Math.max(0, endTimeMs - startTimeMs);

    this.state = 'IDLE';
    this.lastRestFrameIndex = endFrameIndex;

    if (totalMs < this.config.minRepDurationMs) {
      this.rejectedReps.push({
        reason: 'TOO_SHORT',
        startTimeMs,
        endTimeMs,
        durationMs: totalMs,
        peakValue: this.currentPeakValue,
      });
      return null;
    }

    const firstPhaseMs = Math.max(0, peakTimeMs - startTimeMs);
    const secondPhaseMs = Math.max(0, endTimeMs - peakTimeMs);

    const eccentricMs = this.config.firstPhase === 'eccentric' ? firstPhaseMs : secondPhaseMs;
    const concentricMs = this.config.firstPhase === 'concentric' ? firstPhaseMs : secondPhaseMs;

    const tempo: RepTempo = {
      eccentricMs,
      concentricMs,
      totalMs,
      eccentricToConcentricRatio:
        concentricMs > 0 ? Number((eccentricMs / concentricMs).toFixed(2)) : null,
    };

    const segment: RepSegment = {
      repIndex: this.completedReps.length + 1,
      startFrameIndex: this.currentStartFrameIndex,
      peakFrameIndex: this.currentPeakFrameIndex,
      endFrameIndex,
      startTimeMs,
      peakTimeMs,
      endTimeMs,
      startValue: this.currentStartValue,
      peakValue: this.currentPeakValue,
      endValue,
      tempo,
      frames: this.frames.slice(this.currentStartFrameIndex, endFrameIndex + 1),
    };

    this.completedReps.push(segment);
    return segment;
  }

  getState(): RepState {
    return this.state;
  }

  getSnapshot(): RepCounterSnapshot {
    return {
      state: this.state,
      completedReps: [...this.completedReps],
      rejectedReps: [...this.rejectedReps],
    };
  }

  reset(): void {
    this.state = 'IDLE';
    this.frames = [];
    this.completedReps = [];
    this.rejectedReps = [];
    this.lastRestFrameIndex = null;
    this.currentStartFrameIndex = 0;
    this.currentPeakFrameIndex = 0;
    this.currentPeakValue = 0;
    this.currentStartValue = 0;
  }
}

/**
 * Convenience batch processor for counting reps over a full sequence of pose frames.
 */
export function countReps(
  frames: readonly PoseFrame[],
  signalExtractor: (frame: PoseFrame) => number | null,
  config: RepCounterConfig,
): RepCounterSnapshot {
  const counter = new RepCounter(config);
  for (const frame of frames) {
    counter.update(frame, signalExtractor(frame));
  }
  return counter.getSnapshot();
}
