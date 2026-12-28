import { CEFRLevel, OxfordRawEntry, VocabDay, VocabWord } from '../types';

export const CEFR_ORDER: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];
export const WORDS_PER_DAY = 20;
export const OXFORD_DATASET_URL = '/assets/aistudio/full-word_4c61573a.json';

export const LEVEL_LABELS: Record<CEFRLevel, string> = {
  A1: 'Foundation',
  A2: 'Everyday Fluency',
  B1: 'Independent',
  B2: 'Upper Intermediate',
  C1: 'Advanced',
};

const VALID_LEVELS = new Set<string>(CEFR_ORDER);

export function normalizeLevel(raw?: string): CEFRLevel | null {
  const cleaned = (raw ?? '').trim().toUpperCase();
  if (VALID_LEVELS.has(cleaned)) {
    return cleaned as CEFRLevel;
  }
  return null;
}

/**
 * Oxford example entries sometimes start with a leading space and a collocation
 * cue before the full sentence, e.g.:
 *   " abandon somebody The baby had been abandoned by its mother."
 * Split out the usage cue cleanly while preserving the sentence itself.
 */
export function parseExampleLine(raw: string): { pattern?: string; sentence: string } {
  const original = raw.replace(/\s+/g, ' ').trim();
  if (!original) return { sentence: '' };

  if (/^\s/.test(raw)) {
    const match = original.match(/^([^A-Z“"'‘]+?)\s+([A-Z“"'‘].*)$/);
    if (match && match[1].trim().length > 0 && match[2].trim().length >= 8) {
      return {
        pattern: match[1].trim(),
        sentence: match[2].trim(),
      };
    }
  }

  return { sentence: original };
}

export function extractExamples(rawExamples?: string[]): {
  primary: string;
  usagePattern?: string;
  all: string[];
} {
  if (!Array.isArray(rawExamples) || rawExamples.length === 0) {
    return { primary: '', all: [] };
  }

  const parsed = rawExamples
    .map((line) => (typeof line === 'string' ? parseExampleLine(line) : { sentence: '' }))
    .filter((item) => item.sentence.length > 0);

  if (parsed.length === 0) {
    return { primary: '', all: [] };
  }

  // Prefer the first full sentence (contains terminal punctuation) for the primary slot
  const fullSentenceIdx = parsed.findIndex((item) => /[.!?]["'”’)]*$/.test(item.sentence));
  const bestIdx = fullSentenceIdx >= 0 ? fullSentenceIdx : 0;
  const best = parsed[bestIdx];

  const ordered = [best, ...parsed.filter((_, idx) => idx !== bestIdx)];
  const uniqueSentences: string[] = [];
  for (const item of ordered) {
    if (!uniqueSentences.includes(item.sentence)) {
      uniqueSentences.push(item.sentence);
    }
    if (uniqueSentences.length >= 3) break;
  }

  return {
    primary: best.sentence,
    usagePattern: best.pattern ?? parsed.find((p) => p.pattern)?.pattern,
    all: uniqueSentences,
  };
}

export function parseOxfordWord(entry: OxfordRawEntry): VocabWord | null {
  const value = entry?.value;
  if (!value) return null;

  const level = normalizeLevel(value.level);
  const word = (value.word ?? '').trim();
  if (!level || !word) return null;

  const type = (value.type ?? 'word').trim() || 'word';
  const phoneticUs = (value.phonetics?.us ?? '').trim();
  const phoneticUk = (value.phonetics?.uk ?? '').trim();
  const phonetic = phoneticUs || phoneticUk || `/${word}/`;
  const { primary, usagePattern, all } = extractExamples(value.examples);

  return {
    id: `ox-${entry.id}`,
    word,
    type,
    cefr: level,
    phonetic,
    phoneticUk: phoneticUk && phoneticUk !== phonetic ? phoneticUk : undefined,
    example: primary || `Practice using "${word}" (${type}) in a natural sentence.`,
    examples: all.length > 0 ? all : undefined,
    usagePattern,
    href: typeof value.href === 'string' && value.href.startsWith('https://') ? value.href : undefined,
  };
}

export interface ParsedOxfordDataset {
  days: VocabDay[];
  wordsByLevel: Record<CEFRLevel, VocabWord[]>;
  totalWords: number;
  skippedCount: number;
}

export function buildOxfordCourse(rawEntries: OxfordRawEntry[], wordsPerDay = WORDS_PER_DAY): ParsedOxfordDataset {
  const wordsByLevel: Record<CEFRLevel, VocabWord[]> = {
    A1: [],
    A2: [],
    B1: [],
    B2: [],
    C1: [],
  };

  let skippedCount = 0;

  for (const entry of rawEntries) {
    const parsed = parseOxfordWord(entry);
    if (!parsed) {
      skippedCount += 1;
      continue;
    }
    wordsByLevel[parsed.cefr].push(parsed);
  }

  const days: VocabDay[] = [];
  let globalDay = 1;

  for (const level of CEFR_ORDER) {
    const list = wordsByLevel[level];
    const totalChunks = Math.ceil(list.length / wordsPerDay);

    for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
      const slice = list.slice(chunkIdx * wordsPerDay, (chunkIdx + 1) * wordsPerDay);
      const firstWord = slice[0].word;
      const lastWord = slice[slice.length - 1].word;
      const levelDay = chunkIdx + 1;
      const rangeTitle = firstWord === lastWord ? firstWord : `${firstWord} – ${lastWord}`;
      const uniqueSampleWords: string[] = [];
      for (const w of slice) {
        if (!uniqueSampleWords.includes(w.word)) {
          uniqueSampleWords.push(w.word);
        }
        if (uniqueSampleWords.length >= 3) break;
      }
      const sampleWords = uniqueSampleWords.join(', ');

      days.push({
        day: globalDay,
        levelDay,
        level,
        title: rangeTitle,
        subtitleId: `Oxford ${level} · ${slice.length} words`,
        scenarioPrompt: `Practice ${slice.length} Oxford ${level} words from "${firstWord}" to "${lastWord}", starting with ${sampleWords}.`,
        speakingStarter: `Let's practice your ${level} Day ${levelDay} vocabulary (${sampleWords}). Can you tell me a short sentence or story using one of these words?`,
        iconName: 'BookOpen',
        words: slice,
      });

      globalDay += 1;
    }
  }

  const totalWords = CEFR_ORDER.reduce((sum, lvl) => sum + wordsByLevel[lvl].length, 0);

  return {
    days,
    wordsByLevel,
    totalWords,
    skippedCount,
  };
}

let cachedPromise: Promise<ParsedOxfordDataset> | null = null;

export function loadOxfordDataset(): Promise<ParsedOxfordDataset> {
  if (!cachedPromise) {
    cachedPromise = fetch(OXFORD_DATASET_URL)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to load Oxford dataset (HTTP ${res.status}).`);
        }
        return res.json() as Promise<OxfordRawEntry[]>;
      })
      .then((raw) => {
        if (!Array.isArray(raw)) {
          throw new Error('Oxford dataset JSON is not an array.');
        }
        return buildOxfordCourse(raw, WORDS_PER_DAY);
      })
      .catch((err) => {
        cachedPromise = null;
        throw err;
      });
  }
  return cachedPromise;
}
