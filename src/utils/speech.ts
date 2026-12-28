export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function pickPreferredUSVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const usVoices = voices.filter((v) => v.lang.toLowerCase() === 'en-us');
  const pool = usVoices.length > 0 ? usVoices : voices.filter((v) => v.lang.toLowerCase().startsWith('en-us'));
  return (
    pool.find((v) => /google us english/i.test(v.name)) ||
    pool.find((v) => /samantha/i.test(v.name)) ||
    pool.find((v) => /microsoft aria/i.test(v.name)) ||
    pool.find((v) => /natural|neural|aria|jenny/i.test(v.name)) ||
    pool[0] ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    null
  );
}

export function speakText(text: string, rate = 0.94): void {
  if (!isSpeechSynthesisSupported() || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = rate;
    utterance.pitch = 1;
    const preferred = pickPreferredUSVoice(window.speechSynthesis.getVoices());
    if (preferred) {
      utterance.voice = preferred;
    }
    window.speechSynthesis.speak(utterance);
  } catch {
    // Silently ignore if speech synthesis is blocked
  }
}

export function speakUSWithCallbacks(
  text: string,
  options: {
    rate: number;
    onStart?: (voiceName: string | null) => void;
    onEnd?: () => void;
    onError?: () => void;
  }
): void {
  if (!isSpeechSynthesisSupported() || !text.trim()) {
    options.onError?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = options.rate;
    utterance.pitch = 1;
    const preferred = pickPreferredUSVoice(window.speechSynthesis.getVoices());
    if (preferred) {
      utterance.voice = preferred;
    }
    utterance.onstart = () => options.onStart?.(preferred?.name ?? null);
    utterance.onend = () => options.onEnd?.();
    utterance.onerror = () => options.onError?.();
    window.speechSynthesis.speak(utterance);
  } catch {
    options.onError?.();
  }
}

export function pauseSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.pause();
  } catch {
    // ignore
  }
}

export function resumeSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.resume();
  } catch {
    // ignore
  }
}

export function stopSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}

export interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<BrowserSpeechRecognitionResult>;
}

export interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

export interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}
