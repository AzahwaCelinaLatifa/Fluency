import {
  CEFRLevel,
  DailyActivityEntry,
  SentenceFeedbackItem,
  SentenceSubmissionItem,
  SpeechMetrics,
  UserProgress,
  VocabDay,
} from '../types';

export const MASTERY_THRESHOLD = 0.8;
export const FILLER_WORDS = ['um', 'uh', 'like', 'er'] as const;

export function getTodayISO(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDayMastery(day: VocabDay, masteredWordIds: string[]): {
  masteredCount: number;
  totalCount: number;
  ratio: number;
  percent: number;
  meetsThreshold: boolean;
} {
  const masteredSet = new Set(masteredWordIds);
  const totalCount = day.words.length;
  const masteredCount = day.words.filter((w) => masteredSet.has(w.id)).length;
  const ratio = totalCount === 0 ? 0 : masteredCount / totalCount;
  const percent = Math.round(ratio * 100);
  return {
    masteredCount,
    totalCount,
    ratio,
    percent,
    meetsThreshold: ratio >= MASTERY_THRESHOLD,
  };
}

const LEVEL_SEQUENCE: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];

export function isLevelUnlocked(
  level: CEFRLevel,
  days: VocabDay[],
  masteredWordIds: string[]
): boolean {
  const targetIdx = LEVEL_SEQUENCE.indexOf(level);
  if (targetIdx <= 0) return targetIdx === 0;

  for (let i = 0; i < targetIdx; i++) {
    const prevLevel = LEVEL_SEQUENCE[i];
    const prevDays = days.filter((d) => d.level === prevLevel);
    if (prevDays.length === 0) return false;
    if (!prevDays.every((d) => getDayMastery(d, masteredWordIds).meetsThreshold)) {
      return false;
    }
  }
  return true;
}

export function getPreviousLevel(level: CEFRLevel): CEFRLevel | null {
  const idx = LEVEL_SEQUENCE.indexOf(level);
  return idx > 0 ? LEVEL_SEQUENCE[idx - 1] : null;
}

export function getCurrentCEFRLevel(days: VocabDay[], masteredWordIds: string[]): CEFRLevel {
  let highest: CEFRLevel = 'A1';
  for (const level of LEVEL_SEQUENCE) {
    if (isLevelUnlocked(level, days, masteredWordIds)) {
      highest = level;
    } else {
      break;
    }
  }
  return highest;
}

export function getLevelMasterySummary(
  level: CEFRLevel,
  days: VocabDay[],
  masteredWordIds: string[]
): {
  completedDays: number;
  totalDays: number;
  percent: number;
  unlocked: boolean;
} {
  const levelDays = days.filter((d) => d.level === level);
  const completedDays = levelDays.filter((d) => getDayMastery(d, masteredWordIds).meetsThreshold).length;
  const totalWords = levelDays.reduce((acc, d) => acc + d.words.length, 0);
  const masteredWords = levelDays.reduce(
    (acc, d) => acc + getDayMastery(d, masteredWordIds).masteredCount,
    0
  );
  return {
    completedDays,
    totalDays: levelDays.length,
    percent: totalWords === 0 ? 0 : Math.round((masteredWords / totalWords) * 100),
    unlocked: isLevelUnlocked(level, days, masteredWordIds),
  };
}

export function updateStreakForActivity(
  currentStreak: number,
  lastActiveDate: string | null,
  todayISO: string = getTodayISO()
): { streak: number; lastActiveDate: string } {
  if (lastActiveDate === todayISO) {
    return { streak: Math.max(1, currentStreak), lastActiveDate: todayISO };
  }
  if (!lastActiveDate) {
    return { streak: 1, lastActiveDate: todayISO };
  }
  const prev = new Date(`${lastActiveDate}T00:00:00`);
  const today = new Date(`${todayISO}T00:00:00`);
  const diffDays = Math.round((today.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 1) {
    return { streak: currentStreak + 1, lastActiveDate: todayISO };
  }
  return { streak: 1, lastActiveDate: todayISO };
}

export type ActivityPillar = 'vocab' | 'grammar' | 'shadow' | 'speak';

export function recordXPAndActivity(
  progress: UserProgress,
  xpDelta: number,
  todayISO: string = getTodayISO(),
  pillar?: ActivityPillar
): UserProgress {
  const streakUpdate = updateStreakForActivity(progress.streak, progress.lastActiveDate, todayISO);
  const existingLog = progress.dailyActivityLog ?? {};
  const todayEntry: DailyActivityEntry = existingLog[todayISO] ?? {
    xp: 0,
    vocab: 0,
    grammar: 0,
    shadow: 0,
    speak: 0,
  };
  const nextEntry: DailyActivityEntry = {
    xp: todayEntry.xp + Math.max(0, xpDelta),
    vocab: todayEntry.vocab + (pillar === 'vocab' ? 1 : 0),
    grammar: todayEntry.grammar + (pillar === 'grammar' ? 1 : 0),
    shadow: todayEntry.shadow + (pillar === 'shadow' ? 1 : 0),
    speak: todayEntry.speak + (pillar === 'speak' ? 1 : 0),
  };
  return {
    ...progress,
    xp: Math.max(0, progress.xp + xpDelta),
    streak: streakUpdate.streak,
    lastActiveDate: streakUpdate.lastActiveDate,
    dailyActivityLog: {
      ...existingLog,
      [todayISO]: nextEntry,
    },
  };
}

export interface WeeklyBarPoint {
  dateISO: string;
  label: string;
  xp: number;
  isToday: boolean;
  active: boolean;
}

export function getWeeklyActivityBars(
  dailyActivityLog: Record<string, DailyActivityEntry> = {},
  todayShadowCount = 0,
  todayISO: string = getTodayISO()
): WeeklyBarPoint[] {
  const anchor = new Date(`${todayISO}T12:00:00`);
  const dayOfWeek = anchor.getDay(); // 0=Sun, 1=Mon, ...
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() + mondayOffset);
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return labels.map((label, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    const iso = getTodayISO(d);
    const entry = dailyActivityLog[iso];
    const isToday = iso === todayISO;
    const baseXp = entry?.xp ?? 0;
    const effectiveXp = isToday ? Math.max(baseXp, todayShadowCount * 5) : baseXp;
    const totalActions =
      (entry?.vocab ?? 0) +
      (entry?.grammar ?? 0) +
      (entry?.shadow ?? 0) +
      (entry?.speak ?? 0) +
      (isToday ? todayShadowCount : 0);
    return {
      dateISO: iso,
      label,
      xp: effectiveXp,
      isToday,
      active: effectiveXp > 0 || totalActions > 0,
    };
  });
}

export function getLevelGoalXP(xp: number): {
  stage: number;
  currentStageXP: number;
  stageCap: number;
  percent: number;
} {
  const stageCap = 200;
  const stage = Math.floor(xp / stageCap) + 1;
  const currentStageXP = xp % stageCap;
  return {
    stage,
    currentStageXP,
    stageCap,
    percent: Math.min(100, Math.round((currentStageXP / stageCap) * 100)),
  };
}

export function calculateSpeechMetrics(transcript: string, durationSeconds: number): SpeechMetrics {
  const cleaned = transcript.trim();
  const tokens = cleaned ? cleaned.toLowerCase().match(/[a-z']+/g) ?? [] : [];
  const wordCount = tokens.length;
  const safeDurationMinutes = Math.max(durationSeconds, 1) / 60;
  const wpm = wordCount === 0 ? 0 : Math.min(280, Math.round(wordCount / safeDurationMinutes));

  const fillerBreakdown: Record<string, number> = {};
  let fillerCount = 0;
  for (const filler of FILLER_WORDS) {
    const count = tokens.filter((t) => t === filler).length;
    if (count > 0) {
      fillerBreakdown[filler] = count;
      fillerCount += count;
    }
  }

  return {
    wordCount,
    wpm,
    fillerCount,
    fillerBreakdown,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function detectBonusWords(transcript: string, bonusWords: string[]): string[] {
  if (!transcript.trim()) return [];
  const lower = transcript.toLowerCase();
  return bonusWords.filter((word) => {
    const target = word.trim().toLowerCase();
    if (!target) return false;
    const stem = target.split(' ')[0];
    const phrasePattern = new RegExp(`\\b${escapeRegex(target)}(?:s|es|ed|ing)?\\b`, 'i');
    if (phrasePattern.test(lower)) return true;
    // Allow simple root match for single verbs/nouns (e.g. "waking" matching "wake up" isn't skipped unfairly)
    if (target.includes(' ') && stem.length >= 4) {
      const stemPattern = new RegExp(`\\b${escapeRegex(stem)}(?:s|es|ed|ing)?\\b`, 'i');
      return stemPattern.test(lower);
    }
    return false;
  });
}

export function gradeSentencesDemo(
  items: SentenceSubmissionItem[]
): SentenceFeedbackItem[] {
  return items.map((item) => {
    const trimmed = item.sentence.trim();
    const targetLower = item.targetWord.toLowerCase();
    const usedProperly = trimmed.toLowerCase().includes(targetLower) && trimmed.split(/\s+/).length >= 4;
    const startsWithCap = /^[A-Z]/.test(trimmed);
    const endsWithPunct = /[.!?]$/.test(trimmed);

    const normalized =
      (startsWithCap ? trimmed : trimmed.charAt(0).toUpperCase() + trimmed.slice(1)) +
      (endsWithPunct ? '' : '.');

    let score = 6;
    if (usedProperly) score += 2;
    if (startsWithCap && endsWithPunct) score += 1;
    if (trimmed.split(/\s+/).length >= 7) score += 1;
    score = Math.max(1, Math.min(10, score));

    const feedbackId = usedProperly
      ? startsWithCap && endsWithPunct
        ? `Mode Demo: Kata "${item.targetWord}" sudah dipakai dengan jelas. Struktur kalimat dasar terlihat rapi.`
        : `Mode Demo: Kata "${item.targetWord}" sudah masuk. Perhatikan huruf kapital di awal dan tanda titik di akhir kalimat.`
      : `Mode Demo: Pastikan kata "${item.targetWord}" muncul langsung di dalam kalimat minimal 4 kata.`;

    return {
      targetWord: item.targetWord,
      sentence: trimmed,
      usedProperly,
      grammarFix: normalized,
      naturalAlternative: usedProperly
        ? normalized
        : `I usually try to use "${item.targetWord}" naturally in my daily routine.`,
      feedbackId,
      score,
    };
  });
}

export function coachReplyDemo(
  transcript: string,
  dayTitle: string,
  bonusWordsUsed: string[],
  metrics: SpeechMetrics
): { feedbackId: string; followUpEn: string } {
  const fillerNote =
    metrics.fillerCount > 0
      ? `Terdeteksi ${metrics.fillerCount} kata jeda (${Object.keys(metrics.fillerBreakdown).join(', ')}). Coba ambil napas singkat sebagai pengganti jeda.`
      : 'Aliran bicaramu terdengar bersih tanpa kata jeda berlebihan.';
  const bonusNote =
    bonusWordsUsed.length > 0
      ? `Bagus sekali! Kamu berhasil memakai kosakata target: ${bonusWordsUsed.join(', ')}.`
      : `Coba selipkan minimal satu kata bonus di jawaban berikutnya untuk memperkaya kalimatmu.`;

  return {
    feedbackId: `Mode Demo: ${bonusNote} ${fillerNote} (${metrics.wordCount} kata, ${metrics.wpm} WPM).`,
    followUpEn: `That sounds interesting for ${dayTitle}! Could you share one more specific detail about how that usually goes for you?`,
  };
}
