import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  EnrichmentIconName,
  fetchPixabayPhotoViaProxy,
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
 * Clean photo loader (zero Pollinations.ai references):
 * 1. Cached URL in localStorage (instant, 0 network requests)
 * 2. Pixabay API via server-side /api/photo proxy
 * 3. Wikimedia Commons API (filetype:bitmap) fallback
 * 4. Lucide icon badge if both sources miss or fail to load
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

  const [sourceStage, setSourceStage] = useState<'idle' | 'pixabay' | 'wikimedia' | 'done'>(
    isSafeHttpsUrl(cachedImageUrl) ? 'done' : 'idle'
  );
  const [imageUrl, setImageUrl] = useState<string | null>(
    isSafeHttpsUrl(cachedImageUrl) ? cachedImageUrl : null
  );
  const [fetching, setFetching] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const triedWikiRef = useRef(false);
  const activeRunRef = useRef<string | null>(null);

  // Sync valid cached URL if parent updates after mount
  useEffect(() => {
    if (retryToken === 0 && isSafeHttpsUrl(cachedImageUrl) && !imageUrl) {
      setImageUrl(cachedImageUrl);
      setSourceStage('done');
      setFailed(false);
    }
  }, [cachedImageUrl, retryToken, imageUrl]);

  const loadFromWikimedia = useCallback(
    async (signal?: AbortSignal) => {
      if (triedWikiRef.current) {
        setImageUrl(null);
        setFailed(true);
        setFetching(false);
        setSourceStage('done');
        return;
      }
      triedWikiRef.current = true;
      setSourceStage('wikimedia');
      setFetching(true);
      setImgLoaded(false);
      const wiki = await fetchWikimediaPhoto(imageQuery || word, word, signal);
      if (signal?.aborted) return;
      if (wiki.status === 'ok') {
        setImageUrl(wiki.url);
        setFailed(false);
      } else {
        setImageUrl(null);
        setFailed(true);
      }
      setFetching(false);
      setSourceStage('done');
    },
    [imageQuery, word]
  );

  // Trigger Pixabay -> Wikimedia lookup when the card is flipped and not cached
  useEffect(() => {
    if (!isFlipped) return;
    if (retryToken === 0 && isSafeHttpsUrl(cachedImageUrl)) return;

    const runKey = `${wordId}:${retryToken}`;
    if (activeRunRef.current === runKey) return;
    activeRunRef.current = runKey;

    const controller = new AbortController();
    triedWikiRef.current = false;
    setFailed(false);
    setImgLoaded(false);
    setImageUrl(null);
    setFetching(true);
    setSourceStage('pixabay');

    fetchPixabayPhotoViaProxy(imageQuery || word, word, controller.signal).then((pixabayUrl) => {
      if (controller.signal.aborted) return;
      if (pixabayUrl) {
        setImageUrl(pixabayUrl);
        setFetching(false);
        setSourceStage('done');
      } else {
        loadFromWikimedia(controller.signal);
      }
    });

    return () => {
      controller.abort();
    };
  }, [isFlipped, retryToken, cachedImageUrl, wordId, imageQuery, word, loadFromWikimedia]);

  // Handle already-cached browser images synchronously
  useEffect(() => {
    if (!imageUrl) return;
    const img = imgRef.current;
    if (img && img.complete) {
      if (img.naturalWidth > 0) {
        setImgLoaded(true);
        if (cachedImageUrl !== imageUrl) {
          onImageResolved(wordId, imageUrl);
        }
      } else if (!triedWikiRef.current) {
        loadFromWikimedia();
      } else {
        setImgLoaded(false);
        setImageUrl(null);
        setFailed(true);
      }
    }
  }, [imageUrl, cachedImageUrl, onImageResolved, wordId, loadFromWikimedia]);

  const handleLoad = () => {
    setImgLoaded(true);
    if (imageUrl && cachedImageUrl !== imageUrl) {
      onImageResolved(wordId, imageUrl);
    }
  };

  const handleError = () => {
    setImgLoaded(false);
    if (!triedWikiRef.current) {
      loadFromWikimedia();
    } else {
      setImageUrl(null);
      setFailed(true);
    }
  };

  const handleRetry = () => {
    triedWikiRef.current = false;
    setFailed(false);
    setImageUrl(null);
    setImgLoaded(false);
    setSourceStage('idle');
    setRetryToken((n) => n + 1);
  };

  if (failed && !fetching) {
    return (
      <div className="flex w-full h-36 sm:h-44 shrink-0 flex-col items-center justify-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAF9F6] px-4">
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
    <div
      data-photo-stage={sourceStage}
      className="relative w-full h-36 sm:h-44 shrink-0 overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#FAF9F6]"
    >
      {(fetching || !imgLoaded) && (
        <div
          className="absolute inset-0 animate-pulse bg-[#EFECE6]"
          aria-hidden="true"
        />
      )}
      {imageUrl && (
        <img
          key={imageUrl}
          ref={imgRef}
          src={imageUrl}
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
