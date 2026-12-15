import type { ExerciseId } from '../types/analysis.ts';

export interface ExerciseDisplayMeta {
  id: ExerciseId;
  nameZh: string;
  categoryZh: '背部' | '肩部' | '手臂' | '下肢' | '胸部';
  viewHintZh: string;
  focusSummaryZh: string;
  setupTipZh: string;
}

export const EXERCISE_METADATA: Readonly<Record<ExerciseId, ExerciseDisplayMeta>> = {
  lat_pulldown: {
    id: 'lat_pulldown',
    nameZh: '寬握高位下拉',
    categoryZh: '背部',
    viewHintZh: '建議正面拍攝',
    focusSummaryZh: '肩內收幅度・左右同步・聳肩・軀幹晃動',
    setupTipZh: '鏡頭置於正前方與胸口同高，確保雙手高舉時手腕與髖部皆完整入鏡。',
  },
  incline_db_row_30: {
    id: 'incline_db_row_30',
    nameZh: '30° 俯身斜板啞鈴划船',
    categoryZh: '背部',
    viewHintZh: '建議側面拍攝',
    focusSummaryZh: '肩伸展與肘屈曲幅度・胸離斜板・頭部後仰',
    setupTipZh: '鏡頭置於正側面與斜板同高，完整拍到耳朵、肩膀、手肘、手腕與髖部。',
  },
  reverse_fly: {
    id: 'reverse_fly',
    nameZh: '反向飛鳥',
    categoryZh: '肩部',
    viewHintZh: '建議背面或斜後拍攝',
    focusSummaryZh: '肩水平外展・左右同步・聳肩・手肘過度彎曲',
    setupTipZh: '鏡頭置於正後方或斜後方 45°，完整保留雙臂展開後的左右空間。',
  },
  incline_db_curl_45: {
    id: 'incline_db_curl_45',
    nameZh: '45° 上斜啞鈴彎舉',
    categoryZh: '手臂',
    viewHintZh: '建議側面拍攝',
    focusSummaryZh: '肘屈曲全幅度・上臂前甩・頭部前探',
    setupTipZh: '鏡頭置於正側面，確保垂放手臂的手腕與靠背上的頭肩清楚可見。',
  },
  standing_hammer_curl: {
    id: 'standing_hammer_curl',
    nameZh: '站姿錘式彎舉',
    categoryZh: '手臂',
    viewHintZh: '建議側面或斜前拍攝',
    focusSummaryZh: '肘屈曲全幅度・軀幹後仰借力・上臂晃動',
    setupTipZh: '側面拍攝最能偵測軀幹後仰；斜前 45° 拍攝可同時檢查雙臂同步。',
  },
  bulgarian_split_squat: {
    id: 'bulgarian_split_squat',
    nameZh: '保加利亞分腿蹲',
    categoryZh: '下肢',
    viewHintZh: '建議側面拍攝（單側）',
    focusSummaryZh: '前腳膝髖深度・軀幹前傾穩定・頭部低垂',
    setupTipZh: '鏡頭置於前腳對應的側面，全身從頭到腳踝需完整入鏡。',
  },
  db_rdl: {
    id: 'db_rdl',
    nameZh: '啞鈴羅馬尼亞硬拉',
    categoryZh: '下肢',
    viewHintZh: '建議側面拍攝',
    focusSummaryZh: '髖鉸鏈角度・膝微彎鎖定・頸椎中立不抬頭',
    setupTipZh: '鏡頭置於正側面與髖部同高，保持頭、肩、髖、膝、踝無器材遮擋。',
  },
  overhead_press: {
    id: 'overhead_press',
    nameZh: '推肩',
    categoryZh: '肩部',
    viewHintZh: '建議正面拍攝',
    focusSummaryZh: '推起鎖定與下放幅度・左右同步・聳肩・身體側傾',
    setupTipZh: '鏡頭置於正前方並留足上方空間，確保手臂完全推直時雙腕不出鏡。',
  },
  cable_face_pull: {
    id: 'cable_face_pull',
    nameZh: '繩索面拉',
    categoryZh: '肩部',
    viewHintZh: '建議側面或斜側拍攝',
    focusSummaryZh: '拉至臉部高度與肘高・身體後仰借力・頭前伸',
    setupTipZh: '鏡頭置於側面或斜側，清楚拍到頭部、肩膀、手肘與拉動終點位置。',
  },
  seated_close_grip_row: {
    id: 'seated_close_grip_row',
    nameZh: '坐姿窄握划船',
    categoryZh: '背部',
    viewHintZh: '建議側面拍攝',
    focusSummaryZh: '手肘後拉幅度・軀幹前後搖擺・聳肩',
    setupTipZh: '鏡頭置於正側面與軀幹同高，避免器械支架擋住手肘與肩膀。',
  },
  single_arm_cable_lateral_raise: {
    id: 'single_arm_cable_lateral_raise',
    nameZh: '龍門架單臂側平舉',
    categoryZh: '肩部',
    viewHintZh: '建議正面或背面拍攝（單側）',
    focusSummaryZh: '外展達肩平・聳肩・軀幹對側側傾',
    setupTipZh: '鏡頭置於正前或正後方，保留操作側手臂完全側平舉的畫面寬度。',
  },
  incline_db_press_30: {
    id: 'incline_db_press_30',
    nameZh: '30° 上斜啞鈴臥推',
    categoryZh: '胸部',
    viewHintZh: '建議側面或斜前拍攝',
    focusSummaryZh: '手肘下放與推起幅度・聳肩・抬頭離椅',
    setupTipZh: '鏡頭置於斜前或側面，確保頭、肩、肘、腕與斜板靠背完整可見。',
  },
};

export const EXERCISE_METADATA_LIST: readonly ExerciseDisplayMeta[] =
  Object.values(EXERCISE_METADATA);

export const DISCLAIMER_TEXT_ZH = '僅供訓練參考，不能取代專業教練或醫療建議。';
