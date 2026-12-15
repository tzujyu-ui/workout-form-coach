import type {
  CriticalLandmarkSet,
  ReliabilityConfig,
  ReliabilityReasonCode,
  ReliabilityResult,
} from '../types/analysis.ts';
import type { BodySide, LandmarkId, PoseFrame } from '../types/pose.ts';
import { detectCameraViewSequence } from './geometry.ts';

const DEFAULT_MIN_AVG_VISIBILITY = 0.6;
const DEFAULT_MAX_CONSECUTIVE_OCCLUSION_RATIO = 0.3;
const DEFAULT_POINT_VISIBILITY_THRESHOLD = 0.5;
const DEFAULT_MIN_FRAMES = 5;

const REASON_MESSAGES: Record<ReliabilityReasonCode, string> = {
  LOW_CONFIDENCE: '骨架信心過低，請確保光線充足且身體完整入鏡',
  OCCLUDED_KEYPOINTS: '關鍵關節被遮擋，請避免器材或肢體遮住偵測點',
  INVALID_CAMERA_VIEW: '拍攝角度不佳，請調整機位至建議拍攝視角',
  INSUFFICIENT_FRAMES: '有效影格數量不足，無法進行可靠分析',
};

/**
 * Resolves the concrete list of critical landmark indices given camera/active side.
 */
export function resolveCriticalLandmarks(
  set: CriticalLandmarkSet,
  activeSide: BodySide,
): LandmarkId[] {
  const ids = new Set<LandmarkId>();
  if (set.bilateral) {
    for (const id of set.bilateral) ids.add(id);
  }
  const sideList = activeSide === 'left' ? set.left : set.right;
  if (sideList) {
    for (const id of sideList) ids.add(id);
  }
  return Array.from(ids);
}

/**
 * Evaluates whether a pose frame sequence meets confidence, occlusion, and camera-view
 * requirements for a specific exercise.
 * When `reliable` is false, downstream rules MUST return `score: null` and never fabricate scores.
 */
export function evaluateReliability(
  frames: readonly PoseFrame[],
  config: ReliabilityConfig,
  overrideSide?: BodySide,
): ReliabilityResult {
  const minAvgVisibility = config.minAvgVisibility ?? DEFAULT_MIN_AVG_VISIBILITY;
  const maxOcclusionRatio =
    config.maxConsecutiveOcclusionRatio ?? DEFAULT_MAX_CONSECUTIVE_OCCLUSION_RATIO;
  const pointThreshold =
    config.pointVisibilityThreshold ?? DEFAULT_POINT_VISIBILITY_THRESHOLD;
  const minFrames = config.minFrames ?? DEFAULT_MIN_FRAMES;

  if (frames.length < minFrames) {
    const viewInfo = detectCameraViewSequence(frames);
    return {
      reliable: false,
      reasons: ['INSUFFICIENT_FRAMES'],
      messages: [REASON_MESSAGES.INSUFFICIENT_FRAMES],
      metrics: {
        avgVisibility: 0,
        maxConsecutiveOcclusionRatio: 1,
        detectedView: viewInfo.view,
        activeSide: overrideSide ?? viewInfo.activeSide,
        frameCount: frames.length,
        bilateralVisible: false,
      },
    };
  }

  const viewInfo = detectCameraViewSequence(frames);
  const activeSide = overrideSide ?? viewInfo.activeSide;
  const criticalIds = resolveCriticalLandmarks(config.criticalLandmarks, activeSide);

  let visibilitySum = 0;
  let visibilityCount = 0;
  let maxConsecutiveOcclusion = 0;

  for (const landmarkId of criticalIds) {
    let currentRun = 0;
    let longestRun = 0;

    for (const frame of frames) {
      const lm = frame.worldLandmarks[landmarkId];
      const vis = lm && Number.isFinite(lm.visibility) ? lm.visibility : 0;
      visibilitySum += vis;
      visibilityCount++;

      if (vis < pointThreshold) {
        currentRun++;
        if (currentRun > longestRun) {
          longestRun = currentRun;
        }
      } else {
        currentRun = 0;
      }
    }

    const ratio = longestRun / frames.length;
    if (ratio > maxConsecutiveOcclusion) {
      maxConsecutiveOcclusion = ratio;
    }
  }

  const avgVisibility = visibilityCount > 0 ? visibilitySum / visibilityCount : 0;
  const reasons: ReliabilityReasonCode[] = [];
  const messages: string[] = [];

  if (avgVisibility < minAvgVisibility) {
    reasons.push('LOW_CONFIDENCE');
    messages.push(REASON_MESSAGES.LOW_CONFIDENCE);
  }

  if (maxConsecutiveOcclusion > maxOcclusionRatio) {
    reasons.push('OCCLUDED_KEYPOINTS');
    messages.push(REASON_MESSAGES.OCCLUDED_KEYPOINTS);
  }

  if (!config.allowedViews.includes(viewInfo.view)) {
    reasons.push('INVALID_CAMERA_VIEW');
    messages.push(REASON_MESSAGES.INVALID_CAMERA_VIEW);
  }

  return {
    reliable: reasons.length === 0,
    reasons,
    messages,
    metrics: {
      avgVisibility: Number(avgVisibility.toFixed(3)),
      maxConsecutiveOcclusionRatio: Number(maxConsecutiveOcclusion.toFixed(3)),
      detectedView: viewInfo.view,
      activeSide,
      frameCount: frames.length,
      bilateralVisible: viewInfo.bilateralVisible,
    },
  };
}
