import { DefinitionCacheEntry, VocabEnrichment, VocabWord } from '../types';

export const ENRICHMENT_CACHE_KEY = 'fluencyos_vocab_enrichment_v2';
export const DEF_CACHE_KEY = 'fluency_def_cache';
export const DICTIONARY_TIMEOUT_MS = 8000;

export function normalizeDefKey(word: string): string {
  return word.trim().toLowerCase();
}

export function isGenericPlaceholderDefinition(text: string): boolean {
  const trimmed = text.trim();
  return (
    /^A common English .* used at CEFR [A-C][1-2] level\.?$/i.test(trimmed) ||
    /^Everyday English .* \([A-C][1-2] level\)\.?$/i.test(trimmed) ||
    /^Common .* used like ".*"\.?$/i.test(trimmed) ||
    /^A common .* used in everyday English\.?$/i.test(trimmed)
  );
}

export function isValidDefinition(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed === 'null' || trimmed === 'undefined') return false;
  return true;
}

export function cleanDefinitionCacheObject(raw: unknown): {
  cleaned: Record<string, DefinitionCacheEntry>;
  removedCount: number;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { cleaned: {}, removedCount: 0 };
  }
  const cleaned: Record<string, DefinitionCacheEntry> = {};
  let removedCount = 0;

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const normKey = normalizeDefKey(key);
    if (!normKey) {
      removedCount += 1;
      continue;
    }

    if (typeof value === 'string') {
      if (isValidDefinition(value) && !isGenericPlaceholderDefinition(value)) {
        cleaned[normKey] = {
          word: normKey,
          definition: value.trim(),
          partOfSpeech: '',
        };
      } else {
        removedCount += 1;
      }
      continue;
    }

    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const rec = value as Record<string, unknown>;
      const rawDef = isValidDefinition(rec.definition)
        ? rec.definition
        : isValidDefinition(rec.simpleDefinition)
          ? rec.simpleDefinition
          : '';
      if (rawDef && !isGenericPlaceholderDefinition(rawDef)) {
        const synonyms = Array.isArray(rec.synonyms)
          ? rec.synonyms
              .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
              .map((s) => s.trim().slice(0, 32))
              .slice(0, 2)
          : undefined;
        cleaned[normKey] = {
          word: typeof rec.word === 'string' && rec.word.trim() ? rec.word.trim() : normKey,
          definition: rawDef.trim(),
          partOfSpeech: typeof rec.partOfSpeech === 'string' ? rec.partOfSpeech.trim() : '',
          ...(typeof rec.exampleEn === 'string' && rec.exampleEn.trim()
            ? { exampleEn: rec.exampleEn.trim() }
            : {}),
          ...(synonyms && synonyms.length > 0 ? { synonyms } : {}),
        };
      } else {
        removedCount += 1;
      }
      continue;
    }

    removedCount += 1;
  }

  return { cleaned, removedCount };
}

export function loadDefinitionCache(): Record<string, DefinitionCacheEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DEF_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    const { cleaned, removedCount } = cleanDefinitionCacheObject(parsed);
    if (removedCount > 0) {
      window.localStorage.setItem(DEF_CACHE_KEY, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    try {
      window.localStorage.removeItem(DEF_CACHE_KEY);
    } catch {
      // Ignore storage errors
    }
    return {};
  }
}

export function saveDefinitionCache(cache: Record<string, DefinitionCacheEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    const { cleaned } = cleanDefinitionCacheObject(cache);
    window.localStorage.setItem(DEF_CACHE_KEY, JSON.stringify(cleaned));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function saveWordDefinitionToCache(
  entry: DefinitionCacheEntry
): Record<string, DefinitionCacheEntry> {
  const cache = loadDefinitionCache();
  const key = normalizeDefKey(entry.word);
  if (!key || !isValidDefinition(entry.definition)) return cache;
  cache[key] = {
    ...entry,
    word: entry.word.trim(),
    definition: entry.definition.trim(),
    partOfSpeech: entry.partOfSpeech.trim(),
  };
  saveDefinitionCache(cache);
  return cache;
}

export function extractDictionaryDefinition(
  payload: unknown,
  fallbackWord: VocabWord
): DefinitionCacheEntry | null {
  if (!Array.isArray(payload) || payload.length === 0) return null;

  const preferredPos = fallbackWord.type.toLowerCase().trim();
  const candidates: Array<{
    partOfSpeech: string;
    definition: string;
    exampleEn?: string;
    synonyms: string[];
    posMatches: boolean;
  }> = [];

  for (const item of payload) {
    const entry = item as {
      meanings?: Array<{
        partOfSpeech?: unknown;
        synonyms?: unknown;
        definitions?: Array<{
          definition?: unknown;
          example?: unknown;
          synonyms?: unknown;
        }>;
      }>;
    };
    if (!Array.isArray(entry?.meanings)) continue;

    for (const meaning of entry.meanings) {
      const partOfSpeech =
        typeof meaning?.partOfSpeech === 'string' ? meaning.partOfSpeech.trim() : '';
      const posMatches =
        Boolean(partOfSpeech) &&
        Boolean(preferredPos) &&
        (preferredPos.includes(partOfSpeech.toLowerCase()) ||
          partOfSpeech.toLowerCase().includes(preferredPos));
      const meaningSynonyms = Array.isArray(meaning?.synonyms)
        ? meaning.synonyms.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [];

      if (!Array.isArray(meaning?.definitions)) continue;
      for (const defObj of meaning.definitions) {
        if (!isValidDefinition(defObj?.definition)) continue;
        const defSynonyms = Array.isArray(defObj?.synonyms)
          ? defObj.synonyms.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          : [];
        const combinedSyns = [...new Set([...defSynonyms, ...meaningSynonyms].map((s) => s.trim()))].slice(0, 2);
        candidates.push({
          partOfSpeech,
          definition: defObj.definition.trim().slice(0, 200),
          ...(typeof defObj.example === 'string' && defObj.example.trim()
            ? { exampleEn: defObj.example.trim().slice(0, 220) }
            : {}),
          synonyms: combinedSyns,
          posMatches,
        });
      }
    }
  }

  if (candidates.length === 0) return null;
  const best = candidates.find((c) => c.posMatches) ?? candidates[0];
  return {
    word: fallbackWord.word,
    definition: best.definition,
    partOfSpeech: best.partOfSpeech || fallbackWord.type,
    ...(best.exampleEn ? { exampleEn: best.exampleEn } : {}),
    ...(best.synonyms.length > 0 ? { synonyms: best.synonyms } : {}),
  };
}

export async function fetchDictionaryDefinition(
  word: VocabWord,
  timeoutMs: number = DICTIONARY_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<DefinitionCacheEntry | null> {
  const cleanWord = word.word.trim().toLowerCase();
  if (!cleanWord) return null;

  const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`;

  const attempt = async (): Promise<{ result: DefinitionCacheEntry | null; retryable: boolean }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timer);
        return { result: null, retryable: false };
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const response = await fetch(url, { signal: controller.signal });
      if (response.status === 404) {
        return { result: null, retryable: false };
      }
      if (!response.ok) {
        return { result: null, retryable: response.status >= 500 || response.status === 429 };
      }
      const data = await response.json();
      const extracted = extractDictionaryDefinition(data, word);
      return { result: extracted, retryable: false };
    } catch {
      if (externalSignal?.aborted) {
        return { result: null, retryable: false };
      }
      return { result: null, retryable: true };
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  };

  const first = await attempt();
  if (first.result || !first.retryable || externalSignal?.aborted) {
    return first.result;
  }

  // One automatic retry on timeout / transient network or 5xx error
  const second = await attempt();
  return second.result;
}

export function getCardDefinitionDisplay(
  word: VocabWord,
  defEntry: DefinitionCacheEntry | undefined,
  enrichment: VocabEnrichment | undefined,
  isLoading: boolean
): { text: string; partOfSpeech: string; status: 'ready' | 'loading' | 'fallback' } {
  const partOfSpeech = defEntry?.partOfSpeech?.trim() || word.type || 'word';

  if (defEntry && isValidDefinition(defEntry.definition) && !isGenericPlaceholderDefinition(defEntry.definition)) {
    return { text: defEntry.definition.trim(), partOfSpeech, status: 'ready' };
  }

  const enrichedDef = isValidDefinition(enrichment?.definition)
    ? enrichment!.definition!.trim()
    : isValidDefinition(enrichment?.simpleDefinition)
      ? enrichment!.simpleDefinition.trim()
      : '';

  if (enrichedDef && !isGenericPlaceholderDefinition(enrichedDef)) {
    return { text: enrichedDef, partOfSpeech, status: 'ready' };
  }

  if (isLoading) {
    return { text: 'Loading definition...', partOfSpeech, status: 'loading' };
  }

  const fallbackExample =
    enrichment?.exampleEn?.trim() || defEntry?.exampleEn?.trim() || word.example?.trim() || '';
  const fallbackText = fallbackExample
    ? `${partOfSpeech} — used in context: "${fallbackExample}"`
    : `${partOfSpeech} (${word.cefr} level) — practice using "${word.word}" in a sentence.`;

  return { text: fallbackText, partOfSpeech, status: 'fallback' };
}

export const ALLOWED_ENRICHMENT_ICONS = [
  'BookOpen',
  'Compass',
  'Clock',
  'Sun',
  'Moon',
  'Cloud',
  'Home',
  'Coffee',
  'Utensils',
  'Briefcase',
  'Users',
  'Heart',
  'Star',
  'MapPin',
  'Car',
  'Plane',
  'ShoppingBag',
  'Wallet',
  'Phone',
  'Mail',
  'Calendar',
  'CheckCircle2',
  'AlertCircle',
  'Lightbulb',
  'Target',
  'Zap',
  'Flame',
  'Award',
  'Music',
  'Camera',
  'Globe',
  'Key',
  'Lock',
  'Search',
  'MessageSquare',
  'ArrowRight',
  'TrendingUp',
  'Smile',
  'Shield',
  'Layers',
  'Flag',
  'Gift',
  'Activity',
] as const;

export type EnrichmentIconName = (typeof ALLOWED_ENRICHMENT_ICONS)[number];

const ICON_SET = new Set<string>(ALLOWED_ENRICHMENT_ICONS);

export function sanitizeIconName(raw: unknown): EnrichmentIconName {
  if (typeof raw === 'string' && ICON_SET.has(raw.trim())) {
    return raw.trim() as EnrichmentIconName;
  }
  return 'BookOpen';
}

export function loadEnrichmentCache(): Record<string, VocabEnrichment> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(ENRICHMENT_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, VocabEnrichment>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const cleaned: Record<string, VocabEnrichment> = {};
    let modified = false;

    for (const [id, item] of Object.entries(parsed)) {
      if (!item || typeof item !== 'object') {
        modified = true;
        continue;
      }
      const rawDef = isValidDefinition(item.definition)
        ? item.definition.trim()
        : isValidDefinition(item.simpleDefinition)
          ? item.simpleDefinition.trim()
          : '';
      if (!rawDef) {
        modified = true;
        continue;
      }
      cleaned[id] = {
        ...item,
        definition: rawDef,
        simpleDefinition: rawDef,
      };
      if (item.definition !== rawDef || item.simpleDefinition !== rawDef) {
        modified = true;
      }
    }

    if (modified) {
      window.localStorage.setItem(ENRICHMENT_CACHE_KEY, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function saveEnrichmentCache(cache: Record<string, VocabEnrichment>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ENRICHMENT_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function sanitizeImageQuery(raw: unknown, word: string): string {
  const fallback =
    word
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .split(' ')
      .slice(0, 2)
      .join(' ')
      .slice(0, 40) || 'learning';
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!cleaned) return fallback;
  return cleaned.split(' ').slice(0, 2).join(' ').slice(0, 40);
}

export function buildPixabayProxyUrl(imageQuery: string, word = 'word'): string {
  const keyword = sanitizeImageQuery(imageQuery, word);
  return `/api/photo?q=${encodeURIComponent(keyword)}`;
}

export function buildWikimediaSearchUrl(imageQuery: string, word = 'word'): string {
  const keyword = sanitizeImageQuery(imageQuery, word);
  return `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=3&gsrsearch=${encodeURIComponent(`${keyword} filetype:bitmap`)}&prop=imageinfo&iiprop=url&iiurlwidth=600&format=json&origin=*`;
}

export function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function extractWikimediaThumbUrl(payload: unknown): string | null {
  const data = payload as {
    query?: {
      pages?: Record<
        string,
        {
          index?: number;
          imageinfo?: Array<{
            thumburl?: unknown;
            url?: unknown;
          }>;
        }
      >;
    };
  };
  const pages = data?.query?.pages;
  if (!pages || typeof pages !== 'object') return null;

  const sortedPages = Object.values(pages).sort((a, b) => (a.index ?? 999) - (b.index ?? 999));
  for (const page of sortedPages) {
    const info = page?.imageinfo?.[0];
    if (isSafeHttpsUrl(info?.thumburl)) return info.thumburl.trim();
    if (isSafeHttpsUrl(info?.url)) return info.url.trim();
  }
  return null;
}

export function saveWordImageUrlToCache(wordId: string, imageUrl: string | null): void {
  const cache = loadEnrichmentCache();
  const existing = cache[wordId];
  if (!existing) return;
  cache[wordId] = { ...existing, imageUrl };
  saveEnrichmentCache(cache);
}

export async function fetchPixabayPhotoViaProxy(
  imageQuery: string,
  word: string,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const endpoint = buildPixabayProxyUrl(imageQuery, word);
    const response = await fetch(endpoint, { signal });
    if (!response.ok) return null;
    const json = (await response.json()) as { url?: unknown };
    return isSafeHttpsUrl(json?.url) ? json.url.trim() : null;
  } catch {
    return null;
  }
}

export async function fetchWikimediaPhoto(
  imageQuery: string,
  word: string,
  signal?: AbortSignal
): Promise<{ status: 'ok'; url: string } | { status: 'empty' } | { status: 'error' }> {
  try {
    const endpoint = buildWikimediaSearchUrl(imageQuery, word);
    const response = await fetch(endpoint, { signal });
    if (!response.ok) return { status: 'error' };
    const json = await response.json();
    const thumbUrl = extractWikimediaThumbUrl(json);
    if (!thumbUrl) return { status: 'empty' };
    return { status: 'ok', url: thumbUrl };
  } catch {
    return { status: 'error' };
  }
}

/**
 * Resolves ordered photo URLs:
 * 1. Pixabay (via server-side /api/photo proxy)
 * 2. Wikimedia Commons API (filetype:bitmap)
 */
export async function resolveFlashcardPhotoCandidates(
  imageQuery: string,
  word: string,
  signal?: AbortSignal
): Promise<string[]> {
  const results: string[] = [];
  const pixabayUrl = await fetchPixabayPhotoViaProxy(imageQuery, word, signal);
  if (signal?.aborted) return [];
  if (pixabayUrl) {
    results.push(pixabayUrl);
    return results;
  }
  const wiki = await fetchWikimediaPhoto(imageQuery, word, signal);
  if (signal?.aborted) return [];
  if (wiki.status === 'ok') {
    results.push(wiki.url);
  }
  return results;
}

export function getMissingWordsForDay(
  words: VocabWord[],
  cache: Record<string, VocabEnrichment>
): VocabWord[] {
  return words.filter((w) => {
    const entry = cache[w.id];
    const hasDef =
      isValidDefinition(entry?.definition) || isValidDefinition(entry?.simpleDefinition);
    return (
      !entry ||
      !hasDef ||
      !entry.exampleEn ||
      !entry.imageQuery ||
      !entry.iconName
    );
  });
}

export function sanitizeEnrichmentItem(
  raw: (Partial<VocabEnrichment> & { svgIcon?: string }) | null | undefined,
  fallbackWord: VocabWord
): VocabEnrichment {
  const rawDef = isValidDefinition(raw?.definition)
    ? raw!.definition!.trim()
    : isValidDefinition(raw?.simpleDefinition)
      ? raw!.simpleDefinition!.trim()
      : '';
  const def = rawDef
    ? rawDef.slice(0, 180)
    : `A common English ${fallbackWord.type} used at CEFR ${fallbackWord.cefr} level.`;
  const cue =
    typeof raw?.visualCue === 'string' && raw.visualCue.trim()
      ? raw.visualCue.trim().slice(0, 160)
      : `Picture someone using "${fallbackWord.word}" in an everyday conversation.`;
  const example =
    typeof raw?.exampleEn === 'string' && raw.exampleEn.trim()
      ? raw.exampleEn.trim().slice(0, 220)
      : fallbackWord.example;
  const synonyms = Array.isArray(raw?.synonyms)
    ? raw.synonyms
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 32))
        .slice(0, 2)
    : [];

  const cachedUrl = isSafeHttpsUrl(raw?.imageUrl)
    ? raw.imageUrl.trim()
    : raw?.imageUrl === null
      ? null
      : undefined;

  return {
    word: fallbackWord.word,
    definition: def,
    simpleDefinition: def,
    visualCue: cue,
    iconName: sanitizeIconName(raw?.iconName ?? raw?.svgIcon),
    imageQuery: sanitizeImageQuery(raw?.imageQuery, fallbackWord.word),
    ...(cachedUrl !== undefined ? { imageUrl: cachedUrl } : {}),
    exampleEn: example,
    synonyms,
  };
}

/**
 * Clean English-only fallback used when Demo Mode is enabled.
 */
export function buildDemoEnrichmentMap(words: VocabWord[]): Record<string, VocabEnrichment> {
  const result: Record<string, VocabEnrichment> = {};
  for (const w of words) {
    const def = w.usagePattern
      ? `Common ${w.type} used like "${w.usagePattern}".`
      : `Everyday English ${w.type} (${w.cefr} level).`;
    result[w.id] = {
      word: w.word,
      definition: def,
      simpleDefinition: def,
      visualCue: `Imagine reading or saying "${w.word}" in a real daily conversation.`,
      iconName: guessFallbackIcon(w.type),
      imageQuery: sanitizeImageQuery(undefined, w.word),
      exampleEn: w.example,
      synonyms: [],
    };
  }
  return result;
}

function guessFallbackIcon(type: string): EnrichmentIconName {
  const lower = type.toLowerCase();
  if (lower.includes('verb')) return 'Zap';
  if (lower.includes('adjective')) return 'Smile';
  if (lower.includes('adverb')) return 'ArrowRight';
  if (lower.includes('preposition')) return 'Compass';
  if (lower.includes('conjunction')) return 'Layers';
  if (lower.includes('noun')) return 'BookOpen';
  return 'Lightbulb';
}
