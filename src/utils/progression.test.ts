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
  buildFallbackImageUrls,
  buildWikimediaSearchUrl,
  ENRICHMENT_CACHE_KEY,
  extractWikimediaThumbUrl,
  getMissingWordsForDay,
  hashCode,
  sanitizeEnrichmentItem,
  sanitizeIconName,
  sanitizeImageQuery,
} from './vocabEnrichment';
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

test('vocab enrichment cache v2 builds prioritized 3-source photo fallback URLs', () => {
  const sampleWords = course.days[0].words.slice(0, 3);
  assert.equal(ENRICHMENT_CACHE_KEY, 'fluencyos_vocab_enrichment_v2');
  assert.equal(sanitizeIconName('Plane'), 'Plane');
  assert.equal(sanitizeIconName('<script>alert(1)</script>'), 'BookOpen');

  assert.equal(sanitizeImageQuery('  Morning-Coffee! Cup Extra Words ', 'coffee'), 'morning coffee');
  const wikiUrl = buildWikimediaSearchUrl('morning coffee', 'coffee');
  assert.equal(
    wikiUrl,
    'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=3&gsrsearch=morning%20coffee%20filetype%3Abitmap&prop=imageinfo&iiprop=url&iiurlwidth=600&format=json&origin=*'
  );

  const fallbacks = buildFallbackImageUrls('morning coffee', 'coffee');
  assert.equal(fallbacks.length, 2);
  assert.equal(
    fallbacks[0],
    `https://loremflickr.com/600/400/morning%20coffee?lock=${Math.abs(hashCode('coffee'))}`
  );
  assert.equal(
    fallbacks[1],
    'https://image.pollinations.ai/prompt/simple%20clean%20photo%20of%20morning%20coffee?width=600&height=400&nologo=true'
  );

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
