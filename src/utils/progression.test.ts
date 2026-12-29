import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { GRAMMAR_MODULES } from '../data/grammarModules';
import { OxfordRawEntry, TenseMasteryStat } from '../types';
import { buildOxfordCourse, parseExampleLine } from './oxfordParser';
import {
  applyGrammarSessionResults,
  buildDailyMixSession,
  buildSingleTenseSession,
} from './grammarQuiz';
import {
  buildDemoEnrichmentMap,
  buildPixabayProxyUrl,
  buildWikimediaSearchUrl,
  cleanDefinitionCacheObject,
  DEF_CACHE_KEY,
  DICTIONARY_TIMEOUT_MS,
  ENRICHMENT_CACHE_KEY,
  extractDictionaryDefinition,
  extractWikimediaThumbUrl,
  getCardDefinitionDisplay,
  getMissingWordsForDay,
  sanitizeEnrichmentItem,
  sanitizeIconName,
  sanitizeImageQuery,
} from './vocabEnrichment';
import {
  buildShadowDeck,
  cleanShadowSentence,
  compareShadowTranscript,
  detectSentenceTense,
  recordShadowCompletion,
  SHADOW_STORAGE_KEY,
} from './shadow';
import {
  calculateSpeechMetrics,
  detectBonusWords,
  getCurrentCEFRLevel,
  getDayMastery,
  gradeSentencesDemo,
  isLevelUnlocked,
  updateStreakForActivity,
} from './progression';

const oxfordPath = path.resolve(process.cwd(), 'public/assets/aistudio/full-word_4c61573a.json');
const rawOxford = JSON.parse(fs.readFileSync(oxfordPath, 'utf8')) as OxfordRawEntry[];
const course = buildOxfordCourse(rawOxford, 20);

test('Oxford dataset parses A1 to C1 cleanly into 20-word daily chunks', () => {
  assert.equal(rawOxford.length, 5948);
  assert.equal(course.skippedCount, 5);
  assert.equal(course.totalWords, 5943);
  assert.equal(course.days.length, 300);
});

test('parseExampleLine splits Oxford collocation cues cleanly from sentences', () => {
  const withCue = parseExampleLine(' abandon somebody The baby had been abandoned by its mother.');
  assert.equal(withCue.pattern, 'abandon somebody');
  assert.equal(withCue.sentence, 'The baby had been abandoned by its mother.');
});

test('strict CEFR progression gates unlock sequentially from A1 through C1', () => {
  const a1Days = course.days.filter((d) => d.level === 'A1');
  const a2Days = course.days.filter((d) => d.level === 'A2');
  const b1Days = course.days.filter((d) => d.level === 'B1');
  const b2Days = course.days.filter((d) => d.level === 'B2');

  const masterLevel80 = (levelDays: typeof a1Days) =>
    levelDays.flatMap((d) => d.words.slice(0, Math.ceil(d.words.length * 0.8)).map((w) => w.id));

  assert.equal(isLevelUnlocked('A1', course.days, []), true);
  assert.equal(isLevelUnlocked('A2', course.days, []), false);

  const a1Mastered = masterLevel80(a1Days);
  assert.equal(getDayMastery(a1Days[0], a1Mastered).meetsThreshold, true);
  assert.equal(isLevelUnlocked('A2', course.days, a1Mastered), true);
  assert.equal(getCurrentCEFRLevel(course.days, a1Mastered), 'A2');

  const upToC1 = [
    ...a1Mastered,
    ...masterLevel80(a2Days),
    ...masterLevel80(b1Days),
    ...masterLevel80(b2Days),
  ];
  assert.equal(isLevelUnlocked('C1', course.days, upToC1), true);
  assert.equal(getCurrentCEFRLevel(course.days, upToC1), 'C1');
});

test('Grammar covers strictly the 5 core tenses with concise lessons and 90 3-tier questions', () => {
  assert.equal(GRAMMAR_MODULES.length, 5);
  assert.deepEqual(
    GRAMMAR_MODULES.map((m) => m.title),
    ['Simple Present', 'Simple Past', 'Present Continuous', 'Simple Future', 'Present Perfect']
  );

  const seenQuestionIds = new Set<string>();
  for (const [idx, mod] of GRAMMAR_MODULES.entries()) {
    assert.equal(mod.order, idx + 1);
    assert.ok(mod.formula.positive && mod.formula.negative && mod.formula.question);
    assert.equal(mod.examples.length, 2, `${mod.title} must have exactly 2 examples`);
    assert.ok(mod.commonMistake.wrong && mod.commonMistake.right);
    assert.equal(mod.questions.filter((q) => q.tier === 'easy').length, 6);
    assert.equal(mod.questions.filter((q) => q.tier === 'medium').length, 6);
    assert.equal(mod.questions.filter((q) => q.tier === 'hard').length, 6);
    for (const q of mod.questions) {
      assert.equal(seenQuestionIds.has(q.id), false, `Duplicate question id ${q.id}`);
      seenQuestionIds.add(q.id);
      assert.ok(q.options.includes(q.correctAnswer), `Correct answer missing in ${q.id}`);
      assert.ok(q.explanation.length > 0 && q.explanation.length <= 120);
    }
  }
  assert.equal(seenQuestionIds.size, 90);
});

test('Daily Mix rotates non-repeating mixes across attempts and dates', () => {
  const stats: Record<string, TenseMasteryStat> = {};
  const session1 = buildDailyMixSession(GRAMMAR_MODULES, stats, '2026-12-28', 1, [], 2);
  assert.equal(session1.length, 10);

  // Every tense appears exactly twice
  for (const mod of GRAMMAR_MODULES) {
    assert.equal(session1.filter((q) => q.tenseId === mod.id).length, 2);
  }

  // Second attempt avoids repeating questions from session 1
  const session2 = buildDailyMixSession(
    GRAMMAR_MODULES,
    stats,
    '2026-12-28',
    2,
    session1.map((q) => q.id),
    2
  );
  assert.equal(session2.length, 10);
  const overlap = session2.filter((q) => session1.some((s1) => s1.id === q.id));
  assert.equal(overlap.length, 0);

  // Different dates produce different orderings
  const nextDay = buildDailyMixSession(GRAMMAR_MODULES, stats, '2026-12-29', 1, [], 2);
  assert.notDeepEqual(
    session1.map((q) => q.id),
    nextDay.map((q) => q.id)
  );
});

test('Adaptive grammar difficulty escalates Easy -> Medium -> Hard at >=80% accuracy', () => {
  // Single tense scoring 3/5 (60%) stays Easy
  const stayEasy = applyGrammarSessionResults({}, [
    { tenseId: 'simple-present', isCorrect: true },
    { tenseId: 'simple-present', isCorrect: true },
    { tenseId: 'simple-present', isCorrect: true },
    { tenseId: 'simple-present', isCorrect: false },
    { tenseId: 'simple-present', isCorrect: false },
  ]);
  assert.equal(stayEasy.nextStats['simple-present'].tier, 'easy');
  assert.equal(stayEasy.promotedTenses.length, 0);

  // Daily mix scoring 2/2 (100%) on Simple Past promotes Easy -> Medium
  const toMedium = applyGrammarSessionResults({}, [
    { tenseId: 'simple-past', isCorrect: true },
    { tenseId: 'simple-past', isCorrect: true },
  ]);
  assert.equal(toMedium.nextStats['simple-past'].tier, 'medium');
  assert.deepEqual(toMedium.promotedTenses, [{ tenseId: 'simple-past', newTier: 'medium' }]);

  // Medium session scoring 4/5 (80%) promotes Medium -> Hard
  const toHard = applyGrammarSessionResults(toMedium.nextStats, [
    { tenseId: 'simple-past', isCorrect: true },
    { tenseId: 'simple-past', isCorrect: true },
    { tenseId: 'simple-past', isCorrect: true },
    { tenseId: 'simple-past', isCorrect: true },
    { tenseId: 'simple-past', isCorrect: false },
  ]);
  assert.equal(toHard.nextStats['simple-past'].tier, 'hard');

  // Single-tense practice serves questions matching the promoted Hard tier
  const hardSession = buildSingleTenseSession(
    GRAMMAR_MODULES[1],
    toHard.nextStats['simple-past'],
    '2026-12-28',
    3,
    [],
    5
  );
  assert.equal(hardSession.length, 5);
  assert.ok(hardSession.every((q) => q.tier === 'hard'));
});

test('streak counter, speech metrics, bonus words, and demo grader remain accurate', () => {
  assert.deepEqual(updateStreakForActivity(3, '2026-12-27', '2026-12-28'), {
    streak: 4,
    lastActiveDate: '2026-12-28',
  });
  const metrics = calculateSpeechMetrics('Um I usually wake up at six and uh like make breakfast er quickly', 30);
  assert.equal(metrics.wordCount, 14);
  assert.equal(metrics.fillerCount, 4);
  assert.deepEqual(
    detectBonusWords('I checked my schedule and backpack.', ['alarm', 'schedule', 'backpack']),
    ['schedule', 'backpack']
  );
  const res = gradeSentencesDemo([{ targetWord: 'alarm', sentence: 'My alarm rings at six every morning.' }]);
  assert.equal(res[0].usedProperly, true);
});

test('vocab enrichment cache v2 uses Pixabay proxy with Wikimedia Commons fallback', () => {
  const sampleWords = course.days[0].words.slice(0, 3);
  assert.equal(ENRICHMENT_CACHE_KEY, 'fluencyos_vocab_enrichment_v2');
  assert.equal(sanitizeIconName('Plane'), 'Plane');
  assert.equal(sanitizeIconName('<script>alert(1)</script>'), 'BookOpen');

  assert.equal(sanitizeImageQuery('  Morning-Coffee! Cup Extra Words ', 'coffee'), 'morning coffee');
  assert.equal(buildPixabayProxyUrl('morning coffee', 'coffee'), '/api/photo?q=morning%20coffee');
  const wikiUrl = buildWikimediaSearchUrl('morning coffee', 'coffee');
  assert.equal(
    wikiUrl,
    'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=3&gsrsearch=morning%20coffee%20filetype%3Abitmap&prop=imageinfo&iiprop=url&iiurlwidth=600&format=json&origin=*'
  );
  assert.equal(wikiUrl.includes('pollinations'), false);
  assert.equal(wikiUrl.includes('loremflickr'), false);

  const sampleWikiPayload = {
    query: {
      pages: {
        '2': {
          index: 2,
          imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/b/b2/Second.jpg' }],
        },
        '1': {
          index: 1,
          imageinfo: [{ thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/First.jpg/600px-First.jpg' }],
        },
      },
    },
  };
  assert.equal(
    extractWikimediaThumbUrl(sampleWikiPayload),
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/First.jpg/600px-First.jpg'
  );
  assert.equal(
    extractWikimediaThumbUrl({
      query: { pages: { '1': { imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/c/c3/Full.png' }] } } },
    }),
    'https://upload.wikimedia.org/wikipedia/commons/c/c3/Full.png'
  );
  assert.equal(
    extractWikimediaThumbUrl({
      query: { pages: { '1': { imageinfo: [{ thumburl: 'javascript:alert(1)' }] } } },
    }),
    null
  );
  assert.equal(extractWikimediaThumbUrl({ query: {} }), null);

  const partialCache = {
    [sampleWords[0].id]: sanitizeEnrichmentItem(
      {
        word: sampleWords[0].word,
        simpleDefinition: 'Used before a singular noun to mean one thing.',
        visualCue: 'Picture pointing to one single apple on a table.',
        iconName: 'Lightbulb',
        imageQuery: 'red apple',
        exampleEn: 'I bought a banana.',
        synonyms: ['one', 'any', 'extra-ignored'],
      },
      sampleWords[0]
    ),
  };

  assert.equal(partialCache[sampleWords[0].id].synonyms.length, 2);
  assert.equal(partialCache[sampleWords[0].id].imageQuery, 'red apple');
  assert.equal(partialCache[sampleWords[0].id].iconName, 'Lightbulb');
  const missing = getMissingWordsForDay(sampleWords, partialCache);
  assert.equal(missing.length, 2);
  assert.deepEqual(
    missing.map((w) => w.id),
    [sampleWords[1].id, sampleWords[2].id]
  );

  // Older cache entries lacking imageQuery are flagged for refresh
  const legacyCache = {
    [sampleWords[0].id]: {
      ...partialCache[sampleWords[0].id],
      imageQuery: '',
    },
  };
  assert.equal(getMissingWordsForDay([sampleWords[0]], legacyCache).length, 1);

  const demoMap = buildDemoEnrichmentMap(missing);
  assert.ok(demoMap[sampleWords[1].id].simpleDefinition.length > 0);
  assert.ok(demoMap[sampleWords[1].id].visualCue.length > 0);
  assert.ok(demoMap[sampleWords[1].id].imageQuery.length > 0);
  assert.ok(demoMap[sampleWords[1].id].iconName.length > 0);
});

test('shadow deck extracts active day examples, classifies 5 core tenses, and compares transcripts accurately', () => {
  assert.equal(SHADOW_STORAGE_KEY, 'fluency_shadow_progress');

  assert.equal(detectSentenceTense('I usually drink coffee every morning.'), 'simple-present');
  assert.equal(detectSentenceTense('Yesterday I walked to the store.'), 'simple-past');
  assert.equal(detectSentenceTense('She is reading a book right now.'), 'present-continuous');
  assert.equal(detectSentenceTense('We will practice tomorrow morning.'), 'simple-future');
  assert.equal(detectSentenceTense('They have already finished their lesson.'), 'present-perfect');

  const day1 = course.days[0];
  const deck = buildShadowDeck(day1, {}, 2);
  assert.ok(deck.length >= 10);
  assert.ok(deck.some((s) => s.tense === 'simple-present'));
  assert.ok(deck.some((s) => s.tense === 'simple-past'));
  assert.ok(deck.some((s) => s.tense === 'present-continuous'));
  assert.ok(deck.some((s) => s.tense === 'simple-future'));
  assert.ok(deck.some((s) => s.tense === 'present-perfect'));

  // Case-insensitive & punctuation-insensitive LCS match
  const diff = compareShadowTranscript(
    'I usually drink morning coffee, every day!',
    'i usually drink coffee every day',
    ['coffee']
  );
  assert.equal(diff.totalCount, 7);
  assert.equal(diff.matchedCount, 6);
  assert.equal(diff.accuracyPercent, 86);
  assert.equal(diff.words.find((w) => w.normalized === 'morning')?.matched, false);
  assert.equal(diff.words.find((w) => w.normalized === 'coffee')?.matched, true);
  assert.equal(diff.words.find((w) => w.normalized === 'coffee')?.isTarget, true);

  // Daily progress records completion and keeps best score
  const p1 = recordShadowCompletion({ date: '2026-12-28', completedIds: [], bestScores: {} }, 's1', 72, '2026-12-28');
  const p2 = recordShadowCompletion(p1, 's1', 90, '2026-12-28');
  const p3 = recordShadowCompletion(p2, 's1', 60, '2026-12-28');
  assert.deepEqual(p3.completedIds, ['s1']);
  assert.equal(p3.bestScores.s1, 90);
});

test('cleanShadowSentence strips dictionary glosses, brackets, and stray equals signs', () => {
  assert.equal(
    cleanShadowSentence("Brown doesn't suit you (= brown clothes do not)."),
    "Brown doesn't suit you."
  );
  assert.equal(
    cleanShadowSentence('That movie was awesome (informal) [spoken] = really great !'),
    'That movie was awesome really great!'
  );
  assert.equal(
    cleanShadowSentence('  We   arrived   early  (before noon) ,  ready to work.  '),
    'We arrived early, ready to work.'
  );

  // Comparison also strips dictionary glosses before scoring
  const diff = compareShadowTranscript(
    "Brown doesn't suit you (= brown clothes do not).",
    "brown doesn't suit you"
  );
  assert.equal(diff.totalCount, 4);
  assert.equal(diff.matchedCount, 4);
  assert.equal(diff.accuracyPercent, 100);

  // Deck builder strips glosses from vocab examples
  const syntheticDeck = buildShadowDeck(
    {
      day: 999,
      level: 'A1',
      title: 'Test',
      subtitleId: '',
      scenarioPrompt: '',
      speakingStarter: '',
      iconName: 'BookOpen',
      words: [
        {
          id: 't1',
          word: 'suit',
          type: 'verb',
          cefr: 'A1',
          phonetic: '/suːt/',
          example: "Brown doesn't suit you (= brown clothes do not).",
        },
      ],
    },
    {},
    0
  );
  assert.equal(syntheticDeck[0].text, "Brown doesn't suit you.");
});

test('fluency_def_cache strips empty/null/undefined entries, enforces 8000ms timeout, and never leaves definitions blank', () => {
  assert.equal(DEF_CACHE_KEY, 'fluency_def_cache');
  assert.equal(DICTIONARY_TIMEOUT_MS, 8000);

  const { cleaned, removedCount } = cleanDefinitionCacheObject({
    emptyStr: '',
    wsStr: '   ',
    nullVal: null,
    undefVal: undefined,
    nullStr: 'null',
    emptyObj: { word: 'emptyObj', definition: '   ', partOfSpeech: 'noun' },
    placeholderObj: {
      word: 'test',
      definition: 'A common English noun used at CEFR A1 level.',
      partOfSpeech: 'noun',
    },
    About: {
      word: 'about',
      definition: 'On the subject of; concerning.',
      partOfSpeech: 'preposition',
    },
    apple: 'A round crisp fruit.',
  });

  assert.equal(removedCount, 7);
  assert.deepEqual(Object.keys(cleaned).sort(), ['about', 'apple']);
  assert.equal(cleaned.about.definition, 'On the subject of; concerning.');
  assert.equal(cleaned.apple.definition, 'A round crisp fruit.');

  const sampleWord = {
    id: 'w1',
    word: 'about',
    type: 'preposition',
    cefr: 'A1' as const,
    phonetic: '/əˈbaʊt/',
    example: 'Tell me about your day.',
  };

  const extracted = extractDictionaryDefinition(
    [
      {
        meanings: [
          {
            partOfSpeech: 'adverb',
            definitions: [{ definition: 'Approximately.' }],
          },
          {
            partOfSpeech: 'preposition',
            synonyms: ['regarding', 'concerning'],
            definitions: [
              {
                definition: 'On the subject of; concerning.',
                example: 'We talked about the plan.',
              },
            ],
          },
        ],
      },
    ],
    sampleWord
  );
  assert.ok(extracted);
  assert.equal(extracted.partOfSpeech, 'preposition');
  assert.equal(extracted.definition, 'On the subject of; concerning.');
  assert.deepEqual(extracted.synonyms, ['regarding', 'concerning']);

  // Ready state uses dictionary definition
  assert.deepEqual(getCardDefinitionDisplay(sampleWord, extracted, undefined, false), {
    text: 'On the subject of; concerning.',
    partOfSpeech: 'preposition',
    status: 'ready',
  });

  // Loading state displays subtle loading label
  assert.deepEqual(getCardDefinitionDisplay(sampleWord, undefined, undefined, true), {
    text: 'Loading definition...',
    partOfSpeech: 'preposition',
    status: 'loading',
  });

  // Failure fallback displays partOfSpeech + exampleEn context, never blank
  const fallback = getCardDefinitionDisplay(sampleWord, undefined, undefined, false);
  assert.equal(fallback.status, 'fallback');
  assert.ok(fallback.text.includes('preposition'));
  assert.ok(fallback.text.includes('Tell me about your day.'));
});
