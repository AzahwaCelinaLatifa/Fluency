import { GrammarModule, GrammarQuestion, GrammarTier, TenseMasteryStat } from '../types';

export const TIER_ORDER: GrammarTier[] = ['easy', 'medium', 'hard'];
export const PROMOTION_ACCURACY = 0.8;
export const MIN_ANSWERS_FOR_PROMOTION = 3;

export function getTierLabel(tier: GrammarTier): string {
  if (tier === 'hard') return 'Hard';
  if (tier === 'medium') return 'Medium';
  return 'Easy';
}

export function getNextTier(tier: GrammarTier): GrammarTier {
  if (tier === 'easy') return 'medium';
  if (tier === 'medium') return 'hard';
  return 'hard';
}

export function getTenseAccuracyPercent(stat?: TenseMasteryStat): number {
  if (!stat || stat.total <= 0) return 0;
  return Math.round((stat.correct / stat.total) * 100);
}

/**
 * Deterministic string hash -> mulberry32 PRNG so each YYYY-MM-DD + attempt
 * produces a fresh, repeatable-for-testing shuffle order.
 */
function hashSeed(seedText: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedText: string): () => number {
  let state = hashSeed(seedText) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], seedText: string): T[] {
  const rng = createRng(seedText);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function pickFromTierPreferringUnseen(
  pool: GrammarQuestion[],
  tier: GrammarTier,
  seenIds: Set<string>,
  count: number,
  seedText: string
): GrammarQuestion[] {
  const tierPool = pool.filter((q) => q.tier === tier);
  const unseen = seededShuffle(
    tierPool.filter((q) => !seenIds.has(q.id)),
    `${seedText}-unseen-${tier}`
  );
  const seen = seededShuffle(
    tierPool.filter((q) => seenIds.has(q.id)),
    `${seedText}-seen-${tier}`
  );

  const picked: GrammarQuestion[] = [];
  for (const q of [...unseen, ...seen]) {
    if (picked.length >= count) break;
    picked.push(q);
  }

  // Fallback to other tiers if pool ever runs short
  if (picked.length < count) {
    const remaining = seededShuffle(
      pool.filter((q) => !picked.some((p) => p.id === q.id)),
      `${seedText}-fallback-${tier}`
    );
    for (const q of remaining) {
      if (picked.length >= count) break;
      picked.push(q);
    }
  }
  return picked;
}

/**
 * Daily rotating mix across all 5 core tenses (default 10 questions: 2 per tense).
 * Uses each tense's current adaptive difficulty tier and avoids repeating recently seen questions.
 */
export function buildDailyMixSession(
  modules: GrammarModule[],
  stats: Record<string, TenseMasteryStat>,
  dateISO: string,
  attempt: number,
  seenQuestionIds: string[],
  perTense = 2
): GrammarQuestion[] {
  const seenSet = new Set(seenQuestionIds);
  const seedBase = `daily-${dateISO}-${attempt}`;
  const selected: GrammarQuestion[] = [];

  for (const mod of modules) {
    const tier: GrammarTier = stats[mod.id]?.tier ?? 'easy';
    const picks = pickFromTierPreferringUnseen(
      mod.questions,
      tier,
      seenSet,
      perTense,
      `${seedBase}-${mod.id}`
    );
    for (const q of picks) {
      selected.push(q);
    }
  }

  return seededShuffle(selected, `${seedBase}-order`);
}

/**
 * Single-tense practice session (default 5 questions at the user's current adaptive tier).
 */
export function buildSingleTenseSession(
  mod: GrammarModule,
  stat: TenseMasteryStat | undefined,
  dateISO: string,
  attempt: number,
  seenQuestionIds: string[],
  count = 5
): GrammarQuestion[] {
  const tier: GrammarTier = stat?.tier ?? 'easy';
  const seenSet = new Set(seenQuestionIds);
  const seedBase = `single-${mod.id}-${dateISO}-${attempt}`;
  return pickFromTierPreferringUnseen(mod.questions, tier, seenSet, count, seedBase);
}

/**
 * Apply quiz results per tense and escalate tier Easy -> Medium -> Hard
 * when accuracy reaches >= 80%.
 */
export function applyGrammarSessionResults(
  currentStats: Record<string, TenseMasteryStat>,
  answers: Array<{ tenseId: string; isCorrect: boolean }>
): {
  nextStats: Record<string, TenseMasteryStat>;
  promotedTenses: Array<{ tenseId: string; newTier: GrammarTier }>;
} {
  const nextStats: Record<string, TenseMasteryStat> = { ...currentStats };
  const sessionTallies: Record<string, { correct: number; total: number }> = {};

  for (const ans of answers) {
    if (!sessionTallies[ans.tenseId]) {
      sessionTallies[ans.tenseId] = { correct: 0, total: 0 };
    }
    sessionTallies[ans.tenseId].total += 1;
    if (ans.isCorrect) sessionTallies[ans.tenseId].correct += 1;
  }

  const promotedTenses: Array<{ tenseId: string; newTier: GrammarTier }> = [];

  for (const [tenseId, tally] of Object.entries(sessionTallies)) {
    const prev = nextStats[tenseId] ?? { correct: 0, total: 0, tier: 'easy' as GrammarTier };
    const correct = prev.correct + tally.correct;
    const total = prev.total + tally.total;
    const overallAcc = total > 0 ? correct / total : 0;
    const sessionAcc = tally.total > 0 ? tally.correct / tally.total : 0;

    let tier: GrammarTier = prev.tier;
    const qualifiesByOverall = total >= MIN_ANSWERS_FOR_PROMOTION && overallAcc >= PROMOTION_ACCURACY;
    const qualifiesBySession = tally.total >= 2 && sessionAcc >= PROMOTION_ACCURACY;

    if ((qualifiesByOverall || qualifiesBySession) && tier !== 'hard') {
      const next = getNextTier(tier);
      if (next !== tier) {
        tier = next;
        promotedTenses.push({ tenseId, newTier: tier });
      }
    }

    nextStats[tenseId] = {
      correct,
      total,
      tier,
      lastScore: Math.round(sessionAcc * 100),
    };
  }

  return { nextStats, promotedTenses };
}
