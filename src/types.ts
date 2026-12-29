export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';

export type TabKey = 'path' | 'vocab' | 'grammar' | 'shadow' | 'speak';

export type WordType = string;

export interface OxfordRawEntry {
  id: number;
  value?: {
    word?: string;
    href?: string;
    type?: string;
    level?: string;
    phonetics?: {
      us?: string;
      uk?: string;
    };
    examples?: string[];
  };
}

export interface VocabWord {
  id: string;
  word: string;
  type: WordType;
  cefr: CEFRLevel;
  phonetic: string;
  phoneticUk?: string;
  meaningId?: string;
  example: string;
  exampleId?: string;
  examples?: string[];
  usagePattern?: string;
  href?: string;
}

export interface VocabEnrichment {
  word: string;
  definition?: string;
  simpleDefinition: string;
  visualCue: string;
  iconName: string;
  imageQuery: string;
  imageUrl?: string | null;
  exampleEn: string;
  synonyms: string[];
}

export interface DefinitionCacheEntry {
  word: string;
  definition: string;
  partOfSpeech: string;
  exampleEn?: string;
  synonyms?: string[];
}

export interface VocabDay {
  day: number;
  levelDay?: number;
  level: CEFRLevel;
  title: string;
  subtitleId: string;
  scenarioPrompt: string;
  speakingStarter: string;
  iconName:
    | 'Sunrise'
    | 'Coffee'
    | 'Briefcase'
    | 'Home'
    | 'Users'
    | 'ShoppingBag'
    | 'CloudSun'
    | 'Clock'
    | 'Smile'
    | 'Bus'
    | 'Sprout'
    | 'Compass'
    | 'HeartPulse'
    | 'Award'
    | 'Cpu'
    | 'BookOpen';
  words: VocabWord[];
}

export type GrammarTier = 'easy' | 'medium' | 'hard';

export interface GrammarExample {
  en: string;
  id: string;
}

export interface GrammarMistake {
  wrong: string;
  right: string;
  noteId: string;
}

export interface GrammarQuestion {
  id: string;
  tenseId: string;
  tier: GrammarTier;
  kind: 'fill' | 'context' | 'correction' | 'mixed';
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface GrammarModule {
  id: string;
  order: number;
  level: CEFRLevel;
  title: string;
  titleId: string;
  formula: {
    positive: string;
    negative: string;
    question: string;
  };
  examples: [GrammarExample, GrammarExample];
  commonMistake: GrammarMistake;
  questions: GrammarQuestion[];
}

export interface TenseMasteryStat {
  correct: number;
  total: number;
  tier: GrammarTier;
  lastScore?: number;
}

export interface SentenceSubmissionItem {
  targetWord: string;
  sentence: string;
}

export interface SentenceFeedbackItem {
  targetWord: string;
  sentence: string;
  usedProperly: boolean;
  grammarFix: string;
  naturalAlternative: string;
  feedbackId: string;
  score: number;
}

export interface SpeechMetrics {
  wordCount: number;
  wpm: number;
  fillerCount: number;
  fillerBreakdown: Record<string, number>;
}

export interface CoachMessage {
  id: string;
  role: 'user' | 'tutor';
  text: string;
  feedbackId?: string;
  metrics?: SpeechMetrics;
  bonusWordsUsed?: string[];
  timestamp: string;
}

export interface DailyActivityEntry {
  xp: number;
  vocab: number;
  grammar: number;
  shadow: number;
  speak: number;
}

export interface UserProgress {
  activeDay: number;
  masteredWordIds: string[];
  reviewWordIds: string[];
  grammarQuizScores: Record<string, number>;
  grammarStats: Record<string, TenseMasteryStat>;
  dailyGrammarDate: string | null;
  dailyGrammarAttempt: number;
  seenGrammarQuestionIds: string[];
  completedSentenceDays: number[];
  xp: number;
  streak: number;
  lastActiveDate: string | null;
  demoMode: boolean;
  dailyActivityLog?: Record<string, DailyActivityEntry>;
}

export type ShadowTenseFilter =
  | 'all'
  | 'simple-present'
  | 'simple-past'
  | 'present-continuous'
  | 'simple-future'
  | 'present-perfect';

export type ShadowTenseId = Exclude<ShadowTenseFilter, 'all'>;

export interface ShadowSentenceItem {
  id: string;
  text: string;
  targetWords: string[];
  tense: ShadowTenseId;
  source: 'vocab' | 'cache' | 'bank';
}

export interface ShadowWordResult {
  word: string;
  normalized: string;
  matched: boolean;
  isTarget: boolean;
}

export interface ShadowComparisonResult {
  words: ShadowWordResult[];
  matchedCount: number;
  totalCount: number;
  accuracyPercent: number;
}

export interface ShadowProgress {
  date: string;
  completedIds: string[];
  bestScores: Record<string, number>;
}

