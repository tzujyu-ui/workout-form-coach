import type { ExerciseId } from '../types/analysis.ts';
import { bulgarianSplitSquatRule } from './exercises/bulgarian_split_squat.ts';
import { cableFacePullRule } from './exercises/cable_face_pull.ts';
import { dbRdlRule } from './exercises/db_rdl.ts';
import { inclineDbCurl45Rule } from './exercises/incline_db_curl_45.ts';
import { inclineDbPress30Rule } from './exercises/incline_db_press_30.ts';
import { inclineDbRow30Rule } from './exercises/incline_db_row_30.ts';
import { latPulldownRule } from './exercises/lat_pulldown.ts';
import { overheadPressRule } from './exercises/overhead_press.ts';
import { reverseFlyRule } from './exercises/reverse_fly.ts';
import { seatedCloseGripRowRule } from './exercises/seated_close_grip_row.ts';
import { singleArmCableLateralRaiseRule } from './exercises/single_arm_cable_lateral_raise.ts';
import { standingHammerCurlRule } from './exercises/standing_hammer_curl.ts';
import type { ExerciseRule } from './types.ts';

export const EXERCISE_RULES: Readonly<Record<ExerciseId, ExerciseRule>> = {
  lat_pulldown: latPulldownRule,
  incline_db_row_30: inclineDbRow30Rule,
  reverse_fly: reverseFlyRule,
  incline_db_curl_45: inclineDbCurl45Rule,
  standing_hammer_curl: standingHammerCurlRule,
  bulgarian_split_squat: bulgarianSplitSquatRule,
  db_rdl: dbRdlRule,
  overhead_press: overheadPressRule,
  cable_face_pull: cableFacePullRule,
  seated_close_grip_row: seatedCloseGripRowRule,
  single_arm_cable_lateral_raise: singleArmCableLateralRaiseRule,
  incline_db_press_30: inclineDbPress30Rule,
};

export const ALL_EXERCISE_RULES: readonly ExerciseRule[] = Object.values(EXERCISE_RULES);

export function getExerciseRule(id: ExerciseId): ExerciseRule {
  return EXERCISE_RULES[id];
}

export {
  bulgarianSplitSquatRule,
  cableFacePullRule,
  dbRdlRule,
  inclineDbCurl45Rule,
  inclineDbPress30Rule,
  inclineDbRow30Rule,
  latPulldownRule,
  overheadPressRule,
  reverseFlyRule,
  seatedCloseGripRowRule,
  singleArmCableLateralRaiseRule,
  standingHammerCurlRule,
};
