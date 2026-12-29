import {
  ShadowComparisonResult,
  ShadowProgress,
  ShadowSentenceItem,
  ShadowTenseFilter,
  ShadowTenseId,
  ShadowWordResult,
  VocabDay,
  VocabEnrichment,
} from '../types';

export const SHADOW_STORAGE_KEY = 'fluency_shadow_progress';

export const SHADOW_TENSE_OPTIONS: Array<{ key: ShadowTenseFilter; label: string }> = [
  { key: 'all', label: 'All Tenses' },
  { key: 'simple-present', label: 'Simple Present' },
  { key: 'simple-past', label: 'Simple Past' },
  { key: 'present-continuous', label: 'Present Continuous' },
  { key: 'simple-future', label: 'Simple Future' },
  { key: 'present-perfect', label: 'Present Perfect' },
];

export const TENSE_LABELS: Record<ShadowTenseId, string> = {
  'simple-present': 'Simple Present',
  'simple-past': 'Simple Past',
  'present-continuous': 'Present Continuous',
  'simple-future': 'Simple Future',
  'present-perfect': 'Present Perfect',
};

const STATIC_SHADOW_BANK: Array<{ text: string; tense: ShadowTenseId }> = [
  { text: 'I usually start my morning with a glass of warm water.', tense: 'simple-present' },
  { text: 'She reviews twenty new words every single evening.', tense: 'simple-present' },
  { text: 'We take the early train to avoid heavy traffic.', tense: 'simple-present' },
  { text: 'Yesterday I finished my reading before dinner.', tense: 'simple-past' },
  { text: 'They walked across the quiet park after work.', tense: 'simple-past' },
  { text: 'He asked a very clear question during the meeting.', tense: 'simple-past' },
  { text: 'Right now I am practicing my American pronunciation.', tense: 'present-continuous' },
  { text: 'She is preparing a short update for her team.', tense: 'present-continuous' },
  { text: 'We are learning how to speak with steady rhythm.', tense: 'present-continuous' },
  { text: 'I will call you right after I arrive at the office.', tense: 'simple-future' },
  { text: 'Tomorrow we are going to practice ten new phrases.', tense: 'simple-future' },
  { text: 'She will send the final notes before noon.', tense: 'simple-future' },
  { text: 'I have practiced this sentence three times today.', tense: 'present-perfect' },
  { text: 'We have already finished the morning lesson.', tense: 'present-perfect' },
  { text: 'She has improved her speaking confidence this month.', tense: 'present-perfect' },
];

export function normalizeWordToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '')
    .replace(/[^a-z0-9']/g, '');
}

export function normalizeSentenceKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips Oxford dictionary glosses such as `(= brown clothes do not)` or `(informal)`,
 * bracketed notes `[...]`, and stray `=` signs so Shadow cards, speech synthesis,
 * and word-by-word accuracy comparison only use clean spoken English.
 */
export function cleanShadowSentence(text: string): string {
  return text
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/=/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectSentenceTense(sentence: string): ShadowTenseId {
  const s = sentence.toLowerCase();

  // Present Perfect: have/has + (adv) + past participle clue
  if (/\b(have|has|haven't|hasn't|i've|we've|they've|you've|he's|she's)\s+(?:already\s+|just\s+|never\s+|ever\s+|always\s+|really\s+|not\s+)?(been|done|gone|seen|made|taken|given|written|spoken|finished|improved|worked|practiced|learned|read|bought|found|heard|met|known|left|sent|started|decided|tried|visited|lived|called|helped|opened|closed|shown|kept|felt|become|come|brought|told|asked|built|had)\b/.test(s)) {
    return 'present-perfect';
  }

  // Simple Future: will / won't / going to
  if (/\b(will|won't|i'll|we'll|you'll|they'll|he'll|she'll|going to)\b/.test(s)) {
    return 'simple-future';
  }

  // Present Continuous: am/is/are + verb-ing
  if (/\b(am|is|are|isn't|aren't|i'm|we're|you're|they're|he's|she's)\s+(?:currently\s+|still\s+|just\s+|not\s+)?[a-z]{3,}ing\b/.test(s)) {
    return 'present-continuous';
  }

  // Simple Past: time cues, was/were/did/didn't, or common irregular/-ed verbs
  if (
    /\b(was|were|wasn't|weren't|did|didn't|yesterday|ago|last night|last week|last year)\b/.test(s) ||
    /\b(went|came|saw|made|took|gave|found|bought|spoke|wrote|heard|left|sent|met|felt|kept|told|said|had|got|put|ran|read|ate|drank|slept|woke|drove|began|thought|brought|understood|knew|forgot)\b/.test(s) ||
    /\b[a-z]{3,}ed\b/.test(s)
  ) {
    return 'simple-past';
  }

  return 'simple-present';
}

function findMatchingVocabWords(sentence: string, vocabWords: string[]): string[] {
  const tokens = new Set(
    sentence
      .split(/\s+/)
      .map(normalizeWordToken)
      .filter(Boolean)
  );
  const found: string[] = [];
  const seen = new Set<string>();
  for (const raw of vocabWords) {
    const clean = normalizeWordToken(raw);
    if (!clean || seen.has(clean)) continue;
    // Match exact token or simple plural/past/ing variations for natural highlighting
    const hit =
      tokens.has(clean) ||
      (clean.length >= 3 &&
        [...tokens].some(
          (tok) =>
            tok === `${clean}s` ||
            tok === `${clean}es` ||
            tok === `${clean}ed` ||
            tok === `${clean}d` ||
            tok === `${clean}ing`
        ));
    if (hit) {
      seen.add(clean);
      found.push(clean);
    }
  }
  return found;
}

/**
 * Builds today's shadowing deck from the active vocabulary day's examples,
 * enriched cached `exampleEn` sentences, and supplements with a concise
 * static bank so every tense filter has smooth, natural sentences.
 */
export function buildShadowDeck(
  day: VocabDay,
  enrichmentCache: Record<string, VocabEnrichment>,
  minPerTense = 2
): ShadowSentenceItem[] {
  const vocabList = day.words.map((w) => w.word);
  const seenSentences = new Set<string>();
  const deck: ShadowSentenceItem[] = [];

  const pushSentence = (
    id: string,
    text: string,
    primaryWord: string | null,
    source: 'vocab' | 'cache' | 'bank',
    forcedTense?: ShadowTenseId
  ) => {
    const trimmed = cleanShadowSentence(text);
    if (!trimmed || trimmed.split(' ').length < 3 || trimmed.length > 140) return;
    const key = normalizeSentenceKey(trimmed);
    if (!key || seenSentences.has(key)) return;
    seenSentences.add(key);

    const matched = findMatchingVocabWords(trimmed, vocabList);
    const primaryNorm = primaryWord ? normalizeWordToken(primaryWord) : '';
    const targetWords =
      primaryNorm && !matched.includes(primaryNorm) ? [primaryNorm, ...matched] : matched;

    deck.push({
      id,
      text: trimmed,
      targetWords,
      tense: forcedTense ?? detectSentenceTense(trimmed),
      source,
    });
  };

  // 1. Prefer cached enriched exampleEn sentences first (clean everyday English)
  for (const w of day.words) {
    const enriched = enrichmentCache[w.id];
    if (enriched?.exampleEn) {
      pushSentence(`sh-cache-${w.id}`, enriched.exampleEn, w.word, 'cache');
    }
  }

  // 2. Pull Oxford day example sentences
  for (const w of day.words) {
    if (w.example) {
      pushSentence(`sh-vocab-${w.id}`, w.example, w.word, 'vocab');
    }
  }

  // 3. Ensure every one of the 5 core tenses has at least `minPerTense` natural lines
  const countByTense = new Map<ShadowTenseId, number>();
  for (const item of deck) {
    countByTense.set(item.tense, (countByTense.get(item.tense) ?? 0) + 1);
  }
  STATIC_SHADOW_BANK.forEach((entry, idx) => {
    const current = countByTense.get(entry.tense) ?? 0;
    if (current < minPerTense || deck.length < 10) {
      pushSentence(`sh-bank-${idx}`, entry.text, null, 'bank', entry.tense);
      countByTense.set(entry.tense, current + 1);
    }
  });

  return deck;
}

export function isWordTarget(token: string, targetWords: string[]): boolean {
  const norm = normalizeWordToken(token);
  if (!norm) return false;
  return targetWords.some((tw) => {
    const t = normalizeWordToken(tw);
    if (!t) return false;
    return (
      norm === t ||
      (t.length >= 3 &&
        (norm === `${t}s` ||
          norm === `${t}es` ||
          norm === `${t}ed` ||
          norm === `${t}d` ||
          norm === `${t}ing`))
    );
  });
}

/**
 * Compares spoken transcript against target sentence (case-insensitive, ignoring punctuation)
 * using Longest Common Subsequence (LCS) alignment so skipping a single word does not
 * unfairly mark the entire remainder of the sentence as wrong.
 */
export function compareShadowTranscript(
  targetSentence: string,
  spokenTranscript: string,
  targetWords: string[] = []
): ShadowComparisonResult {
  const cleanedTarget = cleanShadowSentence(targetSentence);
  const displayTokens = cleanedTarget.split(/\s+/).filter(Boolean);
  const targetNorms = displayTokens.map(normalizeWordToken);
  const spokenNorms = spokenTranscript
    .trim()
    .split(/\s+/)
    .map(normalizeWordToken)
    .filter(Boolean);

  const m = targetNorms.length;
  const n = spokenNorms.length;

  // DP table for LCS
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (targetNorms[i - 1] && targetNorms[i - 1] === spokenNorms[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Backtrack matched target indices
  const matchedIndices = new Set<number>();
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (targetNorms[i - 1] && targetNorms[i - 1] === spokenNorms[j - 1]) {
      matchedIndices.add(i - 1);
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }

  const words: ShadowWordResult[] = displayTokens.map((word, idx) => ({
    word,
    normalized: targetNorms[idx],
    matched: matchedIndices.has(idx),
    isTarget: isWordTarget(word, targetWords),
  }));

  const validCount = words.filter((w) => w.normalized.length > 0).length || words.length;
  const matchedCount = words.filter((w) => w.normalized.length > 0 && w.matched).length;
  const accuracyPercent = validCount > 0 ? Math.round((matchedCount / validCount) * 100) : 0;

  return {
    words,
    matchedCount,
    totalCount: validCount,
    accuracyPercent,
  };
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadShadowProgress(todayISO = getTodayISO()): ShadowProgress {
  const empty: ShadowProgress = {
    date: todayISO,
    completedIds: [],
    bestScores: {},
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(SHADOW_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<ShadowProgress>;
    if (!parsed || typeof parsed !== 'object') return empty;
    if (parsed.date !== todayISO) {
      return empty;
    }
    return {
      date: todayISO,
      completedIds: Array.isArray(parsed.completedIds)
        ? parsed.completedIds.filter((id): id is string => typeof id === 'string')
        : [],
      bestScores:
        parsed.bestScores && typeof parsed.bestScores === 'object' ? parsed.bestScores : {},
    };
  } catch {
    return empty;
  }
}

export function saveShadowProgress(progress: ShadowProgress): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHADOW_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // ignore storage quota errors
  }
}

export function recordShadowCompletion(
  progress: ShadowProgress,
  sentenceId: string,
  accuracyPercent: number,
  todayISO = getTodayISO()
): ShadowProgress {
  const base: ShadowProgress =
    progress.date === todayISO
      ? progress
      : { date: todayISO, completedIds: [], bestScores: {} };
  const prevBest = base.bestScores[sentenceId] ?? 0;
  const nextCompleted = base.completedIds.includes(sentenceId)
    ? base.completedIds
    : [...base.completedIds, sentenceId];
  return {
    date: todayISO,
    completedIds: nextCompleted,
    bestScores: {
      ...base.bestScores,
      [sentenceId]: Math.max(prevBest, Math.max(0, Math.min(100, Math.round(accuracyPercent)))),
    },
  };
}
