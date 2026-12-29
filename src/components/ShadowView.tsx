import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react';
import {
  ShadowComparisonResult,
  ShadowProgress,
  ShadowTenseFilter,
  VocabDay,
} from '../types';
import {
  buildShadowDeck,
  cleanShadowSentence,
  compareShadowTranscript,
  isWordTarget,
  loadShadowProgress,
  recordShadowCompletion,
  saveShadowProgress,
  SHADOW_TENSE_OPTIONS,
  TENSE_LABELS,
} from '../utils/shadow';
import { loadEnrichmentCache } from '../utils/vocabEnrichment';
import {
  BrowserSpeechRecognition,
  getSpeechRecognitionCtor,
  isSpeechSynthesisSupported,
  pauseSpeaking,
  resumeSpeaking,
  speakUSWithCallbacks,
  stopSpeaking,
} from '../utils/speech';

interface ShadowViewProps {
  day: VocabDay;
  onSentencePracticed?: (accuracyPercent: number) => void;
}

export const ShadowView: React.FC<ShadowViewProps> = ({ day, onSentencePracticed }) => {
  const [tenseFilter, setTenseFilter] = useState<ShadowTenseFilter>('all');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [speed, setSpeed] = useState<0.75 | 1.0>(1.0);
  const [playbackState, setPlaybackState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [activeVoiceName, setActiveVoiceName] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [spokenText, setSpokenText] = useState('');
  const [comparison, setComparison] = useState<ShadowComparisonResult | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [audioSupported] = useState(() => isSpeechSynthesisSupported());
  const [shadowProgress, setShadowProgress] = useState<ShadowProgress>(() => loadShadowProgress());

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const latestTranscriptRef = useRef('');

  const fullDeck = useMemo(() => {
    const cache = loadEnrichmentCache();
    return buildShadowDeck(day, cache, 2);
  }, [day]);

  const filteredDeck = useMemo(() => {
    if (tenseFilter === 'all') return fullDeck;
    return fullDeck.filter((item) => item.tense === tenseFilter);
  }, [fullDeck, tenseFilter]);

  const currentSentence = filteredDeck[currentIndex] ?? filteredDeck[0] ?? null;
  const cleanActiveText = currentSentence ? cleanShadowSentence(currentSentence.text) : '';

  const completedSet = useMemo(
    () => new Set(shadowProgress.completedIds),
    [shadowProgress.completedIds]
  );

  useEffect(() => {
    setCurrentIndex(0);
  }, [tenseFilter, day.day]);

  useEffect(() => {
    stopSpeaking();
    recognitionRef.current?.stop();
    setPlaybackState('idle');
    setIsRecording(false);
    setInterimText('');
    setSpokenText('');
    setComparison(null);
    setMicError(null);
    latestTranscriptRef.current = '';
  }, [currentSentence?.id]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      recognitionRef.current?.stop();
    };
  }, []);

  const handlePlayPause = () => {
    if (!currentSentence || !audioSupported || !cleanActiveText) return;

    if (playbackState === 'playing') {
      pauseSpeaking();
      setPlaybackState('paused');
      return;
    }

    if (playbackState === 'paused') {
      resumeSpeaking();
      setPlaybackState('playing');
      return;
    }

    speakUSWithCallbacks(cleanActiveText, {
      rate: speed,
      onStart: (voiceName) => {
        setActiveVoiceName(voiceName);
        setPlaybackState('playing');
      },
      onEnd: () => setPlaybackState('idle'),
      onError: () => setPlaybackState('idle'),
    });
  };

  const handleSpeedChange = (nextSpeed: 0.75 | 1.0) => {
    setSpeed(nextSpeed);
    if (playbackState !== 'idle' && cleanActiveText) {
      stopSpeaking();
      speakUSWithCallbacks(cleanActiveText, {
        rate: nextSpeed,
        onStart: (voiceName) => {
          setActiveVoiceName(voiceName);
          setPlaybackState('playing');
        },
        onEnd: () => setPlaybackState('idle'),
        onError: () => setPlaybackState('idle'),
      });
    }
  };

  const evaluateAttempt = (transcript: string) => {
    if (!currentSentence || !cleanActiveText) return;
    const clean = transcript.trim();
    if (!clean) return;
    setSpokenText(clean);
    const result = compareShadowTranscript(
      cleanActiveText,
      clean,
      currentSentence.targetWords
    );
    setComparison(result);
    const updated = recordShadowCompletion(
      shadowProgress,
      currentSentence.id,
      result.accuracyPercent
    );
    setShadowProgress(updated);
    saveShadowProgress(updated);
    onSentencePracticed?.(result.accuracyPercent);
  };

  const handleToggleRecord = () => {
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMicError('Speech recognition is unavailable in this browser. Try Chrome or Edge.');
      return;
    }

    stopSpeaking();
    setPlaybackState('idle');
    setMicError(null);
    setSpokenText('');
    setInterimText('');
    setComparison(null);
    latestTranscriptRef.current = '';

    try {
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.continuous = false;
      rec.interimResults = true;

      rec.onresult = (event) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript ?? '';
          if (event.results[i].isFinal) {
            finalChunk += `${piece} `;
          } else {
            interimChunk += piece;
          }
        }
        if (finalChunk.trim()) {
          latestTranscriptRef.current = `${latestTranscriptRef.current} ${finalChunk}`.trim();
        }
        setInterimText((latestTranscriptRef.current + ' ' + interimChunk).trim());
      };

      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setMicError('Microphone access was blocked. Allow microphone permission and try again.');
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          setMicError('Could not capture audio. Please try again.');
        }
        setIsRecording(false);
      };

      rec.onend = () => {
        setIsRecording(false);
        const captured = latestTranscriptRef.current.trim();
        if (captured) {
          setInterimText('');
          evaluateAttempt(captured);
        }
      };

      recognitionRef.current = rec;
      setIsRecording(true);
      rec.start();
    } catch {
      setMicError('Could not start the microphone. Please try again.');
      setIsRecording(false);
    }
  };

  const handleTryAgain = () => {
    setSpokenText('');
    setInterimText('');
    setComparison(null);
    setMicError(null);
    latestTranscriptRef.current = '';
  };

  const handleNextSentence = () => {
    if (filteredDeck.length === 0) return;
    setCurrentIndex((prev) => (prev + 1) % filteredDeck.length);
  };

  const matchToneClass = (accuracy: number) => {
    if (accuracy >= 80) {
      return 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A34A]';
    }
    if (accuracy >= 50) {
      return 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]';
    }
    return 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC2626]';
  };

  const sentenceTokens = cleanActiveText ? cleanActiveText.split(/\s+/).filter(Boolean) : [];
  const todayCompletedCount = shadowProgress.completedIds.length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 lg:px-6 lg:py-8">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-bold text-[#64748B] tabular-nums">
            Day {day.day} · {day.level} · {day.title}
          </div>
          <h1 className="mt-0.5 font-display text-2xl font-extrabold tracking-tight text-[#1E293B]">
            Shadow
          </h1>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-1.5 text-xs font-extrabold text-[#16A34A] tabular-nums">
          <CheckCircle2 className="h-3.5 w-3.5 stroke-[2.4]" aria-hidden="true" />
          <span>{todayCompletedCount} done today</span>
        </div>
      </div>

      {/* Tense Filter Strip */}
      <div
        role="tablist"
        aria-label="Filter shadowing sentences by tense"
        className="mb-5 flex gap-2 overflow-x-auto pb-1 no-scrollbar"
      >
        {SHADOW_TENSE_OPTIONS.map((opt) => {
          const active = tenseFilter === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTenseFilter(opt.key)}
              className={`shrink-0 min-h-[36px] rounded-xl px-3.5 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#16A34A] border-b-[2px] border-[#15803D] text-white'
                  : 'border border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#1E293B]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {currentSentence ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Main Practice Card */}
          <div className="lg:col-span-7 space-y-4">
            <section className="rounded-3xl border-2 border-[#E2E8F0] border-b-[4px] bg-[#FFFFFF] p-5 sm:p-7">
              {/* Card Top Meta */}
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#64748B]">
                  <span className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F6] px-2.5 py-1 text-[#1E293B]">
                    {TENSE_LABELS[currentSentence.tense]}
                  </span>
                  <span className="tabular-nums">
                    {currentIndex + 1} / {filteredDeck.length}
                  </span>
                </div>

                {comparison && (
                  <span
                    className={`inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-extrabold tabular-nums ${matchToneClass(
                      comparison.accuracyPercent
                    )}`}
                  >
                    {comparison.accuracyPercent}% Match
                  </span>
                )}
              </div>

              {/* Target Sentence with Vocab Highlight OR Word-by-Word Match Feedback */}
              <div className="my-4 min-h-[112px] flex items-center justify-center rounded-2xl border border-[#E2E8F0] bg-[#FAF9F6] p-5 sm:p-6">
                {comparison ? (
                  <p className="text-center font-display text-xl sm:text-2xl font-extrabold leading-relaxed">
                    {comparison.words.map((token, idx) => (
                      <span
                        key={`${token.normalized}-${idx}`}
                        className={`inline-block mx-1 rounded px-1 transition-colors ${
                          token.matched
                            ? 'text-[#16A34A]'
                            : 'bg-[#FEF2F2] text-[#EF4444] underline decoration-[#EF4444]/60 decoration-2 underline-offset-4'
                        }`}
                      >
                        {token.word}
                      </span>
                    ))}
                  </p>
                ) : (
                  <p className="text-center font-display text-xl sm:text-2xl font-extrabold leading-relaxed text-[#1E293B]">
                    {sentenceTokens.map((token, idx) => {
                      const target = isWordTarget(token, currentSentence.targetWords);
                      return (
                        <span
                          key={`${token}-${idx}`}
                          className={`inline-block mx-1 ${
                            target
                              ? 'rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] px-1.5 text-[#16A34A]'
                              : ''
                          }`}
                        >
                          {token}
                        </span>
                      );
                    })}
                  </p>
                )}
              </div>

              {/* Target Word Tags */}
              {currentSentence.targetWords.length > 0 && (
                <div className="mb-5 flex flex-wrap items-center justify-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#64748B]">Target:</span>
                  {currentSentence.targetWords.slice(0, 4).map((tw) => (
                    <span
                      key={tw}
                      className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-xs font-bold text-[#16A34A]"
                    >
                      {tw}
                    </span>
                  ))}
                </div>
              )}

              {/* Listen Controls + Speed Toggle */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handlePlayPause}
                  disabled={!audioSupported}
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] rounded-2xl border-2 border-[#16A34A] border-b-[4px] border-b-[#15803D] bg-[#F0FDF4] px-5 text-sm font-extrabold text-[#16A34A] active:border-b-2 active:translate-y-0.5 disabled:opacity-50 transition cursor-pointer"
                >
                  {playbackState === 'playing' ? (
                    <>
                      <Pause className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                      <span>{playbackState === 'paused' ? 'Resume' : 'Listen'}</span>
                    </>
                  )}
                </button>

                <div
                  role="group"
                  aria-label="Playback speed"
                  className="inline-flex p-1 rounded-xl border border-[#E2E8F0] bg-[#FAF9F6]"
                >
                  <button
                    type="button"
                    onClick={() => handleSpeedChange(0.75)}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-extrabold transition cursor-pointer ${
                      speed === 0.75
                        ? 'bg-[#FFFFFF] text-[#1E293B] border border-[#E2E8F0]'
                        : 'text-[#64748B] hover:text-[#1E293B]'
                    }`}
                  >
                    0.75x Slow
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSpeedChange(1.0)}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-extrabold transition cursor-pointer ${
                      speed === 1.0
                        ? 'bg-[#FFFFFF] text-[#1E293B] border border-[#E2E8F0]'
                        : 'text-[#64748B] hover:text-[#1E293B]'
                    }`}
                  >
                    1.0x Normal
                  </button>
                </div>
              </div>

              {activeVoiceName && (
                <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[11px] font-semibold text-[#64748B]">
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="truncate max-w-[260px]">{activeVoiceName} · en-US</span>
                </div>
              )}

              {/* Imitate Mic Button */}
              <div className="mt-6 flex flex-col items-center gap-3">
                <button
                  type="button"
                  onClick={handleToggleRecord}
                  className={`flex items-center justify-center gap-2.5 w-full sm:w-auto sm:min-w-[240px] min-h-[54px] rounded-2xl px-7 text-sm font-extrabold text-white transition cursor-pointer active:translate-y-[3px] active:border-b-0 ${
                    isRecording
                      ? 'bg-[#EF4444] border-b-[4px] border-[#DC2626]'
                      : 'bg-[#16A34A] border-b-[4px] border-[#15803D]'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                      <span>Listening... Tap to Stop</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-5 w-5 stroke-[2.5]" aria-hidden="true" />
                      <span>{comparison ? 'Record Again' : 'Tap to Shadow'}</span>
                    </>
                  )}
                </button>

                {isRecording && interimText && (
                  <p className="text-xs font-semibold text-[#64748B] text-center max-w-md">
                    “{interimText}”
                  </p>
                )}

                {micError && (
                  <div
                    role="alert"
                    className="w-full flex items-center gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-semibold text-[#991B1B]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
                    <span>{micError}</span>
                  </div>
                )}

                {spokenText && !isRecording && (
                  <div className="w-full rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] px-4 py-2.5 text-center">
                    <span className="text-[11px] font-bold text-[#64748B]">You said: </span>
                    <span className="text-xs font-bold text-[#1E293B]">“{spokenText}”</span>
                  </div>
                )}
              </div>

              {/* Action Footer */}
              <div className="mt-5 grid grid-cols-2 gap-3 pt-4 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={handleTryAgain}
                  className="flex items-center justify-center gap-1.5 sm:gap-2 min-h-[46px] rounded-xl border-2 border-[#E2E8F0] border-b-[3px] bg-[#FAF9F6] px-3 sm:px-4 text-[13px] sm:text-sm font-bold text-[#1E293B] whitespace-nowrap hover:border-[#CBD5E1] active:translate-y-0.5 transition cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Try Again</span>
                </button>
                <button
                  type="button"
                  onClick={handleNextSentence}
                  className="flex items-center justify-center gap-1.5 sm:gap-2 min-h-[46px] rounded-xl bg-[#16A34A] border-b-[3px] border-[#15803D] px-3 sm:px-4 text-[13px] sm:text-sm font-extrabold text-white whitespace-nowrap active:border-b-0 active:translate-y-[3px] transition cursor-pointer"
                >
                  <span>Next Sentence</span>
                  <ArrowRight className="h-4 w-4 shrink-0 stroke-[2.6]" aria-hidden="true" />
                </button>
              </div>
            </section>
          </div>

          {/* Sentence Queue Panel */}
          <aside className="lg:col-span-5">
            <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5">
              <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
                <h2 className="font-display text-base font-extrabold text-[#1E293B]">
                  Sentences ({filteredDeck.length})
                </h2>
                <span className="text-xs font-bold text-[#64748B] tabular-nums">
                  {filteredDeck.filter((s) => completedSet.has(s.id)).length}/{filteredDeck.length}
                </span>
              </div>
              <ul className="divide-y divide-[#E2E8F0] max-h-[460px] overflow-y-auto pr-1">
                {filteredDeck.map((item, idx) => {
                  const displayLine = cleanShadowSentence(item.text);
                  const isActive = idx === currentIndex;
                  const best = shadowProgress.bestScores[item.id];
                  const done = completedSet.has(item.id);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setCurrentIndex(idx)}
                        className={`w-full flex items-start justify-between gap-3 py-3 px-2 rounded-xl text-left transition cursor-pointer ${
                          isActive ? 'bg-[#F0FDF4]' : 'hover:bg-[#FAF9F6]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-bold leading-snug ${
                              isActive ? 'text-[#16A34A]' : 'text-[#1E293B]'
                            }`}
                          >
                            {displayLine}
                          </p>
                          <div className="mt-1 text-[11px] font-semibold text-[#64748B]">
                            {TENSE_LABELS[item.tense]}
                          </div>
                        </div>
                        <div className="shrink-0 flex items-center gap-1.5 pt-0.5">
                          {done && typeof best === 'number' && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
                                best >= 80
                                  ? 'bg-[#DCFCE7] text-[#16A34A]'
                                  : 'bg-[#FEF3C7] text-[#B45309]'
                              }`}
                            >
                              <Check className="h-3 w-3 stroke-[2.8]" aria-hidden="true" />
                              {best}%
                            </span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>
        </div>
      ) : (
        <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-8 text-center">
          <p className="text-sm font-bold text-[#64748B]">
            No sentences match this tense yet.
          </p>
        </div>
      )}
    </div>
  );
};
