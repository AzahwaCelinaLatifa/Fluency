import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, RotateCcw } from 'lucide-react';
import { GRAMMAR_MODULES } from './data/grammarModules';
import { TabKey, TenseMasteryStat, UserProgress, VocabDay } from './types';
import { loadOxfordDataset } from './utils/oxfordParser';
import { getCurrentCEFRLevel, getTodayISO, isLevelUnlocked, recordXPAndActivity } from './utils/progression';
import { clearProgress, loadProgress, saveProgress } from './utils/storage';
import { TopBar } from './components/TopBar';
import { BottomNav } from './components/BottomNav';
import { PathView } from './components/PathView';
import { VocabView } from './components/VocabView';
import { GrammarView } from './components/GrammarView';
import { ShadowView } from './components/ShadowView';
import { SpeakView } from './components/SpeakView';
import { SettingsModal } from './components/SettingsModal';
import { OfflineBanner } from './components/OfflineBanner';

export default function App() {
  const [progress, setProgress] = useState<UserProgress>(() => loadProgress());
  const [activeTab, setActiveTab] = useState<TabKey>('path');
  const [vocabSubMode, setVocabSubMode] = useState<'cards' | 'sentences'>('cards');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiConfigured, setApiConfigured] = useState<boolean | null>(null);

  const [days, setDays] = useState<VocabDay[]>([]);
  const [totalWords, setTotalWords] = useState(0);
  const [loadingDataset, setLoadingDataset] = useState(true);
  const [datasetError, setDatasetError] = useState<string | null>(null);

  const fetchDataset = useCallback(() => {
    setLoadingDataset(true);
    setDatasetError(null);
    loadOxfordDataset()
      .then((parsed) => {
        setDays(parsed.days);
        setTotalWords(parsed.totalWords);
        setLoadingDataset(false);
      })
      .catch((err) => {
        setDatasetError(err instanceof Error ? err.message : 'Could not load dataset.');
        setLoadingDataset(false);
      });
  }, []);

  useEffect(() => {
    fetchDataset();
  }, [fetchDataset]);

  useEffect(() => {
    saveProgress(progress);
  }, [progress]);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.apiConfigured === 'boolean') {
          setApiConfigured(data.apiConfigured);
        }
      })
      .catch(() => {
        setApiConfigured(null);
      });
  }, []);

  const cefrLevel = useMemo(
    () => (days.length > 0 ? getCurrentCEFRLevel(days, progress.masteredWordIds) : 'A1'),
    [days, progress.masteredWordIds]
  );

  const activeDayObj = useMemo(() => {
    if (days.length === 0) return null;
    const candidate = days.find((d) => d.day === progress.activeDay) ?? days[0];
    if (isLevelUnlocked(candidate.level, days, progress.masteredWordIds)) {
      return candidate;
    }
    return days[0];
  }, [days, progress.activeDay, progress.masteredWordIds]);

  const grammarMasteredCount = useMemo(
    () =>
      GRAMMAR_MODULES.filter((mod) => {
        const stat = progress.grammarStats[mod.id];
        return stat && stat.total > 0 && stat.correct / stat.total >= 0.8;
      }).length,
    [progress.grammarStats]
  );

  const handleSelectDay = (dayNumber: number) => {
    setProgress((prev) => ({ ...prev, activeDay: dayNumber }));
    setVocabSubMode('cards');
    setActiveTab('vocab');
  };

  const handleOpenDayTab = (
    dayNumber: number,
    tab: TabKey,
    subMode?: 'cards' | 'sentences'
  ) => {
    setProgress((prev) => ({ ...prev, activeDay: dayNumber }));
    if (subMode) setVocabSubMode(subMode);
    setActiveTab(tab);
  };

  const handleMarkMastered = (wordId: string) => {
    setProgress((prev) => {
      const alreadyMastered = prev.masteredWordIds.includes(wordId);
      const nextMastered = alreadyMastered
        ? prev.masteredWordIds
        : [...prev.masteredWordIds, wordId];
      const nextReview = prev.reviewWordIds.filter((id) => id !== wordId);
      const updated: UserProgress = {
        ...prev,
        masteredWordIds: nextMastered,
        reviewWordIds: nextReview,
      };
      return recordXPAndActivity(updated, alreadyMastered ? 0 : 10, getTodayISO(), alreadyMastered ? undefined : 'vocab');
    });
  };

  const handleMarkReview = (wordId: string) => {
    setProgress((prev) => {
      const nextReview = prev.reviewWordIds.includes(wordId)
        ? prev.reviewWordIds
        : [...prev.reviewWordIds, wordId];
      return {
        ...prev,
        reviewWordIds: nextReview,
      };
    });
  };

  const handleBatchComplete = (dayNumber: number, avgScore: number) => {
    setProgress((prev) => {
      const alreadyCompleted = prev.completedSentenceDays.includes(dayNumber);
      const xpBonus = Math.max(15, Math.round(avgScore * 4));
      const updated: UserProgress = {
        ...prev,
        completedSentenceDays: alreadyCompleted
          ? prev.completedSentenceDays
          : [...prev.completedSentenceDays, dayNumber],
      };
      return recordXPAndActivity(updated, xpBonus, getTodayISO(), 'vocab');
    });
  };

  const handleCompleteGrammarSession = (payload: {
    nextStats: Record<string, TenseMasteryStat>;
    seenIds: string[];
    dateISO: string;
    attempt: number;
    xpDelta: number;
    completedTenseId?: string;
    completedScore?: number;
  }) => {
    setProgress((prev) => {
      const nextScores = { ...prev.grammarQuizScores };
      if (payload.completedTenseId && typeof payload.completedScore === 'number') {
        nextScores[payload.completedTenseId] = Math.max(
          nextScores[payload.completedTenseId] ?? 0,
          payload.completedScore
        );
      }
      const updated: UserProgress = {
        ...prev,
        grammarStats: payload.nextStats,
        grammarQuizScores: nextScores,
        dailyGrammarDate: payload.dateISO,
        dailyGrammarAttempt: payload.attempt,
        seenGrammarQuestionIds: payload.seenIds,
      };
      return recordXPAndActivity(updated, payload.xpDelta, payload.dateISO, 'grammar');
    });
  };

  const handleSpeakingTurnComplete = () => {
    setProgress((prev) => recordXPAndActivity(prev, 15, getTodayISO(), 'speak'));
  };

  const handleShadowPracticed = (accuracyPercent: number) => {
    const xp = accuracyPercent >= 80 ? 10 : 5;
    setProgress((prev) => recordXPAndActivity(prev, xp, getTodayISO(), 'shadow'));
  };

  const handleToggleDemoMode = (enabled: boolean) => {
    setProgress((prev) => ({ ...prev, demoMode: enabled }));
  };

  const handleResetProgress = () => {
    const fresh = clearProgress();
    setProgress(fresh);
    setActiveTab('path');
    setVocabSubMode('cards');
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1E293B]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        streak={progress.streak}
        cefrLevel={cefrLevel}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="pb-24 lg:pb-12">
        {activeTab === 'grammar' ? (
          <GrammarView
            modules={GRAMMAR_MODULES}
            grammarStats={progress.grammarStats}
            dailyGrammarDate={progress.dailyGrammarDate}
            dailyGrammarAttempt={progress.dailyGrammarAttempt}
            seenQuestionIds={progress.seenGrammarQuestionIds}
            onCompleteSession={handleCompleteGrammarSession}
          />
        ) : loadingDataset ? (
          <div className="mx-auto max-w-md px-4 py-20 text-center">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#16A34A]" aria-hidden="true" />
            <p className="mt-3 text-sm font-bold text-[#64748B]">Loading vocabulary...</p>
          </div>
        ) : datasetError || !activeDayObj ? (
          <div className="mx-auto max-w-md px-4 py-20 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-[#EF4444]" aria-hidden="true" />
            <p className="mt-3 text-sm font-bold text-[#1E293B]">
              {datasetError ?? 'Could not load vocabulary.'}
            </p>
            <button
              type="button"
              onClick={fetchDataset}
              className="mt-4 inline-flex items-center gap-2 min-h-[44px] rounded-xl bg-[#22C55E] border-b-[3px] border-[#16A34A] px-5 text-sm font-extrabold text-white cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'path' && (
              <PathView
                days={days}
                activeDay={activeDayObj.day}
                streak={progress.streak}
                xp={progress.xp}
                dailyActivityLog={progress.dailyActivityLog ?? {}}
                dailyGrammarDate={progress.dailyGrammarDate}
                masteredWordIds={progress.masteredWordIds}
                completedSentenceDays={progress.completedSentenceDays}
                grammarMasteredCount={grammarMasteredCount}
                totalGrammarModules={GRAMMAR_MODULES.length}
                onSelectDay={handleSelectDay}
                onOpenDayTab={handleOpenDayTab}
                onSelectTab={setActiveTab}
              />
            )}

            {activeTab === 'vocab' && (
              <VocabView
                day={activeDayObj}
                subMode={vocabSubMode}
                onChangeSubMode={setVocabSubMode}
                masteredWordIds={progress.masteredWordIds}
                reviewWordIds={progress.reviewWordIds}
                demoMode={progress.demoMode}
                onMarkMastered={handleMarkMastered}
                onMarkReview={handleMarkReview}
                onBatchComplete={handleBatchComplete}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            )}

            {activeTab === 'shadow' && (
              <ShadowView day={activeDayObj} onSentencePracticed={handleShadowPracticed} />
            )}

            {activeTab === 'speak' && (
              <SpeakView
                day={activeDayObj}
                demoMode={progress.demoMode}
                onSpeakingTurnComplete={handleSpeakingTurnComplete}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            )}
          </>
        )}
      </main>

      <BottomNav activeTab={activeTab} onSelectTab={setActiveTab} />
      <OfflineBanner />

      <SettingsModal
        open={settingsOpen}
        progress={progress}
        totalWords={totalWords}
        apiConfigured={apiConfigured}
        onClose={() => setSettingsOpen(false)}
        onToggleDemoMode={handleToggleDemoMode}
        onResetProgress={handleResetProgress}
      />
    </div>
  );
}
