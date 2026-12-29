import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import { CoachMessage, VocabDay } from '../types';
import {
  calculateSpeechMetrics,
  coachReplyDemo,
  detectBonusWords,
} from '../utils/progression';
import {
  BrowserSpeechRecognition,
  getSpeechRecognitionCtor,
  speakText,
} from '../utils/speech';

interface SpeakViewProps {
  day: VocabDay;
  demoMode: boolean;
  onSpeakingTurnComplete: () => void;
  onOpenSettings: () => void;
}

export const SpeakView: React.FC<SpeakViewProps> = ({
  day,
  demoMode,
  onSpeakingTurnComplete,
  onOpenSettings,
}) => {
  const bonusWords = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const w of day.words) {
      const key = w.word.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(w.word);
      }
      if (result.length >= 5) break;
    }
    return result;
  }, [day.words]);

  const [messages, setMessages] = useState<CoachMessage[]>([
    {
      id: `starter-${day.day}`,
      role: 'tutor',
      text: day.speakingStarter,
      timestamp: 'Now',
    },
  ]);
  const [transcript, setTranscript] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [micWarning, setMicWarning] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  useEffect(() => {
    setMessages([
      {
        id: `starter-${day.day}`,
        role: 'tutor',
        text: day.speakingStarter,
        timestamp: 'Now',
      },
    ]);
    setTranscript('');
    setElapsedSeconds(0);
    setErrorMsg(null);
    setMicWarning(null);
    stopRecording();
  }, [day.day]);

  useEffect(() => {
    return () => {
      stopRecording();
    };
  }, []);

  const stopRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setIsRecording(false);
  };

  const startRecording = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMicWarning(
        'Voice recognition is unavailable in this browser. Type your answer below to practice with the coach.'
      );
      inputRef.current?.focus();
      return;
    }

    setMicWarning(null);
    setErrorMsg(null);
    try {
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.continuous = true;
      rec.interimResults = true;

      let committed = transcript.trim();
      if (committed) committed += ' ';

      rec.onresult = (event) => {
        let interim = '';
        let newlyFinal = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const chunk = event.results[i][0]?.transcript ?? '';
          if (event.results[i].isFinal) {
            newlyFinal += chunk;
          } else {
            interim += chunk;
          }
        }
        if (newlyFinal) {
          committed += newlyFinal;
        }
        setTranscript(`${committed}${interim}`.trim());
      };

      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'permission-denied') {
          setMicWarning(
            'Microphone access was denied. Enable microphone permissions or type your reply below.'
          );
        } else if (event.error !== 'aborted') {
          setMicWarning(
            'Could not capture voice right now. You can type or edit your answer in the box below.'
          );
        }
        stopRecording();
      };

      rec.onend = () => {
        stopRecording();
      };

      recognitionRef.current = rec;
      startTimeRef.current = Date.now();
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        if (startTimeRef.current !== null) {
          setElapsedSeconds(Math.max(1, Math.floor((Date.now() - startTimeRef.current) / 1000)));
        }
      }, 500);
      rec.start();
    } catch {
      setMicWarning('Microphone could not start. Please type your reply below.');
      stopRecording();
    }
  };

  const liveBonusUsed = useMemo(
    () => detectBonusWords(transcript, bonusWords),
    [transcript, bonusWords]
  );

  // Estimate speaking duration cleanly for typed or short inputs
  const effectiveDuration = useMemo(() => {
    if (elapsedSeconds >= 2) return elapsedSeconds;
    const words = transcript.trim() ? transcript.trim().split(/\s+/).length : 0;
    return Math.max(1, Math.round(words / 2)); // ~120 wpm baseline if typed
  }, [elapsedSeconds, transcript]);

  const liveMetrics = useMemo(
    () => calculateSpeechMetrics(transcript, effectiveDuration),
    [transcript, effectiveDuration]
  );

  const sessionBonusUsed = useMemo(() => {
    const used = new Set<string>(liveBonusUsed);
    for (const msg of messages) {
      if (msg.role === 'user' && msg.bonusWordsUsed) {
        for (const w of msg.bonusWordsUsed) used.add(w);
      }
    }
    return bonusWords.filter((w) => used.has(w));
  }, [messages, liveBonusUsed, bonusWords]);

  const lastUserMetrics = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user' && messages[i].metrics) {
        return messages[i].metrics!;
      }
    }
    return null;
  }, [messages]);

  const displayMetrics = transcript.trim() ? liveMetrics : (lastUserMetrics ?? liveMetrics);

  const handleSend = async () => {
    if (isRecording) stopRecording();
    const cleaned = transcript.trim();
    if (!cleaned) {
      setErrorMsg('Speak or type at least one sentence before sending.');
      return;
    }
    setErrorMsg(null);

    const userMsg: CoachMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: cleaned,
      metrics: liveMetrics,
      bonusWordsUsed: liveBonusUsed,
      timestamp: 'Just now',
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setTranscript('');
    setElapsedSeconds(0);
    setSending(true);

    try {
      let reply: { feedbackId: string; followUpEn: string };
      if (demoMode) {
        reply = coachReplyDemo(cleaned, day.title, liveBonusUsed, liveMetrics);
      } else {
        const response = await fetch('/api/speak-coach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: cleaned,
            dayTitle: day.title,
            level: day.level,
            bonusWords,
            history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          setErrorMsg(data.error || 'Could not reach the speaking coach.');
          setSending(false);
          return;
        }
        reply = { feedbackId: data.feedbackId, followUpEn: data.followUpEn };
      }

      const tutorMsg: CoachMessage = {
        id: `t-${Date.now()}`,
        role: 'tutor',
        text: reply.followUpEn,
        feedbackId: reply.feedbackId,
        timestamp: 'Just now',
      };
      setMessages((prev) => [...prev, tutorMsg]);
      onSpeakingTurnComplete();
      speakText(reply.followUpEn);
    } catch {
      setErrorMsg(
        'Network error while sending your reply. Check your connection or switch on Demo Mode in Settings.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleResetChat = () => {
    stopRecording();
    setMessages([
      {
        id: `starter-${Date.now()}`,
        role: 'tutor',
        text: day.speakingStarter,
        timestamp: 'Now',
      },
    ]);
    setTranscript('');
    setElapsedSeconds(0);
    setErrorMsg(null);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-6 lg:py-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-6">
        <div>
          <div className="text-xs font-semibold text-[#64748B]">
            Day {day.day} · {day.level}
          </div>
          <h1 className="mt-0.5 font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#1E293B]">
            Speaking Coach
          </h1>
        </div>
        <button
          type="button"
          onClick={handleResetChat}
          className="self-start sm:self-auto flex items-center gap-1.5 min-h-[40px] rounded-xl border-2 border-[#E2E8F0] bg-[#FFFFFF] px-4 text-xs font-bold text-[#1E293B] hover:border-[#CBD5E1] active:scale-[0.97] transition cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          New Chat
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left Column: Bonus Words, Metrics & Mic Control */}
        <section className="lg:col-span-5 space-y-4">
          {/* Bonus Words */}
          <div className="rounded-3xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5">
            <h2 className="font-display text-sm font-extrabold text-[#1E293B]">
              Bonus Words ({sessionBonusUsed.length}/{bonusWords.length})
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {bonusWords.map((word) => {
                const hit = sessionBonusUsed.includes(word);
                return (
                  <span
                    key={word}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                      hit
                        ? 'border-[#16A34A] bg-[#DCFCE7] text-[#166534]'
                        : 'border-[#E2E8F0] bg-[#FAF9F6] text-[#64748B]'
                    }`}
                  >
                    {hit && <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />}
                    {word}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Real-time Speech Metrics */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-3 text-center">
              <div className="font-display text-2xl font-extrabold text-[#1E293B] tabular-nums">
                {displayMetrics.wpm}
              </div>
              <div className="text-[11px] font-semibold text-[#64748B]">WPM</div>
            </div>
            <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-3 text-center">
              <div className="font-display text-2xl font-extrabold text-[#1E293B] tabular-nums">
                {displayMetrics.wordCount}
              </div>
              <div className="text-[11px] font-semibold text-[#64748B]">Words</div>
            </div>
            <div className="rounded-2xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-3 text-center">
              <div
                className={`font-display text-2xl font-extrabold tabular-nums ${
                  displayMetrics.fillerCount > 0 ? 'text-[#B45309]' : 'text-[#16A34A]'
                }`}
              >
                {displayMetrics.fillerCount}
              </div>
              <div className="text-[11px] font-semibold text-[#64748B]">Fillers</div>
            </div>
          </div>

          {/* Tactile Microphone Control + Editable Transcript */}
          <div className="rounded-3xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5 space-y-4">
            {!speechSupported && !micWarning && (
              <p className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs font-semibold text-[#92400E]">
                Mic unavailable — type below.
              </p>
            )}
            {micWarning && (
              <p
                role="status"
                className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs font-semibold text-[#92400E]"
              >
                {micWarning}
              </p>
            )}

            <button
              type="button"
              onClick={() => (isRecording ? stopRecording() : startRecording())}
              className={`w-full flex items-center justify-center gap-2.5 min-h-[54px] rounded-2xl text-sm font-extrabold text-white transition active:border-b-0 active:translate-y-[4px] cursor-pointer ${
                isRecording
                  ? 'bg-[#EF4444] border-b-[4px] border-[#DC2626]'
                  : 'bg-[#0EA5E9] border-b-[4px] border-[#0284C7]'
              }`}
            >
              {isRecording ? (
                <>
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Stop Speaking ({elapsedSeconds}s)</span>
                </>
              ) : (
                <>
                  <Mic className="h-5 w-5 stroke-[2.3]" aria-hidden="true" />
                  <span>Tap to Speak</span>
                </>
              )}
            </button>

            <div>
              <label htmlFor="speak-transcript" className="sr-only">
                Your spoken or typed reply
              </label>
              <textarea
                ref={inputRef}
                id="speak-transcript"
                rows={3}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="Speak or type your reply..."
                className="w-full rounded-xl border-2 border-[#E2E8F0] bg-[#FAF9F6] p-3 text-sm font-medium text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#16A34A] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs font-semibold text-[#991B1B]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444] mt-0.5" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
                {/Demo Mode/i.test(errorMsg) && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="self-start rounded-lg border border-[#FCA5A5] bg-[#FFFFFF] px-2.5 py-1 text-xs font-bold text-[#991B1B] cursor-pointer"
                  >
                    Open Settings
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleSend}
              disabled={sending}
              className="w-full flex items-center justify-center gap-2 min-h-[48px] rounded-2xl bg-[#22C55E] border-b-[4px] border-[#16A34A] text-sm font-extrabold text-white active:border-b-0 active:translate-y-[4px] disabled:opacity-60 transition cursor-pointer"
            >
              {sending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Coach is replying...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 stroke-[2.3]" aria-hidden="true" />
                  <span>Send to Coach</span>
                </>
              )}
            </button>
          </div>
        </section>

        {/* Right Column: Conversational Tutor History */}
        <section className="lg:col-span-7">
          <div className="rounded-3xl border-2 border-[#E2E8F0] bg-[#FFFFFF] p-5 min-h-[420px] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h2 className="font-display text-base font-extrabold text-[#1E293B]">
                Conversation
              </h2>
              <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                {messages.length} {messages.length === 1 ? 'message' : 'messages'}
              </span>
            </div>

            <div className="mt-4 flex-1 space-y-4">
              {messages.map((msg) =>
                msg.role === 'tutor' ? (
                  <div key={msg.id} className="max-w-[92%] space-y-2">
                    {msg.feedbackId && (
                      <div className="rounded-2xl border border-[#E2E8F0] bg-[#FAF9F6] px-4 py-2.5 text-xs font-medium text-[#64748B] leading-relaxed">
                        <span className="font-bold text-[#1E293B]">Feedback: </span>
                        {msg.feedbackId}
                      </div>
                    )}
                    <div className="rounded-2xl border-2 border-[#BAE6FD] bg-[#F0F9FF] px-4 py-3.5">
                      <p className="text-sm font-bold text-[#1E293B] leading-relaxed">
                        {msg.text}
                      </p>
                      <div className="mt-2.5 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => speakText(msg.text)}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#0284C7] hover:underline cursor-pointer"
                        >
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Listen
                        </button>
                        <button
                          type="button"
                          onClick={() => inputRef.current?.focus()}
                          className="text-xs font-bold text-[#16A34A] hover:underline cursor-pointer"
                        >
                          Reply
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[90%] rounded-2xl border-2 border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3">
                      <p className="text-sm font-bold text-[#1E293B] leading-relaxed">
                        {msg.text}
                      </p>
                      {msg.metrics && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#64748B] tabular-nums">
                          <span>{msg.metrics.wpm} WPM</span>
                          <span aria-hidden="true">·</span>
                          <span>{msg.metrics.fillerCount} fillers</span>
                          {msg.bonusWordsUsed && msg.bonusWordsUsed.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#16A34A]">
                                Used: {msg.bonusWordsUsed.join(', ')}
                              </span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
