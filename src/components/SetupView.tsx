import { useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { DEMO_PRESETS, type DemoPreset } from '../demo/demoPresets.ts';
import {
  DISCLAIMER_TEXT_ZH,
  EXERCISE_METADATA,
  EXERCISE_METADATA_LIST,
  type ExerciseDisplayMeta,
} from '../rules/metadata.ts';
import type { ExerciseId } from '../types/analysis.ts';

type CategoryFilter = '全部' | ExerciseDisplayMeta['categoryZh'];

const CATEGORIES: readonly CategoryFilter[] = ['全部', '背部', '肩部', '手臂', '下肢', '胸部'];

export interface SetupViewProps {
  selectedExerciseId: ExerciseId;
  onSelectExercise: (id: ExerciseId) => void;
  onUploadVideo: (file: File) => void;
  onStartDemo: (preset: DemoPreset) => void;
}

export function SetupView({
  selectedExerciseId,
  onSelectExercise,
  onUploadVideo,
  onStartDemo,
}: SetupViewProps) {
  const [category, setCategory] = useState<CategoryFilter>('全部');
  const [showDemoDrawer, setShowDemoDrawer] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedMeta = EXERCISE_METADATA[selectedExerciseId];
  const filteredExercises =
    category === '全部'
      ? EXERCISE_METADATA_LIST
      : EXERCISE_METADATA_LIST.filter((ex) => ex.categoryZh === category);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validExt = /\.(mp4|mov|webm)$/i.test(file.name);
    const validMime = ['video/mp4', 'video/quicktime', 'video/webm'].includes(file.type);
    if (!validExt && !validMime) {
      setFileError('目前支援 MP4、MOV 或 WebM 影片格式，請重新選擇。');
      e.target.value = '';
      return;
    }

    setFileError(null);
    onUploadVideo(file);
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-5 pb-10">
      {/* Header */}
      <header className="pt-2">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
              LOCAL 3D POSE COACH
            </p>
            <h1 className="mt-0.5 text-2xl font-black tracking-tight text-white">
              重訓動作教練
            </h1>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-[11px] font-medium text-[#CBD5E1]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#C8FF2E]" />
            本機離線運算
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
          選擇動作並上傳訓練影片，以 3D 骨架即時計算次數、活動幅度與代償提醒。
        </p>
      </header>

      {/* Primary Action Card: Selected Exercise Shooting Guide + Upload / Demo */}
      <section className="surface-card rounded-2xl p-4" aria-label="上傳影片與範例測試">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold tracking-wide text-[#94A3B8]">
              目前選定動作
            </span>
            <h2 className="mt-0.5 text-lg font-bold text-white">{selectedMeta.nameZh}</h2>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#C8FF2E]/14 px-2.5 py-1 text-xs font-bold text-[#C8FF2E]">
            <Camera className="h-3.5 w-3.5" />
            {selectedMeta.viewHintZh}
          </span>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
          {selectedMeta.setupTipZh}
        </p>
        <p className="mt-1.5 text-[11px] text-[#94A3B8]">
          分析項目：{selectedMeta.focusSummaryZh}
        </p>

        {/* Action Buttons */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input
            ref={fileInputRef}
            id="upload-video-input"
            type="file"
            accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            id="upload-video-btn"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C8FF2E] px-4 py-3 text-sm font-extrabold text-[#0A0D12] transition hover:bg-[#d7ff62] active:scale-[0.99]"
          >
            <Upload className="h-4 w-4 stroke-[2.5]" />
            上傳影片分析
          </button>

          <button
            id="load-demo-btn"
            type="button"
            aria-expanded={showDemoDrawer}
            onClick={() => setShowDemoDrawer((prev) => !prev)}
            className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-4 py-3 text-sm font-bold text-white transition hover:bg-white/[0.13] active:scale-[0.99]"
          >
            <FlaskConical className="h-4 w-4 text-[#C8FF2E]" />
            載入範例測試
            {showDemoDrawer ? (
              <ChevronUp className="h-4 w-4 text-[#94A3B8]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#94A3B8]" />
            )}
          </button>
        </div>

        <p className="mt-2.5 text-[11px] text-[#64748B]">
          支援 MP4 / MOV / WebM・推論自動縮放至 ≤640px 並以約 18fps 處理以兼顧手機流暢度。
        </p>

        {fileError && (
          <div
            role="alert"
            className="mt-3 rounded-xl bg-[#EF4444]/15 px-3 py-2 text-xs font-medium text-[#FCA5A5]"
          >
            {fileError}
          </div>
        )}

        {/* Built-in Demo / Auto-Test Drawer */}
        {showDemoDrawer && (
          <div
            id="demo-preset-list"
            className="mt-4 flex flex-col gap-2 border-t border-white/10 pt-3.5"
          >
            <p className="text-xs font-bold text-[#CBD5E1]">
              免外部影片・直接體驗完整骨架繪製、即時提示與報告流程：
            </p>
            {DEMO_PRESETS.map((preset) => {
              const isAlertPreset = preset.id === 'low_confidence_occlusion';
              return (
                <button
                  key={preset.id}
                  id={`demo-preset-${preset.id}`}
                  type="button"
                  onClick={() => onStartDemo(preset)}
                  className="surface-subtle flex w-full cursor-pointer flex-col gap-1 rounded-xl p-3 text-left transition hover:bg-white/[0.08] active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">{preset.titleZh}</span>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        isAlertPreset
                          ? 'bg-[#EF4444]/20 text-[#FCA5A5]'
                          : preset.id === 'compensation_lat_pulldown'
                            ? 'bg-[#F59E0B]/20 text-[#FCD34D]'
                            : 'bg-[#34D399]/20 text-[#6EE7B7]'
                      }`}
                    >
                      {preset.tagZh}
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8]">{preset.subtitleZh}</p>
                  <p className="text-[11px] font-medium text-[#CBD5E1]">
                    預期結果：{preset.expectedOutcomeZh}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 12-Exercise Selector */}
      <section aria-label="選擇訓練動作" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">選擇動作（12 項）</h2>
          <span className="text-xs text-[#94A3B8]">依肌群篩選</span>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="動作分類">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat)}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-white text-[#0A0D12]'
                    : 'bg-white/[0.06] text-[#94A3B8] hover:bg-white/[0.1] hover:text-white'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2">
          {filteredExercises.map((ex) => {
            const selected = ex.id === selectedExerciseId;
            return (
              <button
                key={ex.id}
                id={`exercise-select-${ex.id}`}
                type="button"
                onClick={() => onSelectExercise(ex.id)}
                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-left transition ${
                  selected
                    ? 'bg-[#1D2634] ring-1 ring-[#C8FF2E]/70'
                    : 'bg-[#121720] hover:bg-[#171E2A]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-white">{ex.nameZh}</span>
                    <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-[#94A3B8]">
                      {ex.categoryZh}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-[#94A3B8]">{ex.viewHintZh}</p>
                </div>

                <div
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                    selected ? 'bg-[#C8FF2E] text-[#0A0D12]' : 'bg-white/[0.06] text-transparent'
                  }`}
                >
                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <footer className="pt-2 text-center text-[11px] text-[#64748B]">
        {DISCLAIMER_TEXT_ZH}
      </footer>
    </div>
  );
}
