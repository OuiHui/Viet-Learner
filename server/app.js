import express from 'express';
import db from '../lib/db.js';
import { ARTICLES, DICTIONARY } from '../lib/articlesData.js';
import {
  analyzePhraseWithOllama,
  extractJsonObject,
  generateGradedArticleWithOllama,
  getOllamaStatus,
  runLocalAgent,
  searchDialectDatabase,
  simplifyNewsWithOllama
} from '../lib/localAgent.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

const AGENT_SYSTEM_PROMPT = `You are a friendly, native Vietnamese language tutor and autonomous agent integrated into the Viet Learner app.
Rules:
1. Preserve Vietnamese diacritics (tone marks) accurately in every Vietnamese word or sentence.
2. Explain compound words (từ ghép), Sino-Vietnamese roots (từ Hán Việt) when helpful, and exact pronoun/register usage (anh, em, mình, tớ, bạn, chú, bác, ạ).
3. Highlight Northern (Hà Nội) vs. Southern (Sài Gòn) dialect differences when relevant; you can call 'lookup_dialect' to check the app's dialect notes.
4. When the user wants to practice, quiz, or review words, call 'get_user_vocabulary' or 'get_flashcards' first so exercises use words they are actively learning.
5. When the user asks to save a word/phrase or struggles with a useful expression, call 'save_flashcard' or 'save_vocabulary' directly and confirm what you saved.
6. Keep explanations clear, concise, and practical for English-speaking learners.`;

// --- Shared helpers ---

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function parseJsonSafe(res, providerName) {
  const raw = await res.text();
  const trimmed = raw.trim();
  if (!res.ok) {
    throw new Error(`${providerName} returned HTTP ${res.status}`);
  }
  if (!trimmed || trimmed.startsWith('<')) {
    throw new Error(`${providerName} returned HTML instead of JSON (HTTP ${res.status})`);
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error(`${providerName} returned invalid JSON`);
  }
}

function lookupLocalGlossary(text, from = 'vi', to = 'en') {
  const key = (text || '').toLowerCase().trim();
  if (!key) return null;

  if (from === 'vi' && to === 'en') {
    const entry = DICTIONARY[key];
    if (entry?.definition) {
      return {
        translation: entry.definition,
        pronunciation: entry.pronunciation || '',
        engine: 'dictionary'
      };
    }
  }

  const dialectMatch = findDialectDifference(key);
  if (dialectMatch) {
    if (from === 'en' && to === 'vi') {
      return {
        translation: dialectMatch.southern,
        pronunciation: '',
        dialectMatch,
        engine: 'dictionary'
      };
    }
    if (from === 'vi' && to === 'en' && Array.isArray(dialectMatch.keys) && dialectMatch.keys[0]) {
      return {
        translation: dialectMatch.keys[0],
        pronunciation: '',
        dialectMatch,
        engine: 'dictionary'
      };
    }
  }

  return null;
}

async function translateText(text, from = 'vi', to = 'en') {
  const encoded = encodeURIComponent(text);
  const errors = [];

  // 1. Google Translate (gtx)
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from}&tl=${to}&dt=t&q=${encoded}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'application/json, text/plain, */*'
      },
      signal: AbortSignal.timeout(6000)
    });
    const json = await parseJsonSafe(res, 'Google Translate (gtx)');
    if (Array.isArray(json?.[0])) {
      const joined = json[0].map((item) => item?.[0] || '').join('').trim();
      if (joined) return { text: joined, engine: 'google' };
    }
    throw new Error('Google Translate (gtx) returned empty result');
  } catch (err) {
    errors.push(err.message);
  }

  // 2. Google Translate (dict-chrome-ex endpoint)
  try {
    const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${from}&tl=${to}&q=${encoded}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'application/json, text/plain, */*'
      },
      signal: AbortSignal.timeout(6000)
    });
    const json = await parseJsonSafe(res, 'Google Translate (chrome)');
    if (Array.isArray(json) && json.length > 0) {
      const first = json[0];
      const joined = typeof first === 'string'
        ? first.trim()
        : Array.isArray(first)
          ? first[0]
          : '';
      if (joined) return { text: String(joined).trim(), engine: 'google' };
    }
    throw new Error('Google Translate (chrome) returned empty result');
  } catch (err) {
    errors.push(err.message);
  }

  // 3. MyMemory free fallback API
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encoded}&langpair=${encodeURIComponent(from)}|${encodeURIComponent(to)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(7000)
    });
    const json = await parseJsonSafe(res, 'MyMemory');
    const translated = json?.responseData?.translatedText;
    if (
      translated &&
      typeof translated === 'string' &&
      !/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(translated)
    ) {
      return { text: translated.trim(), engine: 'mymemory' };
    }
    throw new Error('MyMemory returned empty or rate-limited response');
  } catch (err) {
    errors.push(err.message);
  }

  const combined = errors.join(' | ');
  console.warn('All external translation providers failed:', combined);
  const err = new Error(
    'Translation services are temporarily unavailable (rate-limited or blocked). Start Ollama locally for offline contextual translation.'
  );
  err.code = 'TRANSLATE_UNAVAILABLE';
  err.details = combined;
  throw err;
}

async function googleTranslateFetch(text, from = 'vi', to = 'en', fallback = '') {
  try {
    const result = await translateText(text, from, to);
    return result.text || fallback;
  } catch (err) {
    console.warn('Background translation failed:', err.message);
    return fallback;
  }
}

function findDialectDifference(word) {
  if (!word) return null;
  const matches = searchDialectDatabase(word);
  if (matches.length > 0) return matches[0];

  const lower = word.toLowerCase().trim().replace(/^(a|an|the)\s+/, '');
  if (lower.length > 3 && lower.endsWith('s') && !lower.endsWith('ss') && !lower.endsWith('us')) {
    const singularMatches = searchDialectDatabase(lower.slice(0, -1));
    if (singularMatches.length > 0) return singularMatches[0];
  }
  return null;
}

async function getTatoebaSentence(viWord) {
  const url = `https://tatoeba.org/en/api_v0/search?from=vie&to=eng&query=${encodeURIComponent(viWord)}&orphans=no&sort=relevance`;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      signal: AbortSignal.timeout(2500)
    });
    if (res.ok) {
      const json = await res.json();
      if (json && json.results && json.results.length > 0) {
        for (const result of json.results) {
          if (result.text && result.translations) {
            for (const transGroup of result.translations) {
              for (const trans of transGroup) {
                if (trans.lang === 'eng' && trans.text) {
                  return {
                    sentence: result.text.trim(),
                    translation: trans.text.trim()
                  };
                }
              }
            }
          }
        }
      }
    }
  } catch {
    // Ignore Tatoeba errors and fallback
  }
  return null;
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function cleanText(str) {
  if (!str) return '';
  return decodeHtmlEntities(
    str
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSourceName(urlStr) {
  try {
    const hostname = new URL(urlStr).hostname.replace(/^www\./, '');
    if (hostname.includes('vnexpress')) return 'VnExpress News';
    if (hostname.includes('tuoitre')) return 'Tuổi Trẻ News';
    if (hostname.includes('thanhnien')) return 'Thanh Niên News';
    if (hostname.includes('dantri')) return 'Dân Trí News';
    return hostname;
  } catch {
    return 'Web News';
  }
}

function extractParagraphsFromHtml(html) {
  const pMatches =
    html.match(/<p[^>]*class="[^"]*Normal[^"]*"[^>]*>([\s\S]*?)<\/p>/gi) ||
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1]?.match(/<p[^>]*>([\s\S]*?)<\/p>/gi) ||
    html.match(/<p[^>]*>([\s\S]*?)<\/p>/gi);

  if (!pMatches) return '';
  return pMatches
    .slice(0, 6)
    .map((p) => cleanText(p))
    .filter((txt) => txt.length > 30 && !txt.includes('Ảnh:') && !txt.toLowerCase().includes('cookie'))
    .join(' ');
}

function splitSentences(text) {
  const sentenceRegex = /[^.!?\s][^.!?]*(?:[.!?](?!\d)+|$)/g;
  const matches = text.match(sentenceRegex) || [];
  return matches
    .map((s) => s.trim())
    .filter((s) => s.length > 10 && !s.includes('VnExpress') && !s.includes('Ảnh:'));
}

// --- AGENT ---

app.get('/api/agent', async (_req, res) => {
  const status = await getOllamaStatus();
  res.json(status);
});

app.post('/api/agent', async (req, res) => {
  try {
    const { messages, contextArticle, model } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages array is required' });
    }

    const systemContext = contextArticle
      ? `${AGENT_SYSTEM_PROMPT}\n\nThe user is currently reading this article in the Reading Lounge:\n${contextArticle}`
      : AGENT_SYSTEM_PROMPT;

    const fullMessages = [
      { role: 'system', content: systemContext },
      ...messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    ];

    const result = await runLocalAgent(fullMessages, { model, useTools: true });
    res.json(result);
  } catch (err) {
    const status = err.code === 'OLLAMA_OFFLINE' || err.code === 'OLLAMA_NO_MODELS' ? 503 : 500;
    res.status(status).json({
      error: err.message || 'Failed to connect to local LLM',
      code: err.code || 'AGENT_ERROR'
    });
  }
});

// --- ARTICLES ---

app.get('/api/articles', async (_req, res) => {
  await db.connect();
  try {
    const dbArticles = await db.getArticles();
    const plainDbArticles = JSON.parse(JSON.stringify(dbArticles));
    const formattedDbArticles = plainDbArticles.map((art) => ({
      ...art,
      id: art.id || art._id
    }));
    res.json([...ARTICLES, ...formattedDbArticles]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/articles', async (req, res) => {
  await db.connect();
  try {
    const { title, level, sentences, source } = req.body || {};
    if (!title || !level || !sentences || !Array.isArray(sentences)) {
      return res.status(400).json({ error: 'title, level, and sentences array are required' });
    }
    const newArticle = await db.createArticle({ title, level, sentences, source });
    res.json(newArticle);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/articles/generate', async (req, res) => {
  try {
    await db.connect();
    const { topic, level, useSavedVocab = true, model } = req.body || {};
    if (!topic || !level) {
      return res.status(400).json({ error: 'topic and level are required' });
    }

    let targetVocabWords = [];
    if (useSavedVocab) {
      try {
        const vocab = await db.getVocabulary();
        const plainVocab = JSON.parse(JSON.stringify(vocab || []));
        targetVocabWords = plainVocab
          .sort((a, b) => new Date(b.dateLearned || 0).getTime() - new Date(a.dateLearned || 0).getTime())
          .slice(0, 10)
          .map((v) => v.word)
          .filter(Boolean);
      } catch (e) {
        console.warn('Could not load saved vocabulary for article generation:', e.message);
      }
    }

    let generatedData = null;
    let engine = null;
    let usedModel = null;

    // 1. Prefer Local Ollama LLM first
    const ollamaResult = await generateGradedArticleWithOllama({
      topic,
      level,
      vocabWords: targetVocabWords,
      model
    });

    if (ollamaResult) {
      generatedData = ollamaResult.data;
      engine = 'ollama';
      usedModel = ollamaResult.model;
    }

    // 2. Fallback to Gemini API only if Ollama is unavailable AND GEMINI_API_KEY is configured
    if (!generatedData && process.env.GEMINI_API_KEY) {
      const geminiModel = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const vocabClause = targetVocabWords.length > 0
        ? `Naturally include several of these learner vocabulary words if they fit: ${targetVocabWords.join(', ')}.`
        : '';

      const prompt = `Write a short story or reading passage in Vietnamese on the topic "${topic}" tailored for a ${level} level language learner.
For ${level} level:
- Beginner: Use extremely simple grammar, basic vocabulary, short sentences.
- Intermediate: Use compound sentences, common expressions, standard difficulty.
- Advanced: Use rich vocabulary, formal tones, complex clauses, authentic news or literary style.
${vocabClause}

You must output a JSON object with this exact structure:
{
  "title": "A fitting title in Vietnamese (with English in parentheses)",
  "sentences": [
    { "text": "Vietnamese sentence", "translation": "English translation" }
  ],
  "vocab": [
    { "word": "vietnamese word or phrase", "definition": "English definition", "pronunciation": "Approximate pronunciation guide for English speakers" }
  ]
}
Ensure the "sentences" array contains between 4 and 8 sentences. The "vocab" array should contain 4 to 8 key vocabulary items from the passage.`;

      const response = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' }
        }),
        signal: AbortSignal.timeout(45000)
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        console.warn('Gemini API call failed:', response.status, errorText);
        throw new Error(`Gemini API returned HTTP ${response.status}`);
      }

      const resJson = await response.json();
      const responseText = resJson.candidates?.[0]?.content?.parts?.[0]?.text || '';
      generatedData = extractJsonObject(responseText);
      if (generatedData) {
        engine = 'gemini';
        usedModel = geminiModel;
      }
    }

    if (!generatedData || !Array.isArray(generatedData.sentences) || generatedData.sentences.length === 0) {
      return res.status(503).json({
        error:
          'No AI engine available. Start Ollama locally ("ollama serve" and "ollama pull qwen3:8b") or set GEMINI_API_KEY in .env.local.'
      });
    }

    const savedArticle = await db.createArticle({
      title: generatedData.title || topic,
      level,
      sentences: generatedData.sentences,
      source: engine === 'ollama' ? `Local AI (${usedModel})` : `AI Generated (${usedModel})`
    });

    const plainArticle = JSON.parse(JSON.stringify(savedArticle));
    const canonicalId = plainArticle.id || plainArticle._id;

    const createdVocab = [];
    if (Array.isArray(generatedData.vocab)) {
      for (const item of generatedData.vocab) {
        if (!item?.word || !item?.definition) continue;
        try {
          const matchedSentence = generatedData.sentences.find((s) =>
            (s.text || '').toLowerCase().includes(item.word.toLowerCase())
          );
          const cleanPronunciation =
            item.pronunciation && !String(item.pronunciation).toLowerCase().includes('unavailable')
              ? ` (${item.pronunciation})`
              : '';

          await db.createFlashcard({
            word: String(item.word).trim(),
            definition: `${String(item.definition).trim()}${cleanPronunciation}`,
            category: 'Context',
            example: matchedSentence ? matchedSentence.text : '',
            translation: matchedSentence ? matchedSentence.translation : ''
          });
          createdVocab.push(item.word);
        } catch {
          // Ignore duplicate flashcards
        }
      }
    }

    res.json({
      ...plainArticle,
      id: canonicalId,
      engine,
      model: usedModel,
      vocabAdded: createdVocab,
      targetVocabUsed: targetVocabWords
    });
  } catch (err) {
    console.error('Error generating article:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/articles/scrape', async (req, res) => {
  try {
    await db.connect();
    const { url, simplify = false, targetLevel = 'Intermediate', model } = req.body || {};
    if (!url) {
      return res.status(400).json({ error: 'URL is required' });
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(url);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Only http/https URLs are supported');
      }
    } catch {
      return res.status(400).json({ error: 'Please provide a valid http/https URL' });
    }

    const fetchHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    };

    const response = await fetch(parsedUrl.toString(), {
      headers: fetchHeaders,
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      return res.status(502).json({ error: `Failed to fetch URL: status ${response.status}` });
    }

    const htmlOrXml = await response.text();
    let title = '';
    let bodyText = '';
    let sourceUrl = parsedUrl.toString();
    const isRss =
      url.includes('/rss/') ||
      url.endsWith('.rss') ||
      htmlOrXml.includes('<rss') ||
      htmlOrXml.includes('<feed');

    if (isRss) {
      const itemMatch = htmlOrXml.match(/<item>([\s\S]*?)<\/item>/i);
      if (!itemMatch) {
        return res.status(400).json({ error: 'Could not find any items in the RSS feed' });
      }

      const itemContent = itemMatch[1];
      const titleMatch = itemContent.match(/<title>([\s\S]*?)<\/title>/i);
      const descMatch = itemContent.match(/<description>([\s\S]*?)<\/description>/i);
      const linkMatch = itemContent.match(/<link>([\s\S]*?)<\/link>/i);

      title = titleMatch ? cleanText(titleMatch[1]) : 'Vietnamese News Article';
      bodyText = descMatch ? cleanText(descMatch[1]) : '';

      const articleLink = linkMatch ? cleanText(linkMatch[1]) : '';
      if (articleLink && (articleLink.startsWith('http://') || articleLink.startsWith('https://'))) {
        try {
          const artRes = await fetch(articleLink, {
            headers: fetchHeaders,
            signal: AbortSignal.timeout(10000)
          });
          if (artRes.ok) {
            const artHtml = await artRes.text();
            const fullBody = extractParagraphsFromHtml(artHtml);
            if (fullBody && fullBody.length > bodyText.length) {
              bodyText = fullBody;
              sourceUrl = articleLink;
            }
          }
        } catch (err) {
          console.warn('Could not follow RSS article link, using RSS summary:', err.message);
        }
      }
    } else {
      const titleMatch =
        htmlOrXml.match(/<title>([\s\S]*?)<\/title>/i) ||
        htmlOrXml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      title = titleMatch ? cleanText(titleMatch[1]) : 'Scraped Web Article';
      title = title.split(' - ')[0].split(' | ')[0];
      bodyText = extractParagraphsFromHtml(htmlOrXml);
    }

    if (!bodyText) {
      return res.status(400).json({ error: 'Failed to extract text content from the page' });
    }

    const sourceName = extractSourceName(sourceUrl);
    let finalTitle = `${title} (News)`;
    let finalLevel = 'Advanced';
    let sentences = [];
    let engine = 'google';

    if (simplify) {
      const simplified = await simplifyNewsWithOllama({
        title,
        bodyText: bodyText.slice(0, 2200),
        targetLevel,
        model
      });
      if (simplified) {
        finalTitle = simplified.data.title || `${title} (${targetLevel})`;
        finalLevel = targetLevel;
        sentences = simplified.data.sentences;
        engine = 'ollama';

        if (Array.isArray(simplified.data.vocab)) {
          for (const item of simplified.data.vocab) {
            if (!item?.word || !item?.definition) continue;
            try {
              const matched = sentences.find((s) =>
                (s.text || '').toLowerCase().includes(item.word.toLowerCase())
              );
              await db.createFlashcard({
                word: String(item.word).trim(),
                definition: item.pronunciation
                  ? `${item.definition} (${item.pronunciation})`
                  : item.definition,
                category: 'Context',
                example: matched ? matched.text : '',
                translation: matched ? matched.translation : ''
              });
            } catch {
              // Ignore duplicate cards
            }
          }
        }
      }
    }

    if (sentences.length === 0) {
      const rawSentences = splitSentences(bodyText).slice(0, 6);
      if (rawSentences.length === 0) {
        return res.status(400).json({ error: 'No readable sentences found in the content' });
      }
      for (const textItem of rawSentences) {
        const translation = await googleTranslateFetch(textItem, 'vi', 'en', 'Translation unavailable');
        sentences.push({ text: textItem, translation });
      }
    }

    const savedArticle = await db.createArticle({
      title: finalTitle,
      level: finalLevel,
      sentences,
      source: engine === 'ollama' ? `${sourceName} (Simplified)` : sourceName
    });

    const plainArticle = JSON.parse(JSON.stringify(savedArticle));
    res.json({
      ...plainArticle,
      id: plainArticle.id || plainArticle._id,
      engine
    });
  } catch (err) {
    console.error('Error scraping news:', err);
    res.status(500).json({ error: err.message });
  }
});

// --- CATEGORIES ---

app.get('/api/categories', async (_req, res) => {
  await db.connect();
  try {
    const categories = await db.getCategories();
    res.json(categories);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/categories', async (req, res) => {
  await db.connect();
  try {
    const { name } = req.body || {};
    if (!name) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const category = await db.createCategory(name);
    res.json(category);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/categories/:name', async (req, res) => {
  await db.connect();
  try {
    const name = decodeURIComponent(req.params.name);
    const result = await db.deleteCategory(name);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- FLASHCARDS ---

app.get('/api/flashcards', async (_req, res) => {
  await db.connect();
  try {
    const flashcards = await db.getFlashcards();
    res.json(flashcards);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/flashcards', async (req, res) => {
  await db.connect();
  try {
    const cardData = req.body || {};
    if (!cardData.word || !cardData.definition || !cardData.category) {
      return res.status(400).json({ error: 'Word, definition, and category are required' });
    }
    const card = await db.createFlashcard(cardData);
    res.json(card);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/flashcards/import', async (req, res) => {
  await db.connect();
  try {
    const { category, listText } = req.body || {};
    if (!category || !listText) {
      return res.status(400).json({ error: 'category and listText are required' });
    }

    let rawEntries = [];
    if (listText.includes('\n')) {
      rawEntries = listText.split('\n');
    } else if (listText.includes(';')) {
      rawEntries = listText.split(';');
    } else {
      rawEntries = listText.split(',');
    }

    const importedCards = [];

    try {
      const existingCats = await db.getCategories();
      const plainCats = JSON.parse(JSON.stringify(existingCats));
      const hasCat = plainCats.some((c) => c.name.toLowerCase() === category.trim().toLowerCase());
      if (!hasCat) {
        await db.createCategory(category.trim());
      }
    } catch (e) {
      console.warn('Could not verify/create category, proceeding:', e.message);
    }

    for (let entry of rawEntries) {
      entry = entry.trim();
      if (!entry) continue;

      let word = entry;
      let definition = '';
      let example = '';
      let translation = '';

      let separator = null;
      if (entry.includes(':')) {
        separator = ':';
      } else if (entry.includes(' - ')) {
        separator = ' - ';
      } else if (entry.includes('-')) {
        separator = '-';
      }

      if (separator) {
        const parts = entry.split(separator);
        word = parts[0].trim();

        const rightSide = parts.slice(1).join(separator).trim();
        if (rightSide.includes('|')) {
          const detailParts = rightSide.split('|');
          definition = detailParts[0].trim();
          example = detailParts[1] ? detailParts[1].trim() : '';
          translation = detailParts[2] ? detailParts[2].trim() : '';
        } else {
          definition = rightSide;
        }
      }

      if (!definition) {
        definition = await googleTranslateFetch(word, 'vi', 'en', '');
      }
      if (!word || !definition) continue;

      if (!example) {
        const cleanWord = word.replace(/[.,!?;:"'()]/g, '').trim();
        const tatoebaResult = await getTatoebaSentence(cleanWord);

        if (tatoebaResult) {
          example = tatoebaResult.sentence;
          translation = tatoebaResult.translation;
        } else {
          const englishSentence = `I want to learn the word ${definition.toLowerCase() || 'this'}.`;
          example = await googleTranslateFetch(englishSentence, 'en', 'vi', '');
          translation = englishSentence;
        }
      }

      try {
        const newCard = await db.createFlashcard({
          word,
          definition,
          category: category.trim(),
          example,
          translation
        });
        importedCards.push(newCard);
      } catch {
        console.warn(`Word "${word}" already exists in category "${category}" or failed to save.`);
      }
    }

    res.json({
      success: true,
      count: importedCards.length,
      cards: importedCards
    });
  } catch (err) {
    console.error('Error importing flashcards:', err);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/flashcards/:id', async (req, res) => {
  await db.connect();
  try {
    const id = req.params.id;
    const cardData = req.body || {};
    if (!cardData.word || !cardData.definition || !cardData.category) {
      return res.status(400).json({ error: 'Word, definition, and category are required' });
    }
    const updatedCard = await db.updateFlashcard(id, cardData);
    res.json(updatedCard);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/flashcards/:id', async (req, res) => {
  await db.connect();
  try {
    const result = await db.deleteFlashcard(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- PROGRESS ---

app.get('/api/progress', async (_req, res) => {
  await db.connect();
  try {
    const progress = await db.getProgress();
    res.json(progress);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/progress/active', async (_req, res) => {
  await db.connect();
  try {
    const progress = await db.getProgress();
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    let updatedStreak = progress.streak || 0;

    if (progress.lastActive) {
      const lastActiveDate = new Date(progress.lastActive);
      const lastActiveDay = new Date(
        lastActiveDate.getFullYear(),
        lastActiveDate.getMonth(),
        lastActiveDate.getDate()
      );

      const diffTime = today - lastActiveDay;
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays === 1) {
        updatedStreak += 1;
      } else if (diffDays > 1) {
        updatedStreak = 1;
      }
    } else {
      updatedStreak = 1;
    }

    const updated = await db.saveProgress({
      streak: updatedStreak,
      lastActive: now.toISOString()
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/progress/listen', async (req, res) => {
  await db.connect();
  try {
    let seconds = 0;
    const body = req.body;
    if (typeof body?.seconds === 'number' && Number.isFinite(body.seconds) && body.seconds > 0) {
      seconds = Math.min(Math.round(body.seconds), 3600);
    }

    const progress = await db.getProgress();
    if (seconds > 0) {
      const updated = await db.saveProgress({
        listeningSeconds: (progress.listeningSeconds || 0) + seconds,
        lastActive: new Date().toISOString()
      });
      return res.json(updated);
    }
    res.json(progress);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/progress/read', async (req, res) => {
  await db.connect();
  try {
    const { articleId } = req.body || {};
    if (!articleId) {
      return res.status(400).json({ error: 'articleId is required' });
    }

    const progress = await db.getProgress();
    const articlesRead = progress.articlesRead || [];

    if (!articlesRead.includes(articleId)) {
      articlesRead.push(articleId);
    }

    const updated = await db.saveProgress({
      articlesRead,
      lastActive: new Date().toISOString()
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- TRANSLATE & TTS ---

app.post('/api/translate', async (req, res) => {
  try {
    const { text, source, target, contextSentence, useLlm = true, model } = req.body || {};
    if (!text) {
      return res.status(400).json({ error: 'Text parameter is required' });
    }

    const fromLang = source || 'vi';
    const toLang = target || 'en';
    const staticDialectMatch = findDialectDifference(text);

    if (useLlm) {
      const llmAnalysis = await analyzePhraseWithOllama({
        text,
        source: fromLang,
        target: toLang,
        contextSentence: contextSentence || '',
        model
      });

      if (llmAnalysis) {
        let dialectDiff = null;
        if (staticDialectMatch) {
          dialectDiff = {
            hasDiff: true,
            northern: staticDialectMatch.northern,
            southern: staticDialectMatch.southern,
            category: staticDialectMatch.category,
            notes: llmAnalysis.dialectNote || staticDialectMatch.notes,
            contextSentence: staticDialectMatch.contextSentence,
            contextTranslation: staticDialectMatch.contextTranslation
          };
        } else if (
          llmAnalysis.northVariant &&
          llmAnalysis.southVariant &&
          llmAnalysis.northVariant.toLowerCase() !== llmAnalysis.southVariant.toLowerCase()
        ) {
          dialectDiff = {
            hasDiff: true,
            northern: llmAnalysis.northVariant,
            southern: llmAnalysis.southVariant,
            category: 'Common Words',
            notes: llmAnalysis.dialectNote || `Northern uses "${llmAnalysis.northVariant}", Southern uses "${llmAnalysis.southVariant}".`,
            contextSentence: llmAnalysis.exampleSentence || '',
            contextTranslation: llmAnalysis.exampleTranslation || ''
          };
        }

        return res.json({
          translation: llmAnalysis.translation,
          compoundWord: llmAnalysis.compoundWord || text,
          pronunciation: llmAnalysis.pronunciation || '',
          literalMeaning: llmAnalysis.literalMeaning || '',
          pronounNote: llmAnalysis.pronounNote || '',
          dialectNote: llmAnalysis.dialectNote || '',
          sinoVietNote: llmAnalysis.sinoVietNote || '',
          dialectDiff,
          exampleSentence: llmAnalysis.exampleSentence || null,
          exampleTranslation: llmAnalysis.exampleTranslation || null,
          engine: 'ollama',
          model: llmAnalysis.model
        });
      }
    }

    const localMatch = lookupLocalGlossary(text, fromLang, toLang);
    let translatedText = '';
    let translationEngine = 'google';

    try {
      const translated = await translateText(text, fromLang, toLang);
      translatedText = translated.text;
      translationEngine = translated.engine;
    } catch (externalErr) {
      if (localMatch) {
        const dialectMatch = localMatch.dialectMatch || staticDialectMatch;
        return res.json({
          translation: localMatch.translation,
          compoundWord: text,
          pronunciation: localMatch.pronunciation || '',
          dialectDiff: dialectMatch
            ? {
                hasDiff: true,
                northern: dialectMatch.northern,
                southern: dialectMatch.southern,
                category: dialectMatch.category,
                notes: dialectMatch.notes,
                contextSentence: dialectMatch.contextSentence,
                contextTranslation: dialectMatch.contextTranslation
              }
            : null,
          exampleSentence: dialectMatch?.contextSentence || null,
          exampleTranslation: dialectMatch?.contextTranslation || null,
          engine: 'dictionary'
        });
      }
      throw externalErr;
    }

    const dialectMatch = staticDialectMatch || (fromLang === 'vi' ? findDialectDifference(translatedText) : null);

    let dialectDiff = null;
    if (dialectMatch) {
      dialectDiff = {
        hasDiff: true,
        northern: dialectMatch.northern,
        southern: dialectMatch.southern,
        category: dialectMatch.category,
        notes: dialectMatch.notes,
        contextSentence: dialectMatch.contextSentence,
        contextTranslation: dialectMatch.contextTranslation
      };
    }

    let exampleSentence = null;
    let exampleTranslation = null;

    if (text.trim().split(/\s+/).length <= 5) {
      const cleanWord = (toLang === 'vi' ? translatedText : text)
        .replace(/^(cái|con|quả|trái|chiếc|đôi|bộ)\s+/i, '')
        .replace(/[.,!?;:"'()]/g, '')
        .trim();

      const tatoebaResult = await getTatoebaSentence(cleanWord);
      if (tatoebaResult) {
        exampleSentence = tatoebaResult.sentence;
        exampleTranslation = tatoebaResult.translation;
      } else {
        const englishWord = toLang === 'en' ? translatedText : text;
        const vietnameseWord = toLang === 'vi' ? translatedText : text;

        const templates = [
          'I want to learn more about [word].',
          'Can you show me the [word]?',
          'This [word] is very interesting.',
          'I use this [word] every day.'
        ];
        const templateIndex = Math.abs(englishWord.length) % templates.length;
        const englishSentence = templates[templateIndex].replace('[word]', englishWord.toLowerCase());

        try {
          const exRes = await translateText(englishSentence, 'en', 'vi');
          exampleSentence = exRes.text;
          exampleTranslation = englishSentence;
        } catch {
          exampleSentence = `Tôi muốn học từ "${vietnameseWord}" ngày hôm nay.`;
          exampleTranslation = `I want to learn the word "${englishWord}" today.`;
        }
      }
    }

    res.json({
      translation: translatedText,
      compoundWord: text,
      dialectDiff,
      exampleSentence,
      exampleTranslation,
      engine: translationEngine
    });
  } catch (err) {
    console.error('Translation error:', err.message);
    const status = err.code === 'TRANSLATE_UNAVAILABLE' ? 502 : 500;
    res.status(status).json({ error: err.message || 'Translation failed.' });
  }
});

app.get('/api/translate/tts', async (req, res) => {
  const q = req.query.q;
  if (!q) {
    return res.status(400).json({ error: 'Query parameter "q" is required' });
  }

  const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=vi&client=tw-ob&q=${encodeURIComponent(q)}`;

  try {
    const ttsRes = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });

    if (!ttsRes.ok) {
      throw new Error(`Google TTS returned status ${ttsRes.status}`);
    }

    const buffer = Buffer.from(await ttsRes.arrayBuffer());
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'public, max-age=31536000');
    res.status(200).send(buffer);
  } catch (err) {
    console.error('TTS proxy error:', err);
    res.status(500).json({ error: 'TTS request failed: ' + err.message });
  }
});

// --- VOCABULARY ---

app.get('/api/vocabulary', async (_req, res) => {
  await db.connect();
  try {
    const vocabulary = await db.getVocabulary();
    res.json(vocabulary);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/vocabulary', async (req, res) => {
  await db.connect();
  try {
    const vocabData = req.body || {};
    if (
      !vocabData.word ||
      !vocabData.definition ||
      !vocabData.contextSentence ||
      !vocabData.contextTranslation ||
      !vocabData.source
    ) {
      return res.status(400).json({
        error: 'All fields (word, definition, contextSentence, contextTranslation, source) are required'
      });
    }
    const result = await db.createVocabulary(vocabData);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/vocabulary/:id', async (req, res) => {
  await db.connect();
  try {
    const vocabData = req.body || {};
    if (
      !vocabData.word ||
      !vocabData.definition ||
      !vocabData.contextSentence ||
      !vocabData.contextTranslation ||
      !vocabData.source
    ) {
      return res.status(400).json({
        error: 'All fields (word, definition, contextSentence, contextTranslation, source) are required'
      });
    }
    const updatedVocab = await db.updateVocabulary(req.params.id, vocabData);
    res.json(updatedVocab);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/vocabulary/:id', async (req, res) => {
  await db.connect();
  try {
    const result = await db.deleteVocabulary(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Global JSON error handler so unexpected errors return JSON instead of resetting sockets
app.use((err, _req, res, _next) => {
  console.error('Unhandled API error:', err);
  if (res.headersSent) return;
  res.status(500).json({ error: err?.message || 'Internal server error' });
});

export default app;
