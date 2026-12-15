import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  RefreshCw,
  Repeat,
  TrendingUp,
} from 'lucide-react';
import { DISCLAIMER_TEXT_ZH, EXERCISE_METADATA } from '../rules/metadata.ts';
import type { SetReport, Severity } from '../types/analysis.ts';

export interface ReportViewProps {
  report: SetReport;
  onReanalyze: () => void;
  onChangeExercise: () => void;
}

function formatTempoSec(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function scoreColorHex(score: number): string {
  if (score >= 85) return '#34D399';
  if (score >= 70) return '#F59E0B';
  return '#EF4444';
}

function severityBadge(severity: Severity): { label: string; className: string } {
  switch (severity) {
    case 'high':
      return { label: '優先修正', className: 'bg-[#EF4444]/20 text-[#FCA5A5]' };
    case 'medium':
      return { label: '中度注意', className: 'bg-[#F59E0B]/20 text-[#FCD34D]' };
    default:
      return { label: '微調建議', className: 'bg-white/10 text-[#CBD5E1]' };
  }
}

export function ReportView({
  report,
  onReanalyze,
  onChangeExercise,
}: ReportViewProps) {
  const meta = EXERCISE_METADATA[report.exerciseId];

  return (
    <div className="flex flex-col gap-4 pb-10">
      {/* Header */}
      <header className="pt-2">
        <p className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
          TRAINING REPORT
        </p>
        <div className="mt-0.5 flex items-baseline justify-between gap-2">
          <h1 className="text-2xl font-black tracking-tight text-white">
            {report.exerciseNameZh}
          </h1>
          <span className="text-xs font-semibold text-[#94A3B8]">{meta.viewHintZh}</span>
        </div>
      </header>

      {/* UNRELIABLE REPORT PATH — strictly no fabricated overall score */}
      {!report.reliable || report.overallScore === null ? (
        <section
          id="unreliable-report-card"
          className="rounded-2xl bg-[#EF4444]/12 p-5"
          aria-label="無法可靠分析報告"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-7 w-7 shrink-0 text-[#EF4444]" />
            <div>
              <h2 className="text-xl font-black text-[#FCA5A5]">無法可靠分析本組動作</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#FEE2E2]/85">
                為避免誤導訓練判斷，系統偵測到以下影像問題時不會產生假總分：
              </p>
            </div>
          </div>

          <ul className="mt-4 flex flex-col gap-2">
            {report.unreliableReasons.map((reason, i) => (
              <li
                key={i}
                className="rounded-xl bg-[#0A0D12]/60 px-3.5 py-2.5 text-sm font-bold text-[#FECACA]"
              >
                • {reason}
              </li>
            ))}
          </ul>

          {/* Reshoot Guidance */}
          <div className="mt-4 rounded-xl bg-[#0A0D12]/50 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#C8FF2E]">
              <Camera className="h-4 w-4" />
              重拍建議（{meta.viewHintZh}）
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#CBD5E1]">
              {meta.setupTipZh}
            </p>
            {report.nextTrainingAdvice.map((tip, idx) => (
              <p key={idx} className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                • {tip}
              </p>
            ))}
          </div>

          <p className="mt-3 text-[11px] text-[#94A3B8]">{DISCLAIMER_TEXT_ZH}</p>
        </section>
      ) : (
        <>
          {/* RELIABLE HERO SCORE CARD */}
          <section
            id="reliable-report-score-card"
            className="surface-card rounded-2xl p-5"
            aria-label="動作總分與關鍵指標"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="shrink-0">
                <span className="text-xs font-bold text-[#94A3B8]">本組總分</span>
                <div className="mt-1 flex items-baseline gap-1 whitespace-nowrap">
                  <span
                    id="report-overall-score"
                    className="tabular-nums-strict text-5xl font-black tracking-tight"
                    style={{ color: scoreColorHex(report.overallScore) }}
                  >
                    {report.overallScore}
                  </span>
                  <span className="text-sm font-bold text-[#64748B]">/ 100</span>
                </div>
              </div>

              <div className="max-w-[164px] rounded-xl bg-white/[0.04] p-2.5 text-right">
                <span className="text-[11px] font-bold text-[#CBD5E1]">
                  有效次數 {report.reliableReps} / {report.totalReps} 下
                </span>
                <p className="mt-1 text-[10px] leading-snug text-[#94A3B8]">
                  {DISCLAIMER_TEXT_ZH}
                </p>
              </div>
            </div>

            {/* Consistency + Average Tempo */}
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <div className="surface-subtle rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#94A3B8]">
                  <Activity className="h-3.5 w-3.5 text-[#C8FF2E]" />
                  動作一致性
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span
                    id="report-consistency-score"
                    className="tabular-nums-strict text-2xl font-black text-white"
                  >
                    {report.consistencyScore ?? '--'}
                  </span>
                  <span className="text-xs text-[#64748B]">/ 100</span>
                </div>
              </div>

              <div className="surface-subtle rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#94A3B8]">
                  <Clock className="h-3.5 w-3.5 text-[#C8FF2E]" />
                  平均節奏
                </div>
                {report.averageTempo ? (
                  <>
                    <div className="mt-1 tabular-nums-strict text-2xl font-black text-white">
                      {formatTempoSec(report.averageTempo.totalMs)}
                    </div>
                    <p className="mt-0.5 tabular-nums-strict text-[11px] text-[#94A3B8]">
                      離心 {formatTempoSec(report.averageTempo.eccentricMs)}・向心{' '}
                      {formatTempoSec(report.averageTempo.concentricMs)}
                    </p>
                  </>
                ) : (
                  <div className="mt-1 text-xl font-bold text-[#64748B]">--</div>
                )}
              </div>
            </div>
          </section>

          {/* Per-Rep Score Bar Chart & Details */}
          <section className="surface-card rounded-2xl p-4" aria-label="每下分數明細">
            <h2 className="text-sm font-bold text-white">每下分數與動作回饋</h2>
            <div className="mt-3 flex flex-col gap-3">
              {report.repScores.map((rep) => {
                const validScore = rep.reliable && rep.score !== null;
                const barWidth = validScore ? Math.max(8, rep.score as number) : 0;
                const barColor = validScore ? scoreColorHex(rep.score as number) : '#EF4444';
                const symNa = rep.dimensions.symmetry.status === 'na';

                return (
                  <div key={rep.repIndex} className="surface-subtle rounded-xl p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums-strict text-xs font-extrabold text-white">
                          第 {rep.repIndex} 下
                        </span>
                        <span className="tabular-nums-strict text-[11px] text-[#94A3B8]">
                          {formatTempoSec(rep.tempo.totalMs)}
                        </span>
                        {symNa && (
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#94A3B8]">
                            左右同步 N/A
                          </span>
                        )}
                      </div>

                      {validScore ? (
                        <span
                          className="tabular-nums-strict text-base font-black"
                          style={{ color: barColor }}
                        >
                          {rep.score} 分
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-[#EF4444]">無法可靠分析</span>
                      )}
                    </div>

                    {/* Score Bar */}
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                      {validScore && (
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${barWidth}%`, backgroundColor: barColor }}
                        />
                      )}
                    </div>

                    <p className="mt-2 text-xs leading-snug text-[#CBD5E1]">{rep.primaryCue}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Top Issues */}
          <section className="surface-card rounded-2xl p-4" aria-label="最常見問題">
            <h2 className="text-sm font-bold text-white">最常見問題（Top 3）</h2>
            {report.topIssues.length === 0 ? (
              <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-[#34D399]/12 px-3.5 py-3 text-xs font-semibold text-[#A7F3D0]">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" />
                本組未偵測到明顯代償或幅度問題，動作品質穩定！
              </div>
            ) : (
              <div className="mt-3 flex flex-col gap-2">
                {report.topIssues.map((issue, idx) => {
                  const badge = severityBadge(issue.maxSeverity);
                  return (
                    <div
                      key={issue.code}
                      className="surface-subtle flex items-start justify-between gap-3 rounded-xl p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums-strict text-xs font-black text-[#C8FF2E]">
                            #{idx + 1}
                          </span>
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${badge.className}`}>
                            {badge.label}
                          </span>
                          <span className="tabular-nums-strict text-[11px] text-[#94A3B8]">
                            出現 {issue.count} 下
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs font-semibold leading-relaxed text-white">
                          {issue.messageZh}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Next Training Advice */}
          <section className="surface-card rounded-2xl p-4" aria-label="下次訓練建議">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-[#C8FF2E]" />
              <h2 className="text-sm font-bold text-white">下次訓練建議</h2>
            </div>
            <ul className="mt-2.5 flex flex-col gap-2">
              {report.nextTrainingAdvice.map((advice, idx) => (
                <li
                  key={idx}
                  className="rounded-xl bg-white/[0.04] px-3 py-2.5 text-xs leading-relaxed text-[#E2E8F0]"
                >
                  {advice}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <button
          id="reanalyze-btn"
          type="button"
          onClick={onReanalyze}
          className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C8FF2E] px-4 py-3 text-sm font-extrabold text-[#0A0D12] transition hover:bg-[#d7ff62] active:scale-[0.99]"
        >
          <RefreshCw className="h-4 w-4 stroke-[2.5]" />
          重新分析
        </button>

        <button
          id="change-exercise-btn"
          type="button"
          onClick={onChangeExercise}
          className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-4 py-3 text-sm font-bold text-white transition hover:bg-white/[0.14] active:scale-[0.99]"
        >
          <Repeat className="h-4 w-4" />
          換個動作
        </button>
      </div>
    </div>
  );
}
