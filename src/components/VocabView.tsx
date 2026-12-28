import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  Mic,
  RotateCcw,
  Shuffle,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import { SentenceFeedbackItem, VocabDay, VocabEnrichment, VocabWord } from '../types';
import { getDayMastery, gradeSentencesDemo } from '../utils/progression';
import {
  buildDemoEnrichmentMap,
  getMissingWordsForDay,
  loadEnrichmentCache,
  sanitizeEnrichmentItem,
  saveEnrichmentCache,
  saveWordImageUrlToCache,
} from '../utils/vocabEnrichment';
import {
  BrowserSpeechRecognition,
  getSpeechRecognitionCtor,
  isSpeechSynthesisSupported,
  speakText,
} from '../utils/speech';
import { EnrichmentIllustration } from './EnrichmentIllustration';

interface VocabViewProps {
  day: VocabDay;
  subMode: 'cards' | 'sentences';
  onChangeSubMode: (mode: 'cards' | 'sentences') => void;
  masteredWordIds: string[];
  reviewWordIds: string[];
  demoMode: boolean;
  onMarkMastered: (wordId: string) => void;
  onMarkReview: (wordId: string) => void;
  onBatchComplete: (dayNumber: number, avgScore: number) => void;
  onOpenSettings: () => void;
}

function pickFiveWords(words: VocabWord[], seed: number): VocabWord[] {
  if (words.length <= 5) return words;
  const start = (seed * 5) % words.length;
  const result: VocabWord[] = [];
  for (let i = 0; i < 5; i++) {
    result.push(words[(start + i) % words.length]);
  }
  return result;
}

export const VocabView: React.FC<VocabViewProps> = ({
  day,
  subMode,
  onChangeSubMode,
  masteredWordIds,
  reviewWordIds,
  demoMode,
  onMarkMastered,
  onMarkReview,
  onBatchComplete,
  onOpenSettings,
}) => {
  const mastery = getDayMastery(day, masteredWordIds);
  const masteredSet = useMemo(() => new Set(masteredWordIds), [masteredWordIds]);
  const reviewSet = useMemo(() => new Set(reviewWordIds), [reviewWordIds]);

  // Flashcard session queue
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [isFlipped, setIsFlipped] = useState(false);
  const [audioSupported] = useState(() => isSpeechSynthesisSupported());

  // English-to-English enrichment cache
  const [enrichmentMap, setEnrichmentMap] = useState<Record<string, VocabEnrichment>>(() =>
    loadEnrichmentCache()
  );
  const [enriching, setEnriching] = useState(false);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const activeFetchDayRef = useRef<number | null>(null);

  // Batch sentence test state
  const [seed, setSeed] = useState(0);
  const targetWords = useMemo(() => pickFiveWords(day.words, seed), [day.words, seed]);
  const [drafts, setDrafts] = useState<string[]>(['', '', '', '', '']);
  const [feedback, setFeedback] = useState<SentenceFeedbackItem[] | null>(null);
  const [grading, setGrading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dictatingIdx, setDictatingIdx] = useState<number | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const runEnrichmentForDay = useCallback(
    async (forceRetry = false) => {
      const currentCache = loadEnrichmentCache();
      const missing = getMissingWordsForDay(day.words, currentCache);

      if (missing.length === 0) {
        setEnrichmentMap(currentCache);
        setEnrichError(null);
        return;
      }

      if (demoMode) {
        const demoItems = buildDemoEnrichmentMap(missing);
        const merged = { ...currentCache, ...demoItems };
        saveEnrichmentCache(merged);
        setEnrichmentMap(merged);
        setEnrichError(null);
        return;
      }

      if (!forceRetry && activeFetchDayRef.current === day.day) return;
      activeFetchDayRef.current = day.day;
      setEnriching(true);
      setEnrichError(null);

      try {
        const response = await fetch('/api/enrich-vocab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            level: day.level,
            dayTitle: day.title,
            words: missing.map((w) => ({
              id: w.id,
              word: w.word,
              type: w.type,
              example: w.example,
            })),
          }),
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.items)) {
          setEnrichError(data.error || 'Could not load card definitions right now.');
          return;
        }

        const latestCache = loadEnrichmentCache();
        const updates: Record<string, VocabEnrichment> = {};
        for (const rawItem of data.items as Array<Partial<VocabEnrichment> & { id?: string }>) {
          const matchWord = missing.find((w) => w.id === rawItem.id);
          if (matchWord) {
            updates[matchWord.id] = sanitizeEnrichmentItem(rawItem, matchWord);
          }
        }
        const merged = { ...latestCache, ...updates };
        saveEnrichmentCache(merged);
        setEnrichmentMap(merged);
      } catch {
        setEnrichError('Offline — showing Oxford examples.');
      } finally {
        setEnriching(false);
        activeFetchDayRef.current = null;
      }
    },
    [day, demoMode]
  );

  useEffect(() => {
    const unmastered = day.words.filter((w) => !masteredSet.has(w.id));
    const reviewFirst = [
      ...unmastered.filter((w) => reviewSet.has(w.id)),
      ...unmastered.filter((w) => !reviewSet.has(w.id)),
    ];
    setQueueIds(reviewFirst.map((w) => w.id));
    setIsFlipped(false);
    setDrafts(['', '', '', '', '']);
    setFeedback(null);
    setErrorMsg(null);
    setSeed(0);
    runEnrichmentForDay(false);
  }, [day.day]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const currentWord = useMemo(() => {
    if (queueIds.length === 0) return null;
    return day.words.find((w) => w.id === queueIds[0]) ?? null;
  }, [queueIds, day.words]);

  const currentEnrichment = useMemo(() => {
    if (!currentWord) return null;
    const cached = enrichmentMap[currentWord.id];
    if (cached) return cached;
    // Clean English-only immediate fallback while batch loads or if offline
    return sanitizeEnrichmentItem(null, currentWord);
  }, [currentWord, enrichmentMap]);

  const cachedCount = useMemo(
    () => day.words.filter((w) => Boolean(enrichmentMap[w.id])).length,
    [day.words, enrichmentMap]
  );

  const handleImageResolved = useCallback((wordId: string, imageUrl: string | null) => {
    saveWordImageUrlToCache(wordId, imageUrl);
    setEnrichmentMap((prev) => {
      const existing = prev[wordId];
      if (!existing) return prev;
      return {
        ...prev,
        [wordId]: { ...existing, imageUrl },
      };
    });
  }, []);

  const handleMastered = () => {
    if (!currentWord) return;
    onMarkMastered(currentWord.id);
    setIsFlipped(false);
    setQueueIds((prev) => prev.slice(1));
  };

  const handleNeedsReview = () => {
    if (!currentWord) return;
    onMarkReview(currentWord.id);
    setIsFlipped(false);
    setQueueIds((prev) => {
      const [, ...rest] = prev;
      return [...rest, currentWord.id];
    });
  };

  const handleRestartDeck = () => {
    setQueueIds(day.words.map((w) => w.id));
    setIsFlipped(false);
  };

  const handleShuffleSentenceWords = () => {
    setSeed((s) => s + 1);
    setDrafts(['', '', '', '', '']);
    setFeedback(null);
    setErrorMsg(null);
  };

  const toggleDictation = (idx: number) => {
    if (dictatingIdx === idx) {
      recognitionRef.current?.stop();
      setDictatingIdx(null);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMsg('Voice dictation unavailable. Type your sentence directly.');
      return;
    }
    try {
      recognitionRef.current?.stop();
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript?.trim() ?? '';
        if (transcript) {
          setDrafts((prev) => prev.map((v, i) => (i === idx ? (v ? `${v} ${transcript}` : transcript) : v)));
        }
      };
      rec.onerror = () => {
        setErrorMsg('Microphone blocked. Type your sentence instead.');
        setDictatingIdx(null);
      };
      rec.onend = () => setDictatingIdx(null);
      recognitionRef.current = rec;
      setErrorMsg(null);
      setDictatingIdx(idx);
      rec.start();
    } catch {
      setErrorMsg('Could not start microphone.');
      setDictatingIdx(null);
    }
  };

  const handleCheckAllSentences = async () => {
    setErrorMsg(null);
    const missingIdx = drafts.findIndex((d) => !d.trim());
    if (missingIdx !== -1) {
      setErrorMsg(`Fill in sentence ${missingIdx + 1} ("${targetWords[missingIdx].word}").`);
      return;
    }

    const payload = targetWords.map((w, idx) => ({
      targetWord: w.word,
      sentence: drafts[idx].trim(),
    }));

    setGrading(true);
    try {
      let results: SentenceFeedbackItem[];
      if (demoMode) {
        results = gradeSentencesDemo(payload);
      } else {
        const response = await fetch('/api/grade-sentences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dayTitle: day.title,
            level: day.level,
            sentences: payload,
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          setErrorMsg(data.error || 'Could not grade sentences right now.');
          return;
        }
        results = data.results as SentenceFeedbackItem[];
      }
      setFeedback(results);
      const avgScore =
        results.reduce((sum, item) => sum + item.score, 0) / Math.max(1, results.length);
      onBatchComplete(day.day, avgScore);
    } catch {
      setErrorMsg('Network error. Try Demo Mode in Settings.');
    } finally {
      setGrading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-3.5 sm:py-6 lg:px-6 lg:py-8">
      {/* Header + Segmented Switch */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between sm:gap-4 mb-3.5 sm:mb-6">
        <div>
          <div className="text-xs font-bold text-[#64748B] tabular-nums">
            Day {day.day} · {day.level} · {mastery.masteredCount}/{mastery.totalCount}
          </div>
          <h1 className="mt-0.5 font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[#1E293B]">
            {day.title}
          </h1>
        </div>

        <div
          role="tablist"
          aria-label="Vocabulary practice mode"
          className="grid grid-cols-2 p-1 rounded-xl bg-[#EFECE6] border border-[#E2E8F0] w-full sm:w-72 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'cards'}
            onClick={() => onChangeSubMode('cards')}
            className={`min-h-[38px] sm:min-h-[40px] rounded-lg text-sm font-bold transition whitespace-nowrap cursor-pointer ${
              subMode === 'cards'
                ? 'bg-[#FFFFFF] text-[#1E293B] border border-[#E2E8F0]'
                : 'text-[#64748B] hover:text-[#1E293B]'
            }`}
          >
            Flashcards
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'sentences'}
            onClick={() => onChangeSubMode('sentences')}
            className={`min-h-[38px] sm:min-h-[40px] rounded-lg text-sm font-bold transition whitespace-nowrap cursor-pointer ${
              subMode === 'sentences'
                ? 'bg-[#FFFFFF] text-[#1E293B] border border-[#E2E8F0]'
                : 'text-[#64748B] hover:text-[#1E293B]'
            }`}
          >
            Sentence Test
          </button>
        </div>
      </div>

      {subMode === 'cards' ? (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Interactive 3D Flashcard Deck */}
          <div className="lg:col-span-7">
            <div className="mb-1.5 sm:mb-2.5 flex items-center justify-between gap-2 text-xs font-bold text-[#64748B] tabular-nums">
              <span>{mastery.percent}% mastered</span>
              <span className="flex items-center gap-2">
                {enriching && (
                  <span className="inline-flex items-center gap-1 text-[#0EA5E9]">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Loading definitions
                  </span>
                )}
                {!enriching && enrichError && (
                  <button
                    type="button"
                    onClick={() => runEnrichmentForDay(true)}
                    className="inline-flex items-center gap-1 text-[#D97706] hover:underline cursor-pointer"
                  >
                    Retry definitions
                  </button>
                )}
                {!enriching && !enrichError && (
                  <span>{cachedCount}/{day.words.length} ready</span>
                )}
                <span>·</span>
                <span>{queueIds.length} left</span>
              </span>
            </div>
            <div className="mb-2.5 sm:mb-5 h-2.5 sm:h-3 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#22C55E] transition-[width] duration-300"
                style={{ width: `${mastery.percent}%` }}
              />
            </div>

            {currentWord && currentEnrichment ? (
              <>
                <div className="flip-perspective h-[460px] sm:h-[520px] w-full">
                  <div className={`flip-card-inner ${isFlipped ? 'is-flipped' : ''}`}>
                    {/* Front Face */}
                    <div className="flip-card-face rounded-3xl border-2 border-[#E2E8F0] border-b-[4px] bg-[#FFFFFF] p-5 sm:p-8 flex flex-col justify-between">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#64748B]">
                          {currentWord.type} · {currentWord.cefr} · {currentWord.phonetic}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            speakText(currentWord.word);
                          }}
                          disabled={!audioSupported}
                          aria-label={`Listen to ${currentWord.word}`}
                          className="flex h-10 min-w-[44px] items-center justify-center gap-1.5 rounded-xl border-2 border-[#E2E8F0] border-b-[3px] bg-[#FAF9F6] px-3 text-xs font-bold text-[#0EA5E9] hover:border-[#BAE6FD] active:translate-y-0.5 disabled:opacity-50 cursor-pointer"
                        >
                          <Volume2 className="h-4 w-4 stroke-[2.4]" aria-hidden="true" />
                          <span>Listen</span>
                        </button>
                      </div>

                      <div className="text-center py-6">
                        <div className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-[#1E293B]">
                          {currentWord.word}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsFlipped(true)}
                        className="w-full min-h-[48px] rounded-xl border-2 border-[#0EA5E9] border-b-[3px] border-b-[#0284C7] bg-[#F0F9FF] text-sm font-extrabold text-[#0284C7] active:border-b-2 active:translate-y-0.5 transition cursor-pointer"
                      >
                        Flip Card
                      </button>
                    </div>

                    {/* Back Face: English-to-English Immersion */}
                    <div className="flip-card-face flip-card-back rounded-3xl border-2 border-[#0EA5E9] border-b-[4px] border-b-[#0284C7] bg-[#FFFFFF] p-3.5 sm:p-6 flex flex-col justify-between">
                      <div className="flex items-center justify-between gap-2 shrink-0">
                        <span className="text-xs font-bold text-[#0EA5E9]">
                          {currentWord.word} · {currentWord.type}
                        </span>
                        <span className="text-xs font-medium text-[#64748B]">
                          {currentWord.phonetic}
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto py-1 sm:py-2 my-0.5 flex flex-col items-center text-center justify-center space-y-1.5 sm:space-y-2.5">
                        {/* Real Stock Photo (Wikimedia Commons -> LoremFlickr -> Pollinations -> icon + Retry) */}
                        <EnrichmentIllustration
                          key={currentWord.id}
                          wordId={currentWord.id}
                          iconName={currentEnrichment.iconName}
                          word={currentWord.word}
                          imageQuery={currentEnrichment.imageQuery}
                          cachedImageUrl={enrichmentMap[currentWord.id]?.imageUrl}
                          isFlipped={isFlipped}
                          onImageResolved={handleImageResolved}
                        />

                        {/* Simple English Definition */}
                        <p className="font-display text-sm sm:text-lg font-extrabold text-[#1E293B] leading-snug max-w-md">
                          {currentEnrichment.simpleDefinition}
                        </p>

                        {/* Example Sentence with Audio */}
                        <div className="w-full rounded-2xl border border-[#E2E8F0] bg-[#FAF9F6] p-2.5 sm:p-3 text-left">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-xs sm:text-sm font-bold text-[#1E293B] leading-snug">
                              {currentEnrichment.exampleEn}
                            </p>
                            <button
                              type="button"
                              onClick={() => speakText(currentEnrichment.exampleEn)}
                              disabled={!audioSupported}
                              aria-label="Listen to example sentence"
                              className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-[#0EA5E9] hover:border-[#BAE6FD] cursor-pointer disabled:opacity-50"
                            >
                              <Volume2 className="h-4 w-4 stroke-[2.4]" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {/* Synonym Pill Badges */}
                        {currentEnrichment.synonyms.length > 0 && (
                          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                            {currentEnrichment.synonyms.map((syn) => (
                              <span
                                key={syn}
                                className="inline-flex items-center rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-0.5 text-xs font-bold text-[#0284C7]"
                              >
                                {syn}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Subtle Visual Cue */}
                        <p className="text-[11px] sm:text-xs font-medium text-[#64748B] leading-snug max-w-sm">
                          {currentEnrichment.visualCue}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsFlipped(false)}
                        className="w-full shrink-0 min-h-[38px] sm:min-h-[42px] rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] text-xs font-bold text-[#64748B] hover:text-[#1E293B] cursor-pointer"
                      >
                        Flip Back
                      </button>
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="mt-2.5 sm:mt-5 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={handleNeedsReview}
                    className="flex items-center justify-center gap-2 min-h-[48px] sm:min-h-[52px] rounded-2xl border-2 border-[#FDE68A] border-b-[4px] border-b-[#F59E0B] bg-[#FFFBEB] px-3 sm:px-4 text-sm font-extrabold text-[#B45309] active:border-b-2 active:translate-y-0.5 transition cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                    <span>Needs Review</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleMastered}
                    className="flex items-center justify-center gap-2 min-h-[48px] sm:min-h-[52px] rounded-2xl bg-[#22C55E] border-b-[4px] border-[#16A34A] px-3 sm:px-4 text-sm font-extrabold text-white active:border-b-0 active:translate-y-[4px] transition cursor-pointer"
                  >
                    <Check className="h-5 w-5 stroke-[2.8]" aria-hidden="true" />
                    <span>Mastered</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="rounded-3xl border-2 border-[#22C55E]/60 bg-[#FFFFFF] p-8 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#DCFCE7] text-[#16A34A]">
                  <CheckCircle2 className="h-8 w-8 stroke-[2.2]" aria-hidden="true" />
                </div>
                <h2 className="mt-4 font-display text-2xl font-extrabold text-[#1E293B]">
                  Deck Complete
                </h2>
                <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
                  <button
                    type="button"
                    onClick={() => onChangeSubMode('sentences')}
                    className="min-h-[48px] rounded-xl bg-[#0EA5E9] border-b-[3px] border-[#0284C7] px-6 text-sm font-extrabold text-white cursor-pointer"
                  >
                    Sentence Test
                  </button>
                  <button
                    type="button"
                    onClick={handleRestartDeck}
                    className="min-h-[48px] rounded-xl border-2 border-[#E2E8F0] border-b-[3px] bg-[#FAF9F6] px-6 text-sm font-bold text-[#1E293B] cursor-pointer"
                  >
                    Review Again
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Complete Word Reference List */}
          <aside className="lg:col-span-5">
            <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5">
              <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
                <h2 className="font-display text-base font-extrabold text-[#1E293B]">
                  Words ({day.words.length})
                </h2>
              </div>
              <ul className="divide-y divide-[#E2E8F0] max-h-[500px] overflow-y-auto pr-1">
                {day.words.map((w) => {
                  const isDone = masteredSet.has(w.id);
                  const needsRev = !isDone && reviewSet.has(w.id);
                  const enriched = enrichmentMap[w.id];
                  return (
                    <li key={w.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-[#1E293B] truncate">
                            {w.word}
                          </span>
                          <span className="text-[11px] font-semibold text-[#64748B]">
                            {w.type}
                          </span>
                        </div>
                        <div className="text-xs text-[#64748B] truncate">
                          {enriched ? enriched.simpleDefinition : w.phonetic}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {isDone && (
                          <span className="text-[11px] font-bold text-[#16A34A]">Mastered</span>
                        )}
                        {needsRev && (
                          <span className="text-[11px] font-bold text-[#D97706]">Review</span>
                        )}
                        <button
                          type="button"
                          onClick={() => speakText(w.word)}
                          aria-label={`Pronounce ${w.word}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FAF9F6] text-[#64748B] hover:text-[#0EA5E9] cursor-pointer"
                        >
                          <Volume2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>
        </div>
      ) : (
        /* Batch Sentence Test Mode */
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-3.5">
              <span className="text-xs font-bold text-[#64748B]">
                {demoMode ? 'Demo check' : '5-sentence batch'}
              </span>
              <button
                type="button"
                onClick={handleShuffleSentenceWords}
                className="flex items-center gap-1.5 min-h-[38px] rounded-xl border-2 border-[#E2E8F0] bg-[#FAF9F6] px-3 text-xs font-bold text-[#1E293B] hover:border-[#CBD5E1] cursor-pointer whitespace-nowrap"
              >
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                New 5
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border-2 border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm font-semibold text-[#991B1B]"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-[#EF4444]" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
                {/Demo Mode/i.test(errorMsg) && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="self-start sm:self-center shrink-0 rounded-lg border border-[#FCA5A5] bg-[#FFFFFF] px-3 py-1.5 text-xs font-bold text-[#991B1B] cursor-pointer"
                  >
                    Settings
                  </button>
                )}
              </div>
            )}

            <div className="space-y-4">
              {targetWords.map((w, idx) => {
                const itemFeedback = feedback?.[idx];
                const isDictating = dictatingIdx === idx;
                return (
                  <div
                    key={w.id}
                    className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-4 sm:p-5"
                  >
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <div>
                        <label
                          htmlFor={`sentence-${idx}`}
                          className="font-display text-base font-extrabold text-[#1E293B]"
                        >
                          {idx + 1}. {w.word}
                        </label>
                        <span className="ml-2 text-xs font-medium text-[#64748B]">
                          {w.type}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleDictation(idx)}
                        aria-label={isDictating ? `Stop dictating sentence ${idx + 1}` : `Dictate sentence ${idx + 1}`}
                        className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold cursor-pointer ${
                          isDictating
                            ? 'border-[#EF4444] bg-[#FEF2F2] text-[#EF4444]'
                            : 'border-[#E2E8F0] bg-[#FAF9F6] text-[#64748B] hover:text-[#0EA5E9]'
                        }`}
                      >
                        {isDictating ? (
                          <>
                            <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                            Stop
                          </>
                        ) : (
                          <>
                            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                            Dictate
                          </>
                        )}
                      </button>
                    </div>

                    <textarea
                      id={`sentence-${idx}`}
                      rows={2}
                      value={drafts[idx]}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDrafts((prev) => prev.map((d, i) => (i === idx ? val : d)));
                      }}
                      placeholder={`Write a sentence using "${w.word}"...`}
                      className="w-full rounded-xl border-2 border-[#E2E8F0] bg-[#FAF9F6] p-3 text-sm font-medium text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#0EA5E9] focus:bg-[#FFFFFF] focus:outline-none"
                    />

                    {itemFeedback && (
                      <div className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={`flex items-center gap-1.5 text-xs font-extrabold ${
                              itemFeedback.usedProperly ? 'text-[#16A34A]' : 'text-[#DC2626]'
                            }`}
                          >
                            {itemFeedback.usedProperly ? (
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <XCircle className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span>{itemFeedback.usedProperly ? 'Used properly' : 'Needs fix'}</span>
                          </div>
                          <span className="font-display text-sm font-extrabold text-[#1E293B] tabular-nums">
                            {itemFeedback.score}/10
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                          <div className="rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] p-2.5">
                            <div className="font-bold text-[#64748B]">Grammar fix</div>
                            <div className="mt-0.5 font-semibold text-[#1E293B]">
                              {itemFeedback.grammarFix}
                            </div>
                          </div>
                          <div className="rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] p-2.5">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-[#0EA5E9]">Natural version</span>
                              <button
                                type="button"
                                onClick={() => speakText(itemFeedback.naturalAlternative)}
                                aria-label="Listen to natural sentence"
                                className="text-[#0EA5E9] hover:text-[#0284C7] cursor-pointer"
                              >
                                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                            <div className="mt-0.5 font-semibold text-[#1E293B]">
                              {itemFeedback.naturalAlternative}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleCheckAllSentences}
              disabled={grading}
              className="w-full flex items-center justify-center gap-2 min-h-[52px] rounded-2xl bg-[#22C55E] border-b-[4px] border-[#16A34A] px-6 text-sm font-extrabold text-white active:border-b-0 active:translate-y-[4px] disabled:opacity-60 transition cursor-pointer"
            >
              {grading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Checking...</span>
                </>
              ) : (
                <span>Check All Sentences</span>
              )}
            </button>
          </div>

          <aside className="lg:col-span-4 lg:sticky lg:top-20">
            <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5 space-y-3">
              <h2 className="font-display text-sm font-extrabold text-[#1E293B]">Score</h2>
              {feedback ? (
                <div className="text-center rounded-xl bg-[#FAF9F6] border border-[#E2E8F0] p-4">
                  <div className="font-display text-3xl font-extrabold text-[#22C55E] tabular-nums">
                    {(feedback.reduce((sum, f) => sum + f.score, 0) / feedback.length).toFixed(1)}
                    <span className="text-lg text-[#64748B]">/10</span>
                  </div>
                </div>
              ) : (
                <div className="text-center rounded-xl bg-[#FAF9F6] border border-[#E2E8F0] p-4 text-xs font-bold text-[#64748B]">
                  {drafts.filter((d) => d.trim()).length}/5 ready
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
