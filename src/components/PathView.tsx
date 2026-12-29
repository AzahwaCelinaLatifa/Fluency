import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Check,
  Layers,
  Lock,
  Mic,
  Search,
  X,
} from 'lucide-react';
import { CEFRLevel, DailyActivityEntry, TabKey, VocabDay } from '../types';
import { CEFR_ORDER, LEVEL_LABELS } from '../utils/oxfordParser';
import {
  getDayMastery,
  getLevelMasterySummary,
  getPreviousLevel,
  isLevelUnlocked,
} from '../utils/progression';

interface PathViewProps {
  days: VocabDay[];
  activeDay: number;
  streak?: number;
  xp?: number;
  dailyActivityLog?: Record<string, DailyActivityEntry>;
  dailyGrammarDate?: string | null;
  masteredWordIds: string[];
  completedSentenceDays: number[];
  grammarMasteredCount: number;
  totalGrammarModules: number;
  onSelectDay: (dayNumber: number) => void;
  onOpenDayTab: (dayNumber: number, tab: TabKey, subMode?: 'cards' | 'sentences') => void;
  onSelectTab?: (tab: TabKey) => void;
}

function ProgressRing({ percent, locked, completed }: { percent: number; locked: boolean; completed: boolean }) {
  const size = 44;
  const stroke = 4;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(100, percent) / 100);
  const strokeColor = locked ? '#CBD5E1' : completed ? '#16A34A' : '#16A34A';

  return (
    <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#E2E8F0" strokeWidth={stroke} />
      {!locked && percent > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      )}
    </svg>
  );
}

export const PathView: React.FC<PathViewProps> = ({
  days,
  activeDay,
  masteredWordIds,
  grammarMasteredCount,
  totalGrammarModules,
  onSelectDay,
  onOpenDayTab,
}) => {
  const currentDayObj = days.find((d) => d.day === activeDay) ?? days[0];
  const [selectedLevel, setSelectedLevel] = useState<CEFRLevel>(currentDayObj?.level ?? 'A1');
  const [searchQuery, setSearchQuery] = useState('');
  const [lockedNotice, setLockedNotice] = useState<string | null>(null);

  const currentMastery = getDayMastery(currentDayObj, masteredWordIds);
  const totalWords = useMemo(() => days.reduce((acc, d) => acc + d.words.length, 0), [days]);

  const availableLevels = useMemo(
    () => CEFR_ORDER.filter((lvl) => days.some((d) => d.level === lvl)),
    [days]
  );

  const levelSummaries = useMemo(() => {
    const map = {} as Record<CEFRLevel, ReturnType<typeof getLevelMasterySummary> & { wordCount: number; days: VocabDay[] }>;
    for (const lvl of CEFR_ORDER) {
      const levelDays = days.filter((d) => d.level === lvl);
      map[lvl] = {
        ...getLevelMasterySummary(lvl, days, masteredWordIds),
        wordCount: levelDays.reduce((acc, d) => acc + d.words.length, 0),
        days: levelDays,
      };
    }
    return map;
  }, [days, masteredWordIds]);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const displayedDays = useMemo(() => {
    if (!trimmedQuery) return levelSummaries[selectedLevel]?.days ?? [];
    return days.filter((day) => {
      if (String(day.day) === trimmedQuery || `day ${day.day}` === trimmedQuery) return true;
      if (day.title.toLowerCase().includes(trimmedQuery)) return true;
      return day.words.some((w) => w.word.toLowerCase().includes(trimmedQuery));
    });
  }, [days, levelSummaries, selectedLevel, trimmedQuery]);

  const activeLevelMeta = levelSummaries[selectedLevel];
  const prevLevel = getPreviousLevel(selectedLevel);
  const overallPercent = totalWords > 0 ? Math.round((masteredWordIds.length / totalWords) * 100) : 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-6 lg:py-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        <section className="lg:col-span-7">
          {/* Header + Single-Line Progress Strip */}
          <div className="mb-5 space-y-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#1E293B]">
                Learning Path
              </h1>
              <span className="text-xs font-bold text-[#64748B] tabular-nums whitespace-nowrap">
                {masteredWordIds.length.toLocaleString()}/{totalWords.toLocaleString()} words · {grammarMasteredCount}/{totalGrammarModules} tenses
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#16A34A] transition-[width] duration-300"
                style={{ width: `${overallPercent}%` }}
              />
            </div>
          </div>

          {/* CEFR Level Tabs */}
          <div
            role="tablist"
            aria-label="CEFR levels"
            className="grid grid-cols-5 gap-1 p-1 rounded-2xl bg-[#EFECE6] border border-[#E2E8F0] mb-4"
          >
            {availableLevels.map((lvl) => {
              const info = levelSummaries[lvl];
              const active = !trimmedQuery && selectedLevel === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedLevel(lvl);
                    setLockedNotice(null);
                  }}
                  className={`flex flex-col items-center justify-center min-h-[48px] rounded-xl px-1.5 py-1 transition cursor-pointer ${
                    active
                      ? 'bg-[#FFFFFF] border border-[#E2E8F0] border-b-[3px] border-b-[#16A34A] text-[#1E293B]'
                      : 'text-[#64748B] hover:text-[#1E293B]'
                  }`}
                >
                  <span className="flex items-center gap-1 font-display text-sm font-extrabold">
                    {!info.unlocked && <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />}
                    {lvl}
                  </span>
                  <span className="text-[10px] font-bold tabular-nums text-[#64748B]">
                    {info.totalDays}d
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search */}
          <div className="relative mb-4">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search word or day (e.g. airport, 12)"
              aria-label="Search vocabulary words or day numbers"
              className="w-full min-h-[44px] rounded-xl border-2 border-[#E2E8F0] bg-[#FFFFFF] pl-10 pr-10 text-sm font-semibold text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#16A34A] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center text-[#64748B] hover:text-[#1E293B] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Level Header */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E2E8F0] text-xs font-bold text-[#64748B] tabular-nums">
            {trimmedQuery ? (
              <>
                <span>{displayedDays.length} matches</span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-[#16A34A] hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </>
            ) : (
              <>
                <span className="text-[#1E293B]">
                  {selectedLevel} · {LEVEL_LABELS[selectedLevel]}
                </span>
                <span className="flex items-center gap-1">
                  {!activeLevelMeta.unlocked && <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
                  {activeLevelMeta.unlocked
                    ? `${activeLevelMeta.completedDays}/${activeLevelMeta.totalDays} done`
                    : `Finish ${prevLevel} (80%)`}
                </span>
              </>
            )}
          </div>

          {lockedNotice && (
            <div
              role="status"
              className="mt-3 flex items-center justify-between gap-3 rounded-xl border-2 border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs font-bold text-[#92400E]"
            >
              <span className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {lockedNotice}
              </span>
              <button
                type="button"
                onClick={() => setLockedNotice(null)}
                className="text-[#B45309] hover:underline cursor-pointer shrink-0"
              >
                OK
              </button>
            </div>
          )}

          {/* Day Cards */}
          {displayedDays.length === 0 ? (
            <div className="mt-5 rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-6 text-center text-sm font-bold text-[#64748B]">
              No matching words or days.
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {displayedDays.map((day) => {
                const unlocked = isLevelUnlocked(day.level, days, masteredWordIds);
                const mastery = getDayMastery(day, masteredWordIds);
                const isActive = day.day === activeDay;
                const reqPrev = getPreviousLevel(day.level);

                return (
                  <button
                    key={day.day}
                    type="button"
                    onClick={() => {
                      if (!unlocked) {
                        setLockedNotice(`Reach 80% in every ${reqPrev ?? 'previous'} day to unlock ${day.level}.`);
                        return;
                      }
                      setLockedNotice(null);
                      onSelectDay(day.day);
                    }}
                    aria-label={
                      unlocked
                        ? `Day ${day.day} (${day.level}): ${day.title}, ${mastery.percent}% mastered`
                        : `Locked Day ${day.day} (${day.level}): ${day.title}`
                    }
                    className={`relative w-full flex items-center gap-3 rounded-2xl border-2 p-3 text-left transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A34A] ${
                      !unlocked
                        ? 'border-[#E2E8F0] bg-[#FAF9F6] opacity-75 hover:opacity-100'
                        : isActive
                          ? 'border-[#16A34A] border-b-[4px] border-b-[#15803D] bg-[#FFFFFF]'
                          : mastery.meetsThreshold
                            ? 'border-[#22C55E]/60 border-b-[3px] border-b-[#16A34A] bg-[#FFFFFF]'
                            : 'border-[#E2E8F0] border-b-[3px] bg-[#FFFFFF] hover:border-[#CBD5E1] active:translate-y-0.5'
                    }`}
                  >
                    <div className="relative h-[44px] w-[44px] shrink-0 flex items-center justify-center">
                      <ProgressRing
                        percent={mastery.percent}
                        locked={!unlocked}
                        completed={mastery.meetsThreshold}
                      />
                      <div
                        className={`h-[30px] w-[30px] rounded-full flex items-center justify-center ${
                          !unlocked
                            ? 'bg-[#E2E8F0] text-[#64748B]'
                            : mastery.meetsThreshold || isActive
                              ? 'bg-[#16A34A] text-white'
                              : 'bg-[#FAF9F6] text-[#1E293B]'
                        }`}
                      >
                        {!unlocked ? (
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : mastery.meetsThreshold ? (
                          <Check className="h-4 w-4 stroke-[2.8]" aria-hidden="true" />
                        ) : (
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold text-[#64748B] tabular-nums">
                        Day {day.day} · {day.level}
                      </div>
                      <div className="font-display text-sm font-extrabold text-[#1E293B] truncate">
                        {day.title}
                      </div>
                    </div>

                    <span
                      className={`shrink-0 font-display text-xs font-extrabold tabular-nums ${
                        !unlocked
                          ? 'text-[#94A3B8]'
                          : mastery.meetsThreshold
                            ? 'text-[#16A34A]'
                            : 'text-[#64748B]'
                      }`}
                    >
                      {unlocked ? `${mastery.masteredCount}/${mastery.totalCount}` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Active Day Focus Card */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20">
          <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between text-xs font-bold text-[#64748B] tabular-nums">
              <span>{currentDayObj.level} · Day {currentDayObj.day}</span>
              <span>{currentMastery.masteredCount}/{currentMastery.totalCount} mastered</span>
            </div>

            <h2 className="font-display text-2xl font-extrabold text-[#1E293B]">
              {currentDayObj.title}
            </h2>

            <div className="h-3 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#16A34A] transition-[width] duration-300"
                style={{ width: `${currentMastery.percent}%` }}
              />
            </div>

            <button
              type="button"
              onClick={() => onOpenDayTab(currentDayObj.day, 'vocab', 'cards')}
              className="w-full flex items-center justify-center gap-2 min-h-[48px] rounded-xl bg-[#16A34A] border-b-[3px] border-[#15803D] px-5 text-sm font-extrabold text-white active:border-b-0 active:translate-y-[3px] transition cursor-pointer"
            >
              <Layers className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
              <span>Practice Flashcards</span>
              <ArrowRight className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
            </button>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenDayTab(currentDayObj.day, 'vocab', 'sentences')}
                className="flex flex-col items-center justify-center gap-1 min-h-[52px] rounded-xl border-2 border-[#E2E8F0] bg-[#FAF9F6] px-2 text-xs font-bold text-[#1E293B] hover:border-[#CBD5E1] cursor-pointer"
              >
                <Layers className="h-4 w-4 text-[#16A34A]" aria-hidden="true" />
                <span>Sentences</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDayTab(currentDayObj.day, 'shadow')}
                className="flex flex-col items-center justify-center gap-1 min-h-[52px] rounded-xl border-2 border-[#E2E8F0] bg-[#FAF9F6] px-2 text-xs font-bold text-[#1E293B] hover:border-[#CBD5E1] cursor-pointer"
              >
                <AudioLines className="h-4 w-4 text-[#16A34A]" aria-hidden="true" />
                <span>Shadow</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDayTab(currentDayObj.day, 'speak')}
                className="flex flex-col items-center justify-center gap-1 min-h-[52px] rounded-xl border-2 border-[#E2E8F0] bg-[#FAF9F6] px-2 text-xs font-bold text-[#1E293B] hover:border-[#CBD5E1] cursor-pointer"
              >
                <Mic className="h-4 w-4 text-[#16A34A]" aria-hidden="true" />
                <span>Speak</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDayTab(currentDayObj.day, 'grammar')}
                className="flex flex-col items-center justify-center gap-1 min-h-[52px] rounded-xl border-2 border-[#E2E8F0] bg-[#FAF9F6] px-2 text-xs font-bold text-[#1E293B] hover:border-[#CBD5E1] cursor-pointer"
              >
                <BookOpen className="h-4 w-4 text-[#16A34A]" aria-hidden="true" />
                <span>Grammar</span>
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
