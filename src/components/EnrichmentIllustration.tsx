import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  Calendar,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  Cloud,
  Coffee,
  Compass,
  Flag,
  Flame,
  Gift,
  Globe,
  Heart,
  Home,
  Key,
  Layers,
  Lightbulb,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Moon,
  Music,
  Phone,
  Plane,
  RotateCcw,
  Search,
  Shield,
  ShoppingBag,
  Smile,
  Star,
  Sun,
  Target,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  buildFallbackImageUrls,
  EnrichmentIconName,
  fetchWikimediaPhoto,
  isSafeHttpsUrl,
  sanitizeIconName,
} from '../utils/vocabEnrichment';

const ICON_COMPONENTS: Record<EnrichmentIconName, React.ComponentType<{ className?: string }>> = {
  BookOpen,
  Compass,
  Clock,
  Sun,
  Moon,
  Cloud,
  Home,
  Coffee,
  Utensils,
  Briefcase,
  Users,
  Heart,
  Star,
  MapPin,
  Car,
  Plane,
  ShoppingBag,
  Wallet,
  Phone,
  Mail,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Lightbulb,
  Target,
  Zap,
  Flame,
  Award,
  Music,
  Camera,
  Globe,
  Key,
  Lock,
  Search,
  MessageSquare,
  ArrowRight,
  TrendingUp,
  Smile,
  Shield,
  Layers,
  Flag,
  Gift,
  Activity,
};

interface EnrichmentIllustrationProps {
  wordId: string;
  iconName?: string;
  word: string;
  imageQuery?: string;
  cachedImageUrl?: string | null;
  isFlipped: boolean;
  onImageResolved: (wordId: string, imageUrl: string | null) => void;
}

/**
 * Multi-source keyless photo loader:
 * 1. Wikimedia Commons API (bitmap search)
 * 2. LoremFlickr direct photograph
 * 3. Pollinations.ai single on-demand fallback
 * Moves to the next source inside onError, caches the winning loaded URL,
 * and shows the Lucide icon badge + Retry button only if all 3 fail.
 */
export const EnrichmentIllustration: React.FC<EnrichmentIllustrationProps> = ({
  wordId,
  iconName,
  word,
  imageQuery,
  cachedImageUrl,
  isFlipped,
  onImageResolved,
}) => {
  const safeKey = sanitizeIconName(iconName);
  const Icon = ICON_COMPONENTS[safeKey];
  const imgRef = useRef<HTMLImageElement | null>(null);

  const fallbackUrls = useMemo(
    () => buildFallbackImageUrls(imageQuery || word, word),
    [imageQuery, word]
  );

  const buildUniqueList = useCallback(
    (primary: string | null): string[] => {
      const list: string[] = [];
      if (isSafeHttpsUrl(primary)) list.push(primary);
      for (const u of fallbackUrls) {
        if (!list.includes(u)) list.push(u);
      }
      return list;
    },
    [fallbackUrls]
  );

  const [candidates, setCandidates] = useState<string[]>(() =>
    isSafeHttpsUrl(cachedImageUrl) ? buildUniqueList(cachedImageUrl) : []
  );
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [resolvingSource1, setResolvingSource1] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const startedKeyRef = useRef<string | null>(null);

  const currentUrl = candidates[candidateIdx] ?? null;
  const allFailed =
    isFlipped && !resolvingSource1 && candidates.length > 0 && candidateIdx >= candidates.length;

  // Sync if a valid cached URL arrives after mount
  useEffect(() => {
    if (isSafeHttpsUrl(cachedImageUrl) && candidates.length === 0) {
      setCandidates(buildUniqueList(cachedImageUrl));
      setCandidateIdx(0);
      setImgLoaded(false);
    }
  }, [cachedImageUrl, candidates.length, buildUniqueList]);

  // Resolve Source 1 (Wikimedia Commons) when flipped if no cached URL yet
  useEffect(() => {
    if (!isFlipped) return;
    if (retryToken === 0 && isSafeHttpsUrl(cachedImageUrl)) return;

    const runKey = `${wordId}:${retryToken}`;
    if (startedKeyRef.current === runKey) return;
    startedKeyRef.current = runKey;

    const controller = new AbortController();
    setResolvingSource1(true);
    setImgLoaded(false);
    setCandidateIdx(0);

    fetchWikimediaPhoto(imageQuery || word, word, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const primary = res.status === 'ok' ? res.url : null;
        setCandidates(buildUniqueList(primary));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setResolvingSource1(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [isFlipped, retryToken, cachedImageUrl, wordId, imageQuery, word, buildUniqueList]);

  // Check if current candidate finished loading synchronously from browser cache
  useEffect(() => {
    if (!currentUrl) return;
    const img = imgRef.current;
    if (img && img.complete) {
      if (img.naturalWidth > 0) {
        setImgLoaded(true);
        if (cachedImageUrl !== currentUrl) {
          onImageResolved(wordId, currentUrl);
        }
      } else {
        setImgLoaded(false);
        setCandidateIdx((prev) => prev + 1);
      }
    }
  }, [currentUrl, cachedImageUrl, onImageResolved, wordId]);

  const handleLoad = () => {
    setImgLoaded(true);
    if (currentUrl && cachedImageUrl !== currentUrl) {
      onImageResolved(wordId, currentUrl);
    }
  };

  const handleError = () => {
    setImgLoaded(false);
    setCandidateIdx((prev) => prev + 1);
  };

  const handleRetry = () => {
    setCandidates([]);
    setCandidateIdx(0);
    setImgLoaded(false);
    setRetryToken((n) => n + 1);
  };

  if (allFailed) {
    return (
      <div className="flex w-full h-44 shrink-0 flex-col items-center justify-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] px-4">
        <div className="flex items-center gap-3">
          <div
            className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#FFFFFF]"
            aria-hidden="true"
          >
            <Icon className="h-6 w-6 text-[#16A34A] stroke-[2]" />
          </div>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-[#E2E8F0] border-b-[2px] bg-[#FFFFFF] px-3 text-xs font-bold text-[#1E293B] hover:border-[#CBD5E1] active:translate-y-0.5 transition cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#0EA5E9]" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-44 shrink-0 overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#FAF9F6]">
      {(resolvingSource1 || !imgLoaded) && (
        <div
          className="absolute inset-0 animate-pulse bg-[#EFECE6]"
          aria-hidden="true"
        />
      )}
      {currentUrl && (
        <img
          key={currentUrl}
          ref={imgRef}
          src={currentUrl}
          alt={word}
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={handleLoad}
          onError={handleError}
          className={`h-full w-full object-cover transition-opacity duration-300 ${
            imgLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
};
