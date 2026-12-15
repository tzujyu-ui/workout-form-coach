import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Play,
  Square,
  Zap,
} from 'lucide-react';
import { LiveAnalysisSession, type LiveSessionSnapshot } from '../core/liveSession.ts';
import type { DemoPreset } from '../demo/demoPresets.ts';
import { DISCLAIMER_TEXT_ZH, EXERCISE_METADATA } from '../rules/metadata.ts';
import type { ExerciseId, SetReport } from '../types/analysis.ts';
import { drawSkeletonOverlay } from '../vision/skeletonOverlay.ts';
import {
  startVideoAnalysis,
  type VideoAnalyzerController,
  type VideoAnalyzerStatus,
} from '../vision/videoAnalyzer.ts';

export type AnalysisSource =
  | { type: 'video'; file: File; objectUrl: string }
  | { type: 'demo'; preset: DemoPreset };

export interface AnalysisViewProps {
  exerciseId: ExerciseId;
  source: AnalysisSource;
  onComplete: (report: SetReport) => void;
  onBack: () => void;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return mins > 0 ? `${mins}:${rem}` : `${rem}s`;
}

function getScoreToneClass(score: number): string {
  if (score >= 85) return 'text-[#34D399]';
  if (score >= 70) return 'text-[#F59E0B]';
  return 'text-[#EF4444]';
}

export function AnalysisView({
  exerciseId,
  source,
  onComplete,
  onBack,
}: AnalysisViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<VideoAnalyzerController | null>(null);
  const demoSessionRef = useRef<LiveAnalysisSession | null>(null);

  const [status, setStatus] = useState<'loading_model' | 'needs_play' | 'analyzing' | 'error'>(
    source.type === 'video' ? 'loading_model' : 'analyzing',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [snapshot, setSnapshot] = useState<LiveSessionSnapshot | null>(null);

  const meta = EXERCISE_METADATA[exerciseId];

  useEffect(() => {
    if (source.type === 'video') {
      const video = videoRef.current;
      if (!video) return;

      const controller = startVideoAnalysis({
        video,
        exerciseId,
        callbacks: {
          onStatusChange: (next: VideoAnalyzerStatus) => {
            if (
              next === 'loading_model' ||
              next === 'needs_play' ||
              next === 'analyzing' ||
              next === 'error'
            ) {
              setStatus(next);
            }
          },
          onFrameAnalyzed: ({ frame, snapshot: snap, currentTimeSec: ct, durationSec: dur, progress: prog }) => {
            setSnapshot(snap);
            setCurrentTimeSec(ct);
            setDurationSec(dur);
            setProgress(prog);

            if (canvasRef.current) {
              drawSkeletonOverlay({
                canvas: canvasRef.current,
                frame,
                exerciseId,
                activeSide: snap.activeSide,
                drawSyntheticBackdrop: false,
              });
            }
          },
          onComplete: (report) => {
            setProgress(1);
            onComplete(report);
          },
          onError: (msg) => {
            setErrorMessage(msg);
          },
        },
      });

      controllerRef.current = controller;
      return () => {
        controller.cancel();
        controllerRef.current = null;
      };
    }

    // Built-in Demo / Auto-Test Mode playback loop (18 fps real timestamps, animated skeleton)
    let cancelled = false;
    let timerId: number | null = null;

    const frames = source.preset.generateFrames();
    const totalMs = frames.length > 0 ? frames[frames.length - 1].timestampMs : 1000;
    const totalSec = Math.max(0.1, totalMs / 1000);
    setDurationSec(totalSec);
    setStatus('analyzing');

    const session = new LiveAnalysisSession(exerciseId);
    demoSessionRef.current = session;

    let idx = 0;

    const tick = () => {
      if (cancelled) return;

      if (idx >= frames.length) {
        setProgress(1);
        const report = session.finalize();
        onComplete(report);
        return;
      }

      const frame = frames[idx];
      const snap = session.pushFrame(frame);
      setSnapshot(snap);
      setCurrentTimeSec(frame.timestampMs / 1000);
      setProgress(Math.min(1, (idx + 1) / frames.length));

      if (canvasRef.current) {
        drawSkeletonOverlay({
          canvas: canvasRef.current,
          frame,
          exerciseId,
          activeSide: snap.activeSide,
          drawSyntheticBackdrop: true,
          demoSubtitle: `範例測試模式・${source.preset.titleZh}`,
        });
      }

      idx++;
      // Slightly accelerated (~42ms per 55ms frame) so demo playback feels crisp & fluid
      timerId = window.setTimeout(tick, 42);
    };

    timerId = window.setTimeout(tick, 80);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [exerciseId, onComplete, source]);

  const handleFinishEarly = () => {
    if (source.type === 'video' && controllerRef.current) {
      controllerRef.current.finishEarly();
      return;
    }
    if (source.type === 'demo' && demoSessionRef.current) {
      const report = demoSessionRef.current.finalize();
      onComplete(report);
    }
  };

  // Determine live reliability & coaching cue strictly without fabricating scores
  const liveUnreliable =
    snapshot?.liveReliability !== null &&
    snapshot?.liveReliability !== undefined &&
    !snapshot.liveReliability.reliable;

  const latestRep = snapshot?.latestRep ?? null;
  const latestRepUnreliable = latestRep !== null && !latestRep.reliable;
  const isCurrentlyUnreliable = liveUnreliable || latestRepUnreliable;

  const unreliableReason =
    snapshot?.liveReliability?.messages[0] ??
    latestRep?.reliability.messages[0] ??
    '關鍵關節信心過低或拍攝角度不佳';

  let primaryCueText = '正在追蹤 33 點骨架，完成第一下動作後將即時顯示修正提示';
  let cueTone: 'neutral' | 'good' | 'warn' | 'danger' = 'neutral';

  if (status === 'loading_model') {
    primaryCueText = '正在載入 MediaPipe 3D 姿勢辨識模型，請稍候…';
  } else if (isCurrentlyUnreliable) {
    primaryCueText = unreliableReason;
    cueTone = 'danger';
  } else if (latestRep) {
    primaryCueText = latestRep.primaryCue;
    if ((latestRep.score ?? 0) >= 85 && latestRep.issues.length === 0) {
      cueTone = 'good';
    } else if ((latestRep.score ?? 0) >= 70) {
      cueTone = 'warn';
    } else {
      cueTone = 'danger';
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-8">
      {/* Top Bar */}
      <header className="flex items-center justify-between pt-1">
        <button
          id="analysis-back-btn"
          type="button"
          onClick={onBack}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 py-2 text-xs font-semibold text-[#CBD5E1] transition hover:bg-white/[0.11]"
        >
          <ArrowLeft className="h-4 w-4" />
          返回
        </button>

        <div className="text-center">
          <h1 className="text-base font-extrabold text-white">{meta.nameZh}</h1>
          <p className="text-[11px] text-[#94A3B8]">{meta.viewHintZh}</p>
        </div>

        <button
          id="finish-early-btn"
          type="button"
          onClick={handleFinishEarly}
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white/[0.08] px-3 py-2 text-xs font-bold text-white transition hover:bg-white/[0.14]"
        >
          <Square className="h-3 w-3 fill-current" />
          看報告
        </button>
      </header>

      {/* Video + Skeleton Overlay Preview */}
      <section
        className="surface-card relative overflow-hidden rounded-2xl"
        aria-label="即時影片與骨架疊加預覽"
      >
        <div className="relative h-[380px] w-full bg-[#080A0E] sm:aspect-[3/4] sm:h-auto">
          {source.type === 'video' && (
            <video
              ref={videoRef}
              src={source.objectUrl}
              preload="auto"
              playsInline
              muted
              className="h-full w-full object-contain"
            />
          )}

          <canvas
            ref={canvasRef}
            id="skeleton-overlay-canvas"
            className="pointer-events-none absolute inset-0 h-full w-full"
          />

          {/* Loading overlay */}
          {status === 'loading_model' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0A0D12]/80 px-6 text-center backdrop-blur-xs">
              <Loader2 className="h-8 w-8 animate-spin text-[#C8FF2E]" />
              <p className="text-sm font-bold text-white">載入本機姿勢模型中…</p>
              <p className="text-xs text-[#94A3B8]">
                初次載入約需數秒，後續分析全程於本機進行
              </p>
            </div>
          )}

          {/* Manual play trigger if mobile browser blocks autoplay */}
          {status === 'needs_play' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0A0D12]/85 px-6 text-center backdrop-blur-xs">
              <button
                id="manual-start-play-btn"
                type="button"
                onClick={() => void controllerRef.current?.resumePlay()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#C8FF2E] px-5 py-3 text-sm font-extrabold text-[#0A0D12] transition hover:bg-[#d7ff62]"
              >
                <Play className="h-4 w-4 fill-current" />
                點擊開始播放並分析
              </button>
              <p className="text-xs text-[#94A3B8]">
                瀏覽器限制自動播放，點擊按鈕即可啟動本機骨架分析
              </p>
            </div>
          )}

          {/* Error overlay */}
          {status === 'error' && errorMessage && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0A0D12]/90 px-6 text-center">
              <AlertTriangle className="h-8 w-8 text-[#EF4444]" />
              <p className="text-sm font-bold text-white">分析發生錯誤</p>
              <p className="text-xs leading-relaxed text-[#FCA5A5]">{errorMessage}</p>
              <button
                type="button"
                onClick={onBack}
                className="mt-1 cursor-pointer rounded-xl bg-white px-4 py-2 text-xs font-bold text-[#0A0D12]"
              >
                返回重試
              </button>
            </div>
          )}

          {/* Subtle status badge top-right */}
          {status === 'analyzing' && (
            <div className="absolute top-3 right-3 rounded-lg bg-[#0A0D12]/80 px-2.5 py-1 text-[11px] font-bold text-[#CBD5E1] backdrop-blur-xs tabular-nums-strict">
              {formatSeconds(currentTimeSec)} / {formatSeconds(durationSec)}
            </div>
          )}
        </div>

        {/* Playback progress bar & legend */}
        <div className="px-3.5 py-2.5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#C8FF2E] transition-[width] duration-100"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-[#94A3B8]">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 bg-[#C8FF2E]" />
                正常追蹤
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 border-t-2 border-dashed border-[#F59E0B]" />
                低信心／遮擋
              </span>
            </div>
            <span className="tabular-nums-strict">{Math.round(progress * 100)}%</span>
          </div>
        </div>
      </section>

      {/* High-Contrast Live Telemetry Cards */}
      <section className="grid grid-cols-2 gap-3" aria-label="即時次數與最新分數">
        {/* Current Rep Count */}
        <div className="surface-card flex flex-col justify-between rounded-2xl p-4">
          <span className="text-xs font-bold text-[#94A3B8]">目前次數</span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span
              id="live-rep-count"
              className="tabular-nums-strict text-5xl font-black tracking-tight text-white"
            >
              {snapshot?.repCount ?? 0}
            </span>
            <span className="text-sm font-bold text-[#94A3B8]">下</span>
          </div>
          <span className="mt-2 text-[11px] text-[#64748B]">雙門檻防抖計次</span>
        </div>

        {/* Latest Rep Score — strictly never shows fake score when unreliable */}
        <div className="surface-card flex flex-col justify-between rounded-2xl p-4">
          <span className="text-xs font-bold text-[#94A3B8]">最新一下分數</span>
          <div className="mt-2">
            {isCurrentlyUnreliable ? (
              <div id="live-unreliable-status" className="flex flex-col gap-1">
                <span className="text-lg font-black leading-tight text-[#EF4444]">
                  無法可靠分析
                </span>
                <span className="line-clamp-2 text-[11px] leading-snug text-[#FCA5A5]">
                  {unreliableReason}
                </span>
              </div>
            ) : latestRep && latestRep.score !== null ? (
              <div className="flex items-baseline gap-1">
                <span
                  id="live-latest-score"
                  className={`tabular-nums-strict text-5xl font-black tracking-tight ${getScoreToneClass(latestRep.score)}`}
                >
                  {latestRep.score}
                </span>
                <span className="text-sm font-bold text-[#94A3B8]">/ 100</span>
              </div>
            ) : (
              <div className="flex items-baseline gap-1">
                <span className="tabular-nums-strict text-4xl font-black text-[#475569]">
                  --
                </span>
                <span className="text-xs text-[#64748B]">待完成 1 下</span>
              </div>
            )}
          </div>
          {/* Mandatory disclaimer fixed right beside score */}
          <p className="mt-2 text-[10px] leading-snug text-[#94A3B8]">
            {DISCLAIMER_TEXT_ZH}
          </p>
        </div>
      </section>

      {/* Single Most Important Coaching Cue Card */}
      <section
        id="live-primary-cue-card"
        aria-live="polite"
        className={`rounded-2xl p-4 ${
          cueTone === 'danger'
            ? 'bg-[#EF4444]/15 text-[#FEE2E2]'
            : cueTone === 'warn'
              ? 'bg-[#F59E0B]/15 text-[#FEF3C7]'
              : cueTone === 'good'
                ? 'bg-[#34D399]/15 text-[#D1FAE5]'
                : 'surface-card text-white'
        }`}
      >
        <div className="flex items-center gap-2 text-xs font-bold opacity-85">
          {cueTone === 'danger' ? (
            <AlertTriangle className="h-4 w-4 text-[#EF4444]" />
          ) : cueTone === 'good' ? (
            <CheckCircle2 className="h-4 w-4 text-[#34D399]" />
          ) : (
            <Zap className="h-4 w-4 text-[#C8FF2E]" />
          )}
          <span>一句最重要的修正提示</span>
        </div>
        <p id="live-primary-cue" className="mt-2 text-lg font-extrabold leading-snug">
          {primaryCueText}
        </p>
      </section>
    </div>
  );
}
