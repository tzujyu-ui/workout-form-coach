import { useCallback, useEffect, useState } from 'react';
import { AnalysisView, type AnalysisSource } from './components/AnalysisView.tsx';
import { ReportView } from './components/ReportView.tsx';
import { SetupView } from './components/SetupView.tsx';
import type { DemoPreset } from './demo/demoPresets.ts';
import type { ExerciseId, SetReport } from './types/analysis.ts';

type AppScreen = 'setup' | 'analyzing' | 'report';

export default function App() {
  const [screen, setScreen] = useState<AppScreen>('setup');
  const [selectedExerciseId, setSelectedExerciseId] =
    useState<ExerciseId>('bulgarian_split_squat');
  const [analysisSource, setAnalysisSource] = useState<AnalysisSource | null>(null);
  const [analysisRunKey, setAnalysisRunKey] = useState(0);
  const [report, setReport] = useState<SetReport | null>(null);

  // Clean up object URL when replacing video source or unmounting
  useEffect(() => {
    return () => {
      if (analysisSource?.type === 'video') {
        URL.revokeObjectURL(analysisSource.objectUrl);
      }
    };
  }, [analysisSource]);

  const handleUploadVideo = useCallback((file: File) => {
    const objectUrl = URL.createObjectURL(file);
    setReport(null);
    setAnalysisSource({ type: 'video', file, objectUrl });
    setAnalysisRunKey((k) => k + 1);
    setScreen('analyzing');
  }, []);

  const handleStartDemo = useCallback((preset: DemoPreset) => {
    setSelectedExerciseId(preset.exerciseId);
    setReport(null);
    setAnalysisSource({ type: 'demo', preset });
    setAnalysisRunKey((k) => k + 1);
    setScreen('analyzing');
  }, []);

  const handleAnalysisComplete = useCallback((finalReport: SetReport) => {
    setReport(finalReport);
    setScreen('report');
  }, []);

  const handleReanalyze = useCallback(() => {
    if (!analysisSource) {
      setScreen('setup');
      return;
    }
    setReport(null);
    setAnalysisRunKey((k) => k + 1);
    setScreen('analyzing');
  }, [analysisSource]);

  const handleChangeExercise = useCallback(() => {
    setReport(null);
    setScreen('setup');
  }, []);

  return (
    <div className="min-h-dvh bg-[#0A0D12] text-[#F4F7FB]">
      <main className="mx-auto w-full max-w-[430px] px-4 py-4 sm:max-w-[480px]">
        {screen === 'setup' && (
          <SetupView
            selectedExerciseId={selectedExerciseId}
            onSelectExercise={setSelectedExerciseId}
            onUploadVideo={handleUploadVideo}
            onStartDemo={handleStartDemo}
          />
        )}

        {screen === 'analyzing' && analysisSource && (
          <AnalysisView
            key={analysisRunKey}
            exerciseId={selectedExerciseId}
            source={analysisSource}
            onComplete={handleAnalysisComplete}
            onBack={handleChangeExercise}
          />
        )}

        {screen === 'report' && report && (
          <ReportView
            report={report}
            onReanalyze={handleReanalyze}
            onChangeExercise={handleChangeExercise}
          />
        )}
      </main>
    </div>
  );
}
