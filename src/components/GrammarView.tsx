import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Play,
  RotateCcw,
  TrendingUp,
  Volume2,
  XCircle,
} from 'lucide-react';
import { GrammarModule, GrammarQuestion, GrammarTier, TenseMasteryStat } from '../types';
import {
  applyGrammarSessionResults,
  buildDailyMixSession,
  buildSingleTenseSession,
  getTenseAccuracyPercent,
  getTierLabel,
} from '../utils/grammarQuiz';
import { getTodayISO } from '../utils/progression';
import { speakText } from '../utils/speech';

interface GrammarViewProps {
  modules: GrammarModule[];
  grammarStats: Record<string, TenseMasteryStat>;
  dailyGrammarDate: string | null;
  dailyGrammarAttempt: number;
  seenQuestionIds: string[];
  onCompleteSession: (payload: {
    nextStats: Record<string, TenseMasteryStat>;
    seenIds: string[];
    dateISO: string;
    attempt: number;
    xpDelta: number;
    completedTenseId?: string;
    completedScore?: number;
  }) => void;
}

type ActiveQuiz = {
  mode: 'daily' | 'single';
  title: string;
  tenseId?: string;
  questions: GrammarQuestion[];
  attempt: number;
  dateISO: string;
};

function getTierBadgeStyle(tier: GrammarTier): string {
  if (tier === 'hard') return 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]';
  if (tier === 'medium') return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
  return 'bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]';
}

export const GrammarView: React.FC<GrammarViewProps> = ({
  modules,
  grammarStats,
  dailyGrammarDate,
  dailyGrammarAttempt,
  seenQuestionIds,
  onCompleteSession,
}) => {
  const [selectedId, setSelectedId] = useState<string>(modules[0].id);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  // Active quiz state
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuiz | null>(null);
  const [questionIdx, setQuestionIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Array<{ tenseId: string; isCorrect: boolean }>>([]);
  const [quizFinished, setQuizFinished] = useState(false);
  const [promotedList, setPromotedList] = useState<Array<{ tenseId: string; newTier: GrammarTier }>>([]);

  const activeModule = useMemo(
    () => modules.find((m) => m.id === selectedId) ?? modules[0],
    [modules, selectedId]
  );

  const todayISO = getTodayISO();
  const nextAttempt = dailyGrammarDate === todayISO ? dailyGrammarAttempt + 1 : 1;

  const currentQuestion = activeQuiz ? activeQuiz.questions[questionIdx] : null;
  const correctCount = answers.filter((a) => a.isCorrect).length;

  const startDailyMix = () => {
    const questions = buildDailyMixSession(
      modules,
      grammarStats,
      todayISO,
      nextAttempt,
      seenQuestionIds,
      2
    );
    setActiveQuiz({
      mode: 'daily',
      title: 'Daily Grammar Mix',
      questions,
      attempt: nextAttempt,
      dateISO: todayISO,
    });
    setQuestionIdx(0);
    setSelectedOption(null);
    setAnswers([]);
    setQuizFinished(false);
    setPromotedList([]);
  };

  const startSingleTenseQuiz = (mod: GrammarModule) => {
    const questions = buildSingleTenseSession(
      mod,
      grammarStats[mod.id],
      todayISO,
      nextAttempt,
      seenQuestionIds,
      5
    );
    setActiveQuiz({
      mode: 'single',
      title: mod.title,
      tenseId: mod.id,
      questions,
      attempt: nextAttempt,
      dateISO: todayISO,
    });
    setQuestionIdx(0);
    setSelectedOption(null);
    setAnswers([]);
    setQuizFinished(false);
    setPromotedList([]);
  };

  const handleAnswer = (option: string) => {
    if (!currentQuestion || selectedOption !== null) return;
    setSelectedOption(option);
    const isCorrect = option === currentQuestion.correctAnswer;
    setAnswers((prev) => [...prev, { tenseId: currentQuestion.tenseId, isCorrect }]);
  };

  const handleNext = () => {
    if (!activeQuiz) return;
    if (questionIdx + 1 >= activeQuiz.questions.length) {
      const { nextStats, promotedTenses } = applyGrammarSessionResults(grammarStats, answers);
      const totalRight = answers.filter((a) => a.isCorrect).length;
      const mergedSeen = [
        ...seenQuestionIds.filter((id) => !activeQuiz.questions.some((q) => q.id === id)),
        ...activeQuiz.questions.map((q) => q.id),
      ].slice(-120);

      setPromotedList(promotedTenses);
      setQuizFinished(true);
      onCompleteSession({
        nextStats,
        seenIds: mergedSeen,
        dateISO: activeQuiz.dateISO,
        attempt: activeQuiz.attempt,
        xpDelta: totalRight * 5 + 10,
        completedTenseId: activeQuiz.tenseId,
        completedScore: totalRight,
      });
    } else {
      setQuestionIdx((i) => i + 1);
      setSelectedOption(null);
    }
  };

  const closeQuiz = () => {
    setActiveQuiz(null);
    setQuizFinished(false);
    setSelectedOption(null);
    setAnswers([]);
    setPromotedList([]);
  };

  const getModuleTitle = (id: string) => modules.find((m) => m.id === id)?.title ?? id;

  // Dedicated Quiz Screen (Daily Mix or Single Tense)
  if (activeQuiz) {
    const total = activeQuiz.questions.length;
    const scorePct = total > 0 ? Math.round((correctCount / total) * 100) : 0;

    return (
      <div className="mx-auto max-w-2xl px-4 py-6 lg:py-8">
        <div className="flex items-center justify-between gap-3 mb-5">
          <button
            type="button"
            onClick={closeQuiz}
            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#64748B] hover:text-[#1E293B] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Grammar
          </button>
          <span className="text-xs font-bold text-[#64748B] tabular-nums">
            {activeQuiz.title} · #{activeQuiz.attempt}
          </span>
        </div>

        <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-7">
          {quizFinished ? (
            <div className="text-center space-y-5">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#DCFCE7] text-[#16A34A]">
                <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
              </div>

              <div>
                <h1 className="font-display text-2xl font-extrabold text-[#1E293B]">
                  {scorePct >= 80 ? 'Great Accuracy' : 'Session Complete'}
                </h1>
                <div className="mt-2 font-display text-4xl font-extrabold text-[#22C55E] tabular-nums">
                  {correctCount}/{total}
                </div>
                <div className="text-xs font-bold text-[#64748B] tabular-nums mt-1">
                  {scorePct}% accuracy
                </div>
              </div>

              {promotedList.length > 0 && (
                <div className="rounded-xl border-2 border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-left space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#16A34A]">
                    <TrendingUp className="h-4 w-4" aria-hidden="true" />
                    <span>Difficulty Level Up</span>
                  </div>
                  {promotedList.map((p) => (
                    <div key={p.tenseId} className="text-xs font-bold text-[#14532D]">
                      {getModuleTitle(p.tenseId)} → {getTierLabel(p.newTier)}
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    activeQuiz.mode === 'daily'
                      ? startDailyMix()
                      : startSingleTenseQuiz(activeModule)
                  }
                  className="flex items-center justify-center gap-2 min-h-[48px] rounded-xl bg-[#22C55E] border-b-[3px] border-[#16A34A] px-5 text-sm font-extrabold text-white active:border-b-0 active:translate-y-[3px] transition cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>{activeQuiz.mode === 'daily' ? 'Next Daily Mix' : 'Practice Again'}</span>
                </button>
                <button
                  type="button"
                  onClick={closeQuiz}
                  className="min-h-[48px] rounded-xl border-2 border-[#E2E8F0] border-b-[3px] bg-[#FAF9F6] px-5 text-sm font-bold text-[#1E293B] cursor-pointer"
                >
                  Back to Grammar
                </button>
              </div>
            </div>
          ) : currentQuestion ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#64748B] tabular-nums">
                <span>
                  Question {questionIdx + 1}/{total}
                </span>
                <span className="flex items-center gap-2">
                  <span>{getModuleTitle(currentQuestion.tenseId)}</span>
                  <span
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold ${getTierBadgeStyle(
                      currentQuestion.tier
                    )}`}
                  >
                    {getTierLabel(currentQuestion.tier)}
                  </span>
                </span>
              </div>

              <div className="h-2.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                <div
                  className="h-full bg-[#0EA5E9]"
                  style={{
                    width: `${((questionIdx + (selectedOption ? 1 : 0)) / total) * 100}%`,
                  }}
                />
              </div>

              <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#1E293B] leading-snug pt-1">
                {currentQuestion.prompt}
              </h2>

              <div className="grid grid-cols-1 gap-2.5">
                {currentQuestion.options.map((opt) => {
                  const isPicked = selectedOption === opt;
                  const isCorrect = opt === currentQuestion.correctAnswer;
                  let cls =
                    'border-[#E2E8F0] border-b-[3px] bg-[#FAF9F6] text-[#1E293B] hover:border-[#0EA5E9]';
                  if (selectedOption !== null) {
                    if (isCorrect) {
                      cls = 'border-[#22C55E] border-b-[3px] border-b-[#16A34A] bg-[#DCFCE7] text-[#14532D]';
                    } else if (isPicked) {
                      cls = 'border-[#EF4444] border-b-[3px] border-b-[#DC2626] bg-[#FEE2E2] text-[#7F1D1D]';
                    } else {
                      cls = 'border-[#E2E8F0] bg-[#FAF9F6] text-[#94A3B8]';
                    }
                  }

                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleAnswer(opt)}
                      disabled={selectedOption !== null}
                      className={`w-full flex items-center justify-between gap-3 min-h-[48px] rounded-xl border-2 px-4 py-2.5 text-left text-sm font-bold cursor-pointer disabled:cursor-default ${cls}`}
                    >
                      <span>{opt}</span>
                      {selectedOption !== null && isCorrect && (
                        <CheckCircle2 className="h-5 w-5 text-[#16A34A] shrink-0" aria-hidden="true" />
                      )}
                      {selectedOption !== null && isPicked && !isCorrect && (
                        <XCircle className="h-5 w-5 text-[#DC2626] shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] p-4 space-y-3">
                  <p className="text-sm font-semibold text-[#1E293B]">
                    {currentQuestion.explanation}
                  </p>
                  <button
                    type="button"
                    onClick={handleNext}
                    className="w-full flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-[#22C55E] border-b-[3px] border-[#16A34A] text-sm font-extrabold text-white active:border-b-0 active:translate-y-[3px] transition cursor-pointer"
                  >
                    <span>{questionIdx + 1 >= total ? 'See Results' : 'Next'}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-6 lg:py-8">
      {/* Daily Grammar Practice Hero Bar */}
      <div className="mb-6 rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#1E293B]">
            Daily Grammar Practice
          </h1>
          <div className="mt-1 text-xs font-bold text-[#64748B] tabular-nums">
            5 core tenses · {todayISO} · Set #{nextAttempt}
          </div>
        </div>
        <button
          type="button"
          onClick={startDailyMix}
          className="inline-flex items-center justify-center gap-2 min-h-[48px] rounded-xl bg-[#22C55E] border-b-[3px] border-[#16A34A] px-6 text-sm font-extrabold text-white active:border-b-0 active:translate-y-[3px] transition whitespace-nowrap cursor-pointer"
        >
          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
          <span>Start Daily Mix</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Strictly 5 Core Tenses List with Adaptive Mastery Bars */}
        <div className={`lg:col-span-5 space-y-2.5 ${mobileDetailOpen ? 'hidden lg:block' : 'block'}`}>
          {modules.map((mod) => {
            const stat = grammarStats[mod.id];
            const accuracy = getTenseAccuracyPercent(stat);
            const tier: GrammarTier = stat?.tier ?? 'easy';
            const isSelected = mod.id === selectedId;

            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => {
                  setSelectedId(mod.id);
                  setMobileDetailOpen(true);
                }}
                className={`w-full text-left rounded-2xl border-2 p-4 transition cursor-pointer ${
                  isSelected
                    ? 'border-[#0EA5E9] border-b-[3px] border-b-[#0284C7] bg-[#FFFFFF]'
                    : 'border-[#E2E8F0] border-b-[3px] bg-[#FFFFFF] hover:border-[#CBD5E1]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display text-base font-extrabold text-[#1E293B] truncate">
                      {mod.order}. {mod.title}
                    </div>
                    <div className="text-xs font-medium text-[#64748B]">{mod.titleId}</div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${getTierBadgeStyle(
                      tier
                    )}`}
                  >
                    {getTierLabel(tier)}
                  </span>
                </div>

                {/* Clean 0-100% Mastery Bar */}
                <div className="mt-3 flex items-center gap-2.5">
                  <div className="h-2 flex-1 rounded-full bg-[#E2E8F0] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${
                        accuracy >= 80 ? 'bg-[#22C55E]' : 'bg-[#0EA5E9]'
                      }`}
                      style={{ width: `${accuracy}%` }}
                    />
                  </div>
                  <span className="text-xs font-extrabold text-[#1E293B] tabular-nums w-9 text-right">
                    {accuracy}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Concise Lesson Card */}
        <div className={`lg:col-span-7 ${mobileDetailOpen ? 'block' : 'hidden lg:block'}`}>
          <button
            type="button"
            onClick={() => setMobileDetailOpen(false)}
            className="lg:hidden mb-4 flex items-center gap-1.5 text-sm font-bold text-[#0EA5E9] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            All Tenses
          </button>

          <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-6">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#E2E8F0]">
              <div>
                <h2 className="font-display text-2xl font-extrabold text-[#1E293B]">
                  {activeModule.title}
                </h2>
                <div className="text-xs font-semibold text-[#64748B] mt-0.5">
                  {activeModule.titleId}
                </div>
              </div>
              <span
                className={`rounded-md border px-2.5 py-1 text-xs font-extrabold ${getTierBadgeStyle(
                  grammarStats[activeModule.id]?.tier ?? 'easy'
                )}`}
              >
                {getTierLabel(grammarStats[activeModule.id]?.tier ?? 'easy')}
              </span>
            </div>

            {/* Formula Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5">
                <div className="text-[11px] font-bold text-[#16A34A]">Positive (+)</div>
                <div className="mt-1 font-display text-sm font-extrabold text-[#1E293B]">
                  {activeModule.formula.positive}
                </div>
              </div>
              <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5">
                <div className="text-[11px] font-bold text-[#DC2626]">Negative (−)</div>
                <div className="mt-1 font-display text-sm font-extrabold text-[#1E293B]">
                  {activeModule.formula.negative}
                </div>
              </div>
              <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] p-3.5">
                <div className="text-[11px] font-bold text-[#0284C7]">Question (?)</div>
                <div className="mt-1 font-display text-sm font-extrabold text-[#1E293B]">
                  {activeModule.formula.question}
                </div>
              </div>
            </div>

            {/* 2 Short Audio Examples */}
            <div className="space-y-2">
              <h3 className="font-display text-xs font-extrabold text-[#64748B] uppercase tracking-wide">
                Examples
              </h3>
              <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-[#FAF9F6]">
                {activeModule.examples.map((ex, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 p-3.5">
                    <div>
                      <div className="text-sm font-bold text-[#1E293B]">{ex.en}</div>
                      <div className="text-xs text-[#64748B] mt-0.5">{ex.id}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => speakText(ex.en)}
                      aria-label={`Listen to example ${i + 1}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-[#0EA5E9] hover:border-[#BAE6FD] cursor-pointer"
                    >
                      <Volume2 className="h-4 w-4 stroke-[2.3]" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* 1 Common Mistake */}
            <div className="space-y-2">
              <h3 className="font-display text-xs font-extrabold text-[#64748B] uppercase tracking-wide">
                Common Mistake
              </h3>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] p-3.5 space-y-1.5 text-sm">
                <div className="flex items-center gap-2 text-[#DC2626] font-semibold">
                  <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="line-through">{activeModule.commonMistake.wrong}</span>
                </div>
                <div className="flex items-center gap-2 text-[#16A34A] font-bold">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{activeModule.commonMistake.right}</span>
                </div>
                <p className="text-xs text-[#64748B] pt-0.5">{activeModule.commonMistake.noteId}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => startSingleTenseQuiz(activeModule)}
              className="w-full flex items-center justify-center gap-2 min-h-[48px] rounded-xl bg-[#0EA5E9] border-b-[3px] border-[#0284C7] text-sm font-extrabold text-white active:border-b-0 active:translate-y-[3px] transition cursor-pointer"
            >
              <span>Practice {activeModule.title}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
