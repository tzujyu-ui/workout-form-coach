import { describe, expect, it } from 'vitest';
import { ALL_EXERCISE_RULES, EXERCISE_RULES, getExerciseRule } from '../../src/rules/index.ts';
import type { ExerciseId } from '../../src/types/analysis.ts';

const EXPECTED_IDS: ExerciseId[] = [
  'lat_pulldown',
  'incline_db_row_30',
  'reverse_fly',
  'incline_db_curl_45',
  'standing_hammer_curl',
  'bulgarian_split_squat',
  'db_rdl',
  'overhead_press',
  'cable_face_pull',
  'seated_close_grip_row',
  'single_arm_cable_lateral_raise',
  'incline_db_press_30',
];

describe('Exercise Rules Registry', () => {
  it('registers all 12 required exercises with complete metadata and reliability configs', () => {
    expect(ALL_EXERCISE_RULES).toHaveLength(12);
    expect(Object.keys(EXERCISE_RULES).sort()).toEqual([...EXPECTED_IDS].sort());

    for (const id of EXPECTED_IDS) {
      const rule = getExerciseRule(id);
      expect(rule.id).toBe(id);
      expect(rule.nameZh.length).toBeGreaterThan(0);
      expect(rule.recommendedViews.length).toBeGreaterThan(0);
      expect(rule.reliabilityConfig.allowedViews.length).toBeGreaterThan(0);
      expect(rule.repConfig.minRepDurationMs ?? 800).toBeGreaterThanOrEqual(800);
    }
  });
});
