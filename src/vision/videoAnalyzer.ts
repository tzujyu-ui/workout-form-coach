import { LiveAnalysisSession, type LiveSessionSnapshot } from '../core/liveSession.ts';
import type { ExerciseId, SetReport } from '../types/analysis.ts';
import type { PoseFrame } from '../types/pose.ts';
import {
  convertMediaPipeResultToPoseFrame,
  describeUnknownError,
  getPoseLandmarker,
} from './poseLandmarker.ts';

export const MAX_INFERENCE_WIDTH_PX = 640;
export const DEFAULT_TARGET_FPS = 18; // Within 15-20 fps mobile-friendly target

export interface InferenceDimensions {
  width: number;
  height: number;
  scale: number;
}

/**
 * Scales video frame dimensions down so width never exceeds maxWidth (default 640px),
 * preserving aspect ratio and even dimensions for mobile browser inference performance.
 */
export function calculateInferenceDimensions(
  videoWidth: number,
  videoHeight: number,
  maxWidth = MAX_INFERENCE_WIDTH_PX,
): InferenceDimensions {
  if (videoWidth <= 0 || videoHeight <= 0) {
    return { width: maxWidth, height: Math.round((maxWidth * 9) / 16), scale: 1 };
  }
  const scale = Math.min(1, maxWidth / videoWidth);
  const width = Math.max(2, Math.round((videoWidth * scale) / 2) * 2);
  const height = Math.max(2, Math.round((videoHeight * scale) / 2) * 2);
  return { width, height, scale };
}

export type VideoAnalyzerStatus =
  | 'loading_model'
  | 'needs_play'
  | 'analyzing'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface VideoAnalysisCallbacks {
  onStatusChange?: (status: VideoAnalyzerStatus) => void;
  onFrameAnalyzed?: (payload: {
    frame: PoseFrame | null;
    snapshot: LiveSessionSnapshot;
    currentTimeSec: number;
    durationSec: number;
    progress: number;
  }) => void;
  onComplete?: (report: SetReport) => void;
  onError?: (errorMessageZh: string) => void;
}

export interface VideoAnalyzerController {
  cancel: () => void;
  finishEarly: () => void;
  resumePlay: () => Promise<void>;
}

function waitForVideoReady(video: HTMLVideoElement, timeoutMs = 15_000): Promise<void> {
  if (video.error) {
    return Promise.reject(
      new Error('影片格式無法解碼，請確認為瀏覽器支援的 H.264 MP4 或 WebM 格式'),
    );
  }
  if (video.readyState >= 2 && video.videoWidth > 0) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('canplay', onReady);
      video.removeEventListener('error', onErr);
      fn();
    };

    const onReady = () => done(() => resolve());
    const onErr = () =>
      done(() =>
        reject(
          new Error(
            '影片格式無法解碼（部分手機 MOV 採用 HEVC/H.265 編碼，部分瀏覽器無法解碼），請改用 MP4 (H.264) 或 WebM 格式',
          ),
        ),
      );

    const timer = window.setTimeout(() => {
      done(() => {
        if (video.readyState >= 2 && video.videoWidth > 0) {
          resolve();
        } else {
          reject(new Error('影片載入逾時，請確認檔案未損毀並改用 MP4 (H.264) 或 WebM 格式'));
        }
      });
    }, timeoutMs);

    video.addEventListener('loadeddata', onReady);
    video.addEventListener('canplay', onReady);
    video.addEventListener('error', onErr);

    if (video.readyState === 0) {
      video.load();
    }
  });
}

/**
 * Analyzes an HTMLVideoElement locally using MediaPipe PoseLandmarker:
 * - Downscales inference buffer to <= 640px width for mobile performance
 * - Throttles pose inference to ~18 fps (15-20 fps band)
 * - Passes true video timestamps (`Math.round(video.currentTime * 1000)`) to the core engine
 */
export function startVideoAnalysis(params: {
  video: HTMLVideoElement;
  exerciseId: ExerciseId;
  targetFps?: number;
  callbacks: VideoAnalysisCallbacks;
}): VideoAnalyzerController {
  const { video, exerciseId, targetFps = DEFAULT_TARGET_FPS, callbacks } = params;
  const minVideoDeltaMs = Math.round(1000 / targetFps);

  let cancelled = false;
  let finished = false;
  let rafId: number | null = null;
  let onEndedHandler: (() => void) | null = null;
  let startLoopFn: (() => void) | null = null;

  const session = new LiveAnalysisSession(exerciseId);

  const cleanup = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (onEndedHandler) {
      video.removeEventListener('ended', onEndedHandler);
      onEndedHandler = null;
    }
  };

  const failAnalysis = (err: unknown) => {
    if (cancelled || finished) return;
    finished = true;
    cleanup();
    video.pause();
    console.error('[VideoAnalyzer] Analysis failed:', err);
    callbacks.onStatusChange?.('error');
    const detail = describeUnknownError(err);
    callbacks.onError?.(
      detail
        ? `影片分析失敗：${detail}`
        : 'MediaPipe 模型載入或影片分析失敗，請確認影片格式或改用「載入範例測試」',
    );
  };

  const completeAnalysis = () => {
    if (finished || cancelled) return;
    finished = true;
    cleanup();
    video.pause();
    const report = session.finalize();
    callbacks.onStatusChange?.('completed');
    callbacks.onComplete?.(report);
  };

  const run = async () => {
    try {
      callbacks.onStatusChange?.('loading_model');

      // Load model and decode video in parallel for faster startup
      const [landmarker] = await Promise.all([
        getPoseLandmarker({ fresh: true }),
        waitForVideoReady(video),
      ]);

      if (cancelled) return;

      if (video.videoWidth <= 0 || video.videoHeight <= 0) {
        throw new Error(
          '無法取得影片畫面解析度（可能是瀏覽器不支援的編碼格式，例如 HEVC MOV），請改用 H.264 MP4 或 WebM',
        );
      }

      const dims = calculateInferenceDimensions(video.videoWidth, video.videoHeight);
      const offscreen = document.createElement('canvas');
      offscreen.width = dims.width;
      offscreen.height = dims.height;
      const offCtx = offscreen.getContext('2d', { willReadFrequently: false });
      if (!offCtx) {
        throw new Error('瀏覽器無法建立 2D 推論畫布');
      }

      let lastInferredVideoMs = -Infinity;
      let lastMediaPipeTimestampMs = -1;

      onEndedHandler = () => {
        completeAnalysis();
      };
      video.addEventListener('ended', onEndedHandler);

      const step = () => {
        if (cancelled || finished) return;

        try {
          if (video.ended) {
            completeAnalysis();
            return;
          }

          const durationSec =
            Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
          const currentTimeSec = video.currentTime;
          const realTimestampMs = Math.round(currentTimeSec * 1000);

          if (
            !video.paused &&
            video.readyState >= 2 &&
            realTimestampMs - lastInferredVideoMs >= minVideoDeltaMs
          ) {
            // Ensure strictly monotonic timestamp for MediaPipe VIDEO mode while preserving real video time
            const mpTimestampMs =
              realTimestampMs > lastMediaPipeTimestampMs
                ? realTimestampMs
                : lastMediaPipeTimestampMs + 1;

            offCtx.drawImage(video, 0, 0, dims.width, dims.height);
            const result = landmarker.detectForVideo(offscreen, mpTimestampMs);

            lastInferredVideoMs = realTimestampMs;
            lastMediaPipeTimestampMs = mpTimestampMs;

            const poseFrame = convertMediaPipeResultToPoseFrame(result, realTimestampMs);
            const snapshot = poseFrame ? session.pushFrame(poseFrame) : session.getSnapshot();

            callbacks.onFrameAnalyzed?.({
              frame: poseFrame,
              snapshot,
              currentTimeSec,
              durationSec,
              progress: Math.min(1, currentTimeSec / durationSec),
            });
          }

          rafId = requestAnimationFrame(step);
        } catch (stepErr) {
          failAnalysis(stepErr);
        }
      };

      startLoopFn = () => {
        if (cancelled || finished) return;
        callbacks.onStatusChange?.('analyzing');
        rafId = requestAnimationFrame(step);
      };

      video.currentTime = 0;
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;

      try {
        await video.play();
        if (cancelled) {
          video.pause();
          return;
        }
        startLoopFn();
      } catch (playErr) {
        if (cancelled) return;
        const name = playErr instanceof DOMException ? playErr.name : '';
        if (name === 'NotAllowedError') {
          callbacks.onStatusChange?.('needs_play');
          return;
        }
        throw playErr;
      }
    } catch (err) {
      failAnalysis(err);
    }
  };

  void run();

  return {
    cancel: () => {
      cancelled = true;
      cleanup();
      video.pause();
      callbacks.onStatusChange?.('cancelled');
    },
    finishEarly: () => {
      completeAnalysis();
    },
    resumePlay: async () => {
      if (cancelled || finished) return;
      try {
        video.muted = true;
        video.playsInline = true;
        await video.play();
        startLoopFn?.();
      } catch (err) {
        failAnalysis(err);
      }
    },
  };
}
