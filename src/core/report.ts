import type {
  ExerciseId,
  ReliabilityResult,
  RepEvaluation,
  SetReport,
  Severity,
  TopIssueSummary,
} from '../types/analysis.ts';
import { clamp, mean, stdDev } from './geometry.ts';

const SEVERITY_RANK: Record<Severity, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

function computeConsistencyScore(reliableReps: readonly RepEvaluation[]): number | null {
  if (reliableReps.length === 0) return null;
  if (reliableReps.length === 1) return 100;

  const scores = reliableReps
    .map((r) => r.score)
    .filter((s): s is number => s !== null);
  const totals = reliableReps.map((r) => r.tempo.totalMs).filter((t) => t > 0);

  const scoreSd = stdDev(scores);
  // Score consistency: 0 sd -> 100, 20 pt sd -> 40
  const scoreConsistency = clamp(100 - scoreSd * 3, 0, 100);

  let tempoConsistency = 100;
  if (totals.length > 1) {
    const avgTempo = mean(totals);
    const cv = avgTempo > 0 ? stdDev(totals) / avgTempo : 0;
    // CV of 0.25 (25% tempo variation) deducts 50 pts
    tempoConsistency = clamp(100 - cv * 200, 0, 100);
  }

  return Math.round(scoreConsistency * 0.65 + tempoConsistency * 0.35);
}

function aggregateTopIssues(reliableReps: readonly RepEvaluation[]): TopIssueSummary[] {
  const issueMap = new Map<
    string,
    {
      code: string;
      dimension: TopIssueSummary['dimension'];
      messageZh: string;
      count: number;
      maxSeverity: Severity;
      penaltySum: number;
    }
  >();

  for (const rep of reliableReps) {
    for (const issue of rep.issues) {
      const existing = issueMap.get(issue.code);
      if (existing) {
        existing.count++;
        existing.penaltySum += issue.penalty;
        if (SEVERITY_RANK[issue.severity] > SEVERITY_RANK[existing.maxSeverity]) {
          existing.maxSeverity = issue.severity;
        }
      } else {
        issueMap.set(issue.code, {
          code: issue.code,
          dimension: issue.dimension,
          messageZh: issue.messageZh,
          count: 1,
          maxSeverity: issue.severity,
          penaltySum: issue.penalty,
        });
      }
    }
  }

  return Array.from(issueMap.values())
    .map((item) => ({
      code: item.code,
      dimension: item.dimension,
      messageZh: item.messageZh,
      count: item.count,
      maxSeverity: item.maxSeverity,
      avgPenalty: Number((item.penaltySum / item.count).toFixed(1)),
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (SEVERITY_RANK[b.maxSeverity] !== SEVERITY_RANK[a.maxSeverity]) {
        return SEVERITY_RANK[b.maxSeverity] - SEVERITY_RANK[a.maxSeverity];
      }
      return b.avgPenalty - a.avgPenalty;
    })
    .slice(0, 3);
}

function buildTrainingAdvice(
  topIssues: readonly TopIssueSummary[],
  consistencyScore: number | null,
  averageTempo: SetReport['averageTempo'],
  overallScore: number | null,
): string[] {
  const advice: string[] = [];

  for (const issue of topIssues.slice(0, 2)) {
    advice.push(`優先修正「${issue.messageZh}」（本組共出現 ${issue.count} 下）`);
  }

  if (averageTempo && averageTempo.eccentricMs < 1000) {
    advice.push('下次訓練放慢離心控制至 1.5–2 秒，避免靠慣性快速回放');
  }

  if (consistencyScore !== null && consistencyScore < 75) {
    advice.push('各下動作幅度與節奏波動較大，建議略降重量以維持每下動作一致');
  }

  if (advice.length === 0 && overallScore !== null && overallScore >= 85) {
    advice.push('本組動作控制與節奏穩定，下次訓練可維持技術品質並漸進增加負荷');
  } else if (advice.length === 0) {
    advice.push('持續專注於全程控制與核心穩定，逐步提升動作精準度');
  }

  return advice;
}

/**
 * Aggregates per-rep evaluations and set-level reliability into a comprehensive SetReport.
 * If the set is unreliable or contains zero reliable reps, scores are strictly null.
 */
export function buildSetReport(params: {
  exerciseId: ExerciseId;
  exerciseNameZh: string;
  setReliability: ReliabilityResult;
  repEvaluations: readonly RepEvaluation[];
}): SetReport {
  const { exerciseId, exerciseNameZh, setReliability, repEvaluations } = params;

  const repScores = repEvaluations.map((rep) => ({
    repIndex: rep.repIndex,
    score: rep.reliable ? rep.score : null,
    reliable: rep.reliable,
    primaryCue: rep.primaryCue,
    tempo: rep.tempo,
    dimensions: rep.dimensions,
    issues: rep.issues,
  }));

  const reliableReps = repEvaluations.filter((r) => r.reliable && r.score !== null);

  // Set-level unreliability or zero reliable reps -> strictly null scores, never fabricate.
  if (!setReliability.reliable || reliableReps.length === 0) {
    const unreliableReasons = [...setReliability.messages];
    if (setReliability.reliable && repEvaluations.length === 0) {
      unreliableReasons.push('未偵測到完整且達最短時間門檻的有效次數');
    } else if (setReliability.reliable && reliableReps.length === 0) {
      const repReasons = new Set<string>();
      for (const rep of repEvaluations) {
        for (const msg of rep.reliability.messages) {
          repReasons.add(msg);
        }
      }
      if (repReasons.size > 0) {
        unreliableReasons.push(...repReasons);
      } else {
        unreliableReasons.push('所有次數皆未通過可信度檢核，無法可靠分析');
      }
    }

    return {
      exerciseId,
      exerciseNameZh,
      reliable: false,
      unreliableReasons: Array.from(new Set(unreliableReasons)),
      overallScore: null,
      totalReps: repEvaluations.length,
      reliableReps: 0,
      repScores: repScores.map((r) => ({ ...r, score: null, reliable: false })),
      consistencyScore: null,
      averageTempo: null,
      topIssues: [],
      nextTrainingAdvice: [
        '本組影像未達可靠分析條件，請先依提示調整拍攝角度、光線或避免遮擋後重新錄製',
      ],
      setReliability,
    };
  }

  const validScores = reliableReps.map((r) => r.score as number);
  const overallScore = Math.round(mean(validScores));
  const consistencyScore = computeConsistencyScore(reliableReps);

  const averageTempo = {
    eccentricMs: Math.round(mean(reliableReps.map((r) => r.tempo.eccentricMs))),
    concentricMs: Math.round(mean(reliableReps.map((r) => r.tempo.concentricMs))),
    totalMs: Math.round(mean(reliableReps.map((r) => r.tempo.totalMs))),
  };

  const topIssues = aggregateTopIssues(reliableReps);
  const nextTrainingAdvice = buildTrainingAdvice(
    topIssues,
    consistencyScore,
    averageTempo,
    overallScore,
  );

  return {
    exerciseId,
    exerciseNameZh,
    reliable: true,
    unreliableReasons: [],
    overallScore,
    totalReps: repEvaluations.length,
    reliableReps: reliableReps.length,
    repScores,
    consistencyScore,
    averageTempo,
    topIssues,
    nextTrainingAdvice,
    setReliability,
  };
}
