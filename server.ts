import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-helium';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getUpstreamErrorPayload(error: unknown): { status: number; message: string } {
  const errObj = error as { status?: number; message?: string };
  const msg = typeof errObj?.message === 'string' ? errObj.message : 'Unexpected server error.';
  if (errObj?.status === 400 && /API_KEY_INVALID/i.test(msg)) {
    return {
      status: 400,
      message: 'The configured Gemini API key is invalid. Check it in Settings > Secrets, or switch on Demo Mode in app Settings.',
    };
  }
  if (errObj?.status === 403 || /PERMISSION_DENIED/i.test(msg)) {
    return {
      status: 403,
      message: 'Gemini API access was denied for the configured key. Check Settings > Secrets, or switch on Demo Mode.',
    };
  }
  if (errObj?.status === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
    return {
      status: 429,
      message: 'Gemini API quota reached. Please wait a moment and try again, or switch on Demo Mode.',
    };
  }
  return {
    status: 502,
    message: 'Could not reach the Gemini grading service right now. Please try again or enable Demo Mode in Settings.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  const ENRICHMENT_ICON_ALLOWLIST = new Set([
    'BookOpen', 'Compass', 'Clock', 'Sun', 'Moon', 'Cloud', 'Home', 'Coffee',
    'Utensils', 'Briefcase', 'Users', 'Heart', 'Star', 'MapPin', 'Car', 'Plane',
    'ShoppingBag', 'Wallet', 'Phone', 'Mail', 'Calendar', 'CheckCircle2',
    'AlertCircle', 'Lightbulb', 'Target', 'Zap', 'Flame', 'Award', 'Music',
    'Camera', 'Globe', 'Key', 'Lock', 'Search', 'MessageSquare', 'ArrowRight',
    'TrendingUp', 'Smile', 'Shield', 'Layers', 'Flag', 'Gift', 'Activity',
  ]);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, apiConfigured: Boolean(getGeminiClient()) });
  });

  // Server-side Pixabay photo proxy so PIXABAY_API_KEY never ships to the browser
  app.get('/api/photo', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q : '';
    const keyword = rawQuery
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .split(' ')
      .slice(0, 3)
      .join(' ')
      .slice(0, 40);

    if (!keyword) {
      return res.status(400).json({ configured: false, url: null, error: 'Missing query parameter q.' });
    }

    const pixabayKey = process.env.PIXABAY_API_KEY?.trim();
    if (!pixabayKey || pixabayKey === 'MY_PIXABAY_API_KEY') {
      return res.json({ configured: false, url: null });
    }

    try {
      const apiUrl = `https://pixabay.com/api/?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(keyword)}&image_type=photo&orientation=horizontal&per_page=3&safesearch=true`;
      const response = await fetch(apiUrl, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) {
        return res.status(502).json({ configured: true, url: null });
      }
      const data = (await response.json()) as {
        hits?: Array<{ webformatURL?: unknown }>;
      };
      const candidate = data.hits?.[0]?.webformatURL;
      if (typeof candidate === 'string') {
        try {
          const parsed = new URL(candidate);
          if (parsed.protocol === 'https:') {
            return res.json({ configured: true, url: parsed.toString() });
          }
        } catch {
          // Invalid URL ignored
        }
      }
      return res.json({ configured: true, url: null });
    } catch {
      return res.status(502).json({ configured: true, url: null });
    }
  });

  // Single batched endpoint to enrich up to 20 daily words in English-to-English immersion style
  app.post('/api/enrich-vocab', async (req, res) => {
    try {
      const { level, dayTitle, words } = req.body ?? {};
      if (!Array.isArray(words) || words.length === 0 || words.length > 20) {
        return res.status(400).json({ error: 'Provide between 1 and 20 words to enrich.' });
      }

      const cleaned = words
        .map((item: unknown) => {
          const rec = item as { id?: unknown; word?: unknown; type?: unknown; example?: unknown };
          const id = typeof rec?.id === 'string' ? rec.id.trim().slice(0, 40) : '';
          const word = typeof rec?.word === 'string' ? rec.word.trim().slice(0, 60) : '';
          const type = typeof rec?.type === 'string' ? rec.type.trim().slice(0, 30) : 'word';
          const example = typeof rec?.example === 'string' ? rec.example.trim().slice(0, 200) : '';
          return { id, word, type, example };
        })
        .filter((w) => w.id && w.word);

      if (cleaned.length === 0) {
        return res.status(400).json({ error: 'Invalid word payload.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured yet.',
        });
      }

      const safeLevel = typeof level === 'string' ? level.slice(0, 10) : 'A1';
      const safeTitle = typeof dayTitle === 'string' ? dayTitle.slice(0, 60) : 'Daily Vocabulary';
      const iconList = [...ENRICHMENT_ICON_ALLOWLIST].join(', ');

      const prompt = [
        `Create English-to-English learner flashcard details for these ${cleaned.length} Oxford ${safeLevel} words (set "${safeTitle}").`,
        'STRICT rules: English ONLY (NO Indonesian or other languages), NO emojis, keep tone warm and crystal clear like Oxford Learner’s Dictionary.',
        'For each word in the exact same order, return:',
        '- "word": exact input word',
        '- "simpleDefinition": short, crystal-clear English definition using easy everyday words (max 15 words)',
        '- "visualCue": brief 1-sentence mental picture illustrating the word so a learner can visualize it',
        `- "iconName": pick ONE best matching Lucide icon name from ONLY this list: ${iconList}`,
        '- "imageQuery": concrete photo search query of 1-3 simple English nouns for stock photography (e.g. "morning coffee", "office desk", "running shoes")',
        '- "exampleEn": one natural everyday English example sentence',
        '- "synonyms": array of 1-2 common easy English synonyms (or empty array if none naturally exist like articles)',
        'Words:',
        ...cleaned.map((w, idx) => `${idx + 1}. "${w.word}" (${w.type})${w.example ? ` — ref: "${w.example}"` : ''}`),
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction:
          'You are an Oxford Learner’s Dictionary writer creating ultra-clean English-to-English flashcards. Never include non-English text or emojis. Return strict JSON only.',
        input: prompt,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                word: { type: 'string' },
                simpleDefinition: { type: 'string' },
                visualCue: { type: 'string' },
                iconName: { type: 'string' },
                imageQuery: { type: 'string' },
                exampleEn: { type: 'string' },
                synonyms: {
                  type: 'array',
                  items: { type: 'string' },
                },
              },
              required: [
                'word',
                'simpleDefinition',
                'visualCue',
                'iconName',
                'imageQuery',
                'exampleEn',
                'synonyms',
              ],
            },
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'Enrichment returned an empty response.' });
      }

      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed)) {
        return res.status(502).json({ error: 'Enrichment returned an unexpected format.' });
      }

      const sanitizeServerImageQuery = (value: unknown, word: string): string => {
        if (typeof value !== 'string') {
          return word.replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().split(' ').slice(0, 2).join(' ') || 'learning';
        }
        const cleanedText = value
          .replace(/[\r\n\t]+/g, ' ')
          .replace(/[^a-zA-Z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        if (!cleanedText) {
          return word.replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().split(' ').slice(0, 2).join(' ') || 'learning';
        }
        return cleanedText.split(' ').slice(0, 2).join(' ').slice(0, 40);
      };

      const items = cleaned.map((orig, idx) => {
        const match = (parsed[idx] ?? {}) as Record<string, unknown>;
        const rawIcon = typeof match.iconName === 'string' ? match.iconName.trim() : '';
        const safeIcon = ENRICHMENT_ICON_ALLOWLIST.has(rawIcon) ? rawIcon : 'BookOpen';
        const synonyms = Array.isArray(match.synonyms)
          ? match.synonyms
              .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
              .map((s) => s.trim().slice(0, 32))
              .slice(0, 2)
          : [];

        const safeDefinition =
          typeof match.simpleDefinition === 'string' && match.simpleDefinition.trim()
            ? match.simpleDefinition.trim().slice(0, 140)
            : `A common ${orig.type} used in everyday English.`;

        return {
          id: orig.id,
          word: orig.word,
          definition: safeDefinition,
          simpleDefinition: safeDefinition,
          visualCue:
            typeof match.visualCue === 'string' && match.visualCue.trim()
              ? match.visualCue.trim().slice(0, 160)
              : `Picture someone using "${orig.word}" naturally in daily life.`,
          iconName: safeIcon,
          imageQuery: sanitizeServerImageQuery(match.imageQuery, orig.word),
          exampleEn:
            typeof match.exampleEn === 'string' && match.exampleEn.trim()
              ? match.exampleEn.trim().slice(0, 220)
              : orig.example || `I use the word "${orig.word}" in conversation.`,
          synonyms,
        };
      });

      return res.json({ items });
    } catch (error) {
      const payload = getUpstreamErrorPayload(error);
      return res.status(payload.status).json({ error: payload.message });
    }
  });

  // Quota-saving single batch endpoint for grading all 5 daily sentences at once
  app.post('/api/grade-sentences', async (req, res) => {
    try {
      const { dayTitle, level, sentences } = req.body ?? {};
      if (!Array.isArray(sentences) || sentences.length === 0 || sentences.length > 5) {
        return res.status(400).json({ error: 'Please provide between 1 and 5 sentences to check.' });
      }

      const cleaned = sentences.map((item: unknown) => {
        const rec = item as { targetWord?: unknown; sentence?: unknown };
        const targetWord = typeof rec?.targetWord === 'string' ? rec.targetWord.trim().slice(0, 60) : '';
        const sentence = typeof rec?.sentence === 'string' ? rec.sentence.trim().slice(0, 280) : '';
        return { targetWord, sentence };
      });

      if (cleaned.some((s) => !s.targetWord || !s.sentence)) {
        return res.status(400).json({ error: 'Every sentence must include a target word and text.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server yet. Add it in Settings > Secrets, or toggle Demo Mode in Fluency Settings.',
        });
      }

      const safeTheme = typeof dayTitle === 'string' ? dayTitle.slice(0, 80) : 'Daily English';
      const safeLevel = typeof level === 'string' ? level.slice(0, 10) : 'A1';

      const prompt = [
        `Grade these ${cleaned.length} learner sentences for an Indonesian learner studying English CEFR ${safeLevel} theme "${safeTheme}".`,
        'Return feedback for each sentence in the exact same order.',
        'Keep "feedbackId" concise (1-2 friendly sentences in natural Indonesian explaining what works or what to fix).',
        'Set "grammarFix" to the corrected English sentence (or the original sentence if already accurate).',
        'Set "naturalAlternative" to how a native speaker would say it casually and naturally.',
        'Set "score" to an integer from 1 to 10.',
        'Sentences:',
        ...cleaned.map((item, idx) => `${idx + 1}. Target word: "${item.targetWord}" | Sentence: "${item.sentence}"`),
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction:
          'You are Fluency, a concise, supportive English coach for Indonesian learners. Respond strictly in the requested JSON schema with practical, encouraging feedback.',
        input: prompt,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                targetWord: { type: 'string' },
                sentence: { type: 'string' },
                usedProperly: { type: 'boolean' },
                grammarFix: { type: 'string' },
                naturalAlternative: { type: 'string' },
                feedbackId: { type: 'string' },
                score: { type: 'integer' },
              },
              required: [
                'targetWord',
                'sentence',
                'usedProperly',
                'grammarFix',
                'naturalAlternative',
                'feedbackId',
                'score',
              ],
            },
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'The grading service returned an empty response.' });
      }

      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed)) {
        return res.status(502).json({ error: 'The grading service returned an unexpected format.' });
      }

      const results = cleaned.map((orig, idx) => {
        const match = parsed[idx] ?? {};
        const scoreNum = Number(match.score);
        return {
          targetWord: orig.targetWord,
          sentence: orig.sentence,
          usedProperly: Boolean(match.usedProperly),
          grammarFix: typeof match.grammarFix === 'string' && match.grammarFix.trim() ? match.grammarFix.trim() : orig.sentence,
          naturalAlternative:
            typeof match.naturalAlternative === 'string' && match.naturalAlternative.trim()
              ? match.naturalAlternative.trim()
              : orig.sentence,
          feedbackId:
            typeof match.feedbackId === 'string' && match.feedbackId.trim()
              ? match.feedbackId.trim()
              : 'Kalimat sudah diterima.',
          score: Number.isFinite(scoreNum) ? Math.max(1, Math.min(10, Math.round(scoreNum))) : 7,
        };
      });

      return res.json({ results });
    } catch (error) {
      const payload = getUpstreamErrorPayload(error);
      return res.status(payload.status).json({ error: payload.message });
    }
  });

  // Conversational AI Speaking Coach turn
  app.post('/api/speak-coach', async (req, res) => {
    try {
      const { transcript, dayTitle, level, bonusWords, history } = req.body ?? {};
      const safeTranscript = typeof transcript === 'string' ? transcript.trim().slice(0, 1200) : '';
      if (!safeTranscript) {
        return res.status(400).json({ error: 'Please speak or type something before sending.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server yet. Add it in Settings > Secrets, or toggle Demo Mode in Fluency Settings.',
        });
      }

      const safeTheme = typeof dayTitle === 'string' ? dayTitle.slice(0, 80) : 'Daily English';
      const safeLevel = typeof level === 'string' ? level.slice(0, 10) : 'A1';
      const safeBonus = Array.isArray(bonusWords)
        ? bonusWords.filter((w): w is string => typeof w === 'string').slice(0, 6)
        : [];
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h) => {
              const rec = h as { role?: unknown; text?: unknown };
              const role = rec?.role === 'tutor' ? 'Tutor' : 'Learner';
              const text = typeof rec?.text === 'string' ? rec.text.trim().slice(0, 300) : '';
              return text ? `${role}: ${text}` : '';
            })
            .filter(Boolean)
        : [];

      const prompt = [
        `Topic: ${safeTheme} (CEFR ${safeLevel}).`,
        safeBonus.length ? `Bonus target words: ${safeBonus.join(', ')}.` : '',
        safeHistory.length ? `Recent conversation:\n${safeHistory.join('\n')}` : '',
        `Learner just said: "${safeTranscript}"`,
        'Respond with:',
        '1. "feedbackId": concise grammar and phrasing feedback in Indonesian (max 2 short sentences). Be warm, specific, and practical.',
        '2. "followUpEn": ONE natural, friendly follow-up question in English tied to the topic and learner reply.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        system_instruction:
          'You are a friendly English speaking coach helping Indonesian learners build daily speaking confidence. Keep replies short, natural, and conversational without emojis.',
        input: prompt,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              feedbackId: { type: 'string' },
              followUpEn: { type: 'string' },
            },
            required: ['feedbackId', 'followUpEn'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'The speaking coach returned an empty response.' });
      }

      const parsed = JSON.parse(rawText) as { feedbackId?: unknown; followUpEn?: unknown };
      const feedbackId =
        typeof parsed.feedbackId === 'string' && parsed.feedbackId.trim()
          ? parsed.feedbackId.trim()
          : 'Jawabanmu sudah jelas! Teruskan latihan bicara singkat setiap hari.';
      const followUpEn =
        typeof parsed.followUpEn === 'string' && parsed.followUpEn.trim()
          ? parsed.followUpEn.trim()
          : 'Could you tell me one more detail about that?';

      return res.json({ feedbackId, followUpEn });
    } catch (error) {
      const payload = getUpstreamErrorPayload(error);
      return res.status(payload.status).json({ error: payload.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fluency server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Fluency server:', err);
  process.exit(1);
});
