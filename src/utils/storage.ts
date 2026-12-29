import { DailyActivityEntry, GrammarTier, TenseMasteryStat, UserProgress } from '../types';
import { getTodayISO } from './progression';

export const STORAGE_KEY = 'fluencyos_progress_v1';

const VALID_TIERS = new Set<GrammarTier>(['easy', 'medium', 'hard']);

export function createDefaultProgress(): UserProgress {
  return {
    activeDay: 1,
    masteredWordIds: [],
    reviewWordIds: [],
    grammarQuizScores: {},
    grammarStats: {},
    dailyGrammarDate: null,
    dailyGrammarAttempt: 0,
    seenGrammarQuestionIds: [],
    completedSentenceDays: [],
    xp: 0,
    streak: 1,
    lastActiveDate: getTodayISO(),
    demoMode: false,
    dailyActivityLog: {},
  };
}

function sanitizeGrammarStats(raw: unknown): Record<string, TenseMasteryStat> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, TenseMasteryStat> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const stat = val as Partial<TenseMasteryStat> | null;
    if (!stat || typeof stat !== 'object') continue;
    const correct = typeof stat.correct === 'number' && Number.isFinite(stat.correct) ? Math.max(0, stat.correct) : 0;
    const total = typeof stat.total === 'number' && Number.isFinite(stat.total) ? Math.max(correct, stat.total) : correct;
    const tier: GrammarTier = stat.tier && VALID_TIERS.has(stat.tier) ? stat.tier : 'easy';
    result[key] = {
      correct,
      total,
      tier,
      lastScore: typeof stat.lastScore === 'number' ? stat.lastScore : undefined,
    };
  }
  return result;
}

function sanitizeDailyActivityLog(raw: unknown): Record<string, DailyActivityEntry> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, DailyActivityEntry> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(-60);
  for (const [dateKey, val] of entries) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !val || typeof val !== 'object') continue;
    const item = val as Partial<DailyActivityEntry>;
    const cleanNum = (n: unknown) =>
      typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    result[dateKey] = {
      xp: cleanNum(item.xp),
      vocab: cleanNum(item.vocab),
      grammar: cleanNum(item.grammar),
      shadow: cleanNum(item.shadow),
      speak: cleanNum(item.speak),
    };
  }
  return result;
}

export function loadProgress(): UserProgress {
  const fallback = createDefaultProgress();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<UserProgress>;
    return {
      activeDay:
        typeof parsed.activeDay === 'number' && parsed.activeDay >= 1 && parsed.activeDay <= 1000
          ? parsed.activeDay
          : 1,
      masteredWordIds: Array.isArray(parsed.masteredWordIds)
        ? parsed.masteredWordIds.filter((id): id is string => typeof id === 'string')
        : [],
      reviewWordIds: Array.isArray(parsed.reviewWordIds)
        ? parsed.reviewWordIds.filter((id): id is string => typeof id === 'string')
        : [],
      grammarQuizScores:
        parsed.grammarQuizScores && typeof parsed.grammarQuizScores === 'object'
          ? parsed.grammarQuizScores
          : {},
      grammarStats: sanitizeGrammarStats(parsed.grammarStats),
      dailyGrammarDate: typeof parsed.dailyGrammarDate === 'string' ? parsed.dailyGrammarDate : null,
      dailyGrammarAttempt:
        typeof parsed.dailyGrammarAttempt === 'number' && parsed.dailyGrammarAttempt >= 0
          ? Math.floor(parsed.dailyGrammarAttempt)
          : 0,
      seenGrammarQuestionIds: Array.isArray(parsed.seenGrammarQuestionIds)
        ? parsed.seenGrammarQuestionIds.filter((id): id is string => typeof id === 'string').slice(-120)
        : [],
      completedSentenceDays: Array.isArray(parsed.completedSentenceDays)
        ? parsed.completedSentenceDays.filter((d): d is number => typeof d === 'number')
        : [],
      xp: typeof parsed.xp === 'number' && Number.isFinite(parsed.xp) ? Math.max(0, parsed.xp) : 0,
      streak: typeof parsed.streak === 'number' && parsed.streak >= 1 ? parsed.streak : 1,
      lastActiveDate: typeof parsed.lastActiveDate === 'string' ? parsed.lastActiveDate : fallback.lastActiveDate,
      demoMode: Boolean(parsed.demoMode),
      dailyActivityLog: sanitizeDailyActivityLog(parsed.dailyActivityLog),
    };
  } catch {
    return fallback;
  }
}

export function saveProgress(progress: UserProgress): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearProgress(): UserProgress {
  const fresh = createDefaultProgress();
  saveProgress(fresh);
  return fresh;
}
