import { VocabEnrichment, VocabWord } from '../types';

export const ENRICHMENT_CACHE_KEY = 'fluencyos_vocab_enrichment_v2';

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
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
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
    return (
      !entry ||
      !entry.simpleDefinition ||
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
  const def =
    typeof raw?.simpleDefinition === 'string' && raw.simpleDefinition.trim()
      ? raw.simpleDefinition.trim().slice(0, 140)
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
    result[w.id] = {
      word: w.word,
      simpleDefinition: w.usagePattern
        ? `Common ${w.type} used like "${w.usagePattern}".`
        : `Everyday English ${w.type} (${w.cefr} level).`,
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
