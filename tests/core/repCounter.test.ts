import { describe, expect, it } from 'vitest';
import { RepCounter, type RepCounterConfig } from '../../src/core/repCounter.ts';
import { buildPoseFrame } from '../helpers/poseSimulator.ts';

function feedSignal(
  counter: RepCounter,
  samples: Array<{ t: number; v: number }>,
): void {
  for (const s of samples) {
    counter.update(buildPoseFrame(s.t), s.v);
  }
}

const CURL_CONFIG: RepCounterConfig = {
  direction: 'decrease_to_peak',
  firstPhase: 'concentric',
  startThreshold: 140,
  returnThreshold: 150,
  peakThreshold: 80,
  peakExitThreshold: 90,
  minRepDurationMs: 800,
};

const RAISE_CONFIG: RepCounterConfig = {
  direction: 'increase_to_peak',
  firstPhase: 'concentric',
  startThreshold: 30,
  returnThreshold: 22,
  peakThreshold: 65,
  peakExitThreshold: 55,
  minRepDurationMs: 800,
};

describe('repCounter.ts — Dual-threshold Hysteresis State Machine', () => {
  it('counts clean full reps and records concentric/eccentric tempo from real timestamps', () => {
    const counter = new RepCounter(CURL_CONFIG);
    // 2 reps: each 1000ms concentric (170 -> 45) + 1500ms eccentric (45 -> 170)
    const samples: Array<{ t: number; v: number }> = [];
    let t = 0;

    for (let rep = 0; rep < 2; rep++) {
      // Rest
      for (let i = 0; i < 3; i++) {
        samples.push({ t, v: 170 });
        t += 50;
      }
      // Concentric: 20 steps * 50ms = 1000ms
      for (let i = 1; i <= 20; i++) {
        samples.push({ t, v: 170 - (125 * i) / 20 });
        t += 50;
      }
      // Eccentric: 30 steps * 50ms = 1500ms
      for (let i = 1; i <= 30; i++) {
        samples.push({ t, v: 45 + (125 * i) / 30 });
        t += 50;
      }
    }

    feedSignal(counter, samples);
    const snap = counter.getSnapshot();

    expect(snap.completedReps).toHaveLength(2);
    expect(snap.rejectedReps).toHaveLength(0);
    // Verify concentric ~1000ms, eccentric ~1300-1500ms (ends when crossing returnThreshold=150)
    expect(snap.completedReps[0].tempo.concentricMs).toBeGreaterThanOrEqual(800);
    expect(snap.completedReps[0].tempo.eccentricMs).toBeGreaterThanOrEqual(1100);
    expect(snap.completedReps[0].tempo.totalMs).toBe(
      snap.completedReps[0].endTimeMs - snap.completedReps[0].startTimeMs,
    );
  });

  it('rejects half-reps that never reach peakThreshold', () => {
    const counter = new RepCounter(CURL_CONFIG);
    const samples: Array<{ t: number; v: number }> = [];
    let t = 0;

    // Goes from 170 down to 95 (above peakThreshold=80) and back up to 170
    for (let i = 0; i <= 15; i++) {
      samples.push({ t, v: 170 - (75 * i) / 15 });
      t += 60;
    }
    for (let i = 1; i <= 15; i++) {
      samples.push({ t, v: 95 + (75 * i) / 15 });
      t += 60;
    }

    feedSignal(counter, samples);
    const snap = counter.getSnapshot();
    expect(snap.completedReps).toHaveLength(0);
    expect(snap.rejectedReps).toHaveLength(1);
    expect(snap.rejectedReps[0].reason).toBe('HALF_REP');
  });

  it('does NOT double-count when joint angle jitters rapidly around start or peak thresholds', () => {
    const counter = new RepCounter(CURL_CONFIG);
    const samples: Array<{ t: number; v: number }> = [
      { t: 0, v: 165 },
      // Jitter around startThreshold=140 (stays below returnThreshold=150)
      { t: 100, v: 138 },
      { t: 150, v: 145 },
      { t: 200, v: 136 },
      { t: 250, v: 146 },
      { t: 300, v: 120 },
      // Jitter around peakThreshold=80 (stays below peakExitThreshold=90)
      { t: 500, v: 78 },
      { t: 550, v: 85 },
      { t: 600, v: 72 },
      { t: 650, v: 84 },
      { t: 700, v: 65 },
      // Dip back to peak while returning (before crossing returnThreshold=150)
      { t: 900, v: 105 },
      { t: 950, v: 75 },
      { t: 1100, v: 120 },
      { t: 1300, v: 155 },
      // Jitter at rest (never crosses startThreshold=140)
      { t: 1400, v: 148 },
      { t: 1500, v: 158 },
      { t: 1600, v: 145 },
      { t: 1700, v: 162 },
    ];

    feedSignal(counter, samples);
    const snap = counter.getSnapshot();
    expect(snap.completedReps).toHaveLength(1);
    expect(snap.completedReps[0].peakValue).toBe(65);
  });

  it('rejects reps faster than minRepDurationMs (default 800ms)', () => {
    const counter = new RepCounter(CURL_CONFIG);
    // Full ROM completed in only 450ms
    const samples = [
      { t: 0, v: 170 },
      { t: 100, v: 130 },
      { t: 200, v: 55 },
      { t: 320, v: 110 },
      { t: 450, v: 165 },
    ];

    feedSignal(counter, samples);
    const snap = counter.getSnapshot();
    expect(snap.completedReps).toHaveLength(0);
    expect(snap.rejectedReps).toHaveLength(1);
    expect(snap.rejectedReps[0].reason).toBe('TOO_SHORT');
    expect(snap.rejectedReps[0].durationMs).toBeLessThan(800);
  });

  it('computes identical tempo in ms regardless of FPS (15fps vs 60fps)', () => {
    const makeRep = (fps: number): Array<{ t: number; v: number }> => {
      const dt = 1000 / fps;
      const samples: Array<{ t: number; v: number }> = [];
      // 0..1000ms: raise 10 -> 90; 1000..2500ms: lower 90 -> 10
      for (let t = 0; t <= 2600; t += dt) {
        let v = 10;
        if (t <= 1000) {
          v = 10 + (80 * t) / 1000;
        } else if (t <= 2500) {
          v = 90 - (80 * (t - 1000)) / 1500;
        }
        samples.push({ t: Math.round(t), v });
      }
      return samples;
    };

    const c15 = new RepCounter(RAISE_CONFIG);
    const c60 = new RepCounter(RAISE_CONFIG);

    feedSignal(c15, makeRep(15));
    feedSignal(c60, makeRep(60));

    const r15 = c15.getSnapshot().completedReps[0];
    const r60 = c60.getSnapshot().completedReps[0];

    expect(r15).toBeDefined();
    expect(r60).toBeDefined();
    // Both must reflect real elapsed ms (~2000-2300ms), NOT frame count!
    expect(Math.abs(r15.tempo.totalMs - r60.tempo.totalMs)).toBeLessThan(150);
    expect(Math.abs(r15.tempo.concentricMs - r60.tempo.concentricMs)).toBeLessThan(150);
    expect(Math.abs(r15.tempo.eccentricMs - r60.tempo.eccentricMs)).toBeLessThan(150);
  });
});
