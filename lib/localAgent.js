import db from './db.js';
import { dialectDatabase } from './dialectDatabase.js';

export function getOllamaBaseUrl() {
  const configured = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
  return configured.replace(/\/api\/(chat|generate|tags)\/?$/i, '').replace(/\/+$/, '');
}

export function getDefaultOllamaModel() {
  return process.env.OLLAMA_MODEL || 'qwen3:8b';
}

export function getOllamaHeaders(extra = {}) {
  const headers = { ...extra };
  if (process.env.OLLAMA_API_KEY) {
    headers.Authorization = `Bearer ${process.env.OLLAMA_API_KEY}`;
  }
  return headers;
}

export function getOllamaStatusTimeoutMs(fallback = 4000) {
  const configured = Number(process.env.OLLAMA_TIMEOUT_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : fallback;
}

export function stripThinkingTags(text) {
  if (!text || typeof text !== 'string') return '';
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export function extractJsonObject(text) {
  const cleaned = stripThinkingTags(text)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

export async function getOllamaStatus(timeoutMs = getOllamaStatusTimeoutMs()) {
  const baseUrl = getOllamaBaseUrl();
  const defaultModel = getDefaultOllamaModel();
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      headers: getOllamaHeaders(),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store'
    });
    if (!res.ok) {
      return {
        online: false,
        url: baseUrl,
        defaultModel,
        activeModel: defaultModel,
        models: [],
        error: `Ollama responded with HTTP ${res.status}`
      };
    }
    const data = await res.json();
    const models = Array.isArray(data?.models)
      ? data.models.map((m) => m.name).filter(Boolean)
      : [];

    const activeModel = selectPreferredModel(models, defaultModel);

    return {
      online: true,
      url: baseUrl,
      defaultModel,
      activeModel,
      models
    };
  } catch (err) {
    return {
      online: false,
      url: baseUrl,
      defaultModel,
      activeModel: defaultModel,
      models: [],
      error: err?.message || 'Unable to reach Ollama'
    };
  }
}

function selectPreferredModel(availableModels, requestedModel) {
  if (!availableModels || availableModels.length === 0) return requestedModel;
  if (requestedModel) {
    const exact = availableModels.find((m) => m === requestedModel);
    if (exact) return exact;
    const prefix = availableModels.find((m) => m.startsWith(`${requestedModel}:`));
    if (prefix) return prefix;
  }
  const priorities = ['qwen3', 'qwen2.5', 'qwen', 'llama3.1', 'llama3', 'gemma3', 'mistral'];
  for (const p of priorities) {
    const match = availableModels.find((m) => m.toLowerCase().includes(p));
    if (match) return match;
  }
  return availableModels[0];
}

export async function resolveOllamaModel(requestedModel) {
  const status = await getOllamaStatus(getOllamaStatusTimeoutMs());
  if (!status.online) {
    return { online: false, status, model: requestedModel || getDefaultOllamaModel() };
  }
  if (status.models.length === 0) {
    return { online: true, status, model: requestedModel || getDefaultOllamaModel(), noModels: true };
  }
  const chosen = selectPreferredModel(status.models, requestedModel || status.defaultModel);
  return { online: true, status, model: chosen };
}

export async function callOllamaChat({
  messages,
  model,
  tools,
  format,
  temperature = 0.3,
  timeoutMs = 60000,
  disableThinking = false
}) {
  const baseUrl = getOllamaBaseUrl();
  const chosenModel = model || getDefaultOllamaModel();
  const payload = {
    model: chosenModel,
    messages,
    stream: false,
    options: { temperature }
  };
  if (tools && tools.length > 0) {
    payload.tools = tools;
  }
  if (format) {
    payload.format = format;
  }

  const shouldDisableThinking =
    disableThinking && /qwen3|deepseek-r1|qwq/i.test(chosenModel);
  if (shouldDisableThinking) {
    payload.think = false;
  }

  let res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: getOllamaHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs)
  });

  // Fallback for older Ollama versions that reject the "think" field
  if (!res.ok && shouldDisableThinking && res.status === 400) {
    const errText = await res.text().catch(() => '');
    if (/think/i.test(errText)) {
      delete payload.think;
      res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: getOllamaHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } else {
      throw new Error(`Ollama error (${res.status}): ${errText || res.statusText}`);
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Ollama error (${res.status}): ${errText || res.statusText}`);
  }

  return res.json();
}

export function searchDialectDatabase(query) {
  if (!query || !query.trim()) return [];
  const norm = query
    .toLowerCase()
    .trim()
    .replace(/^(a|an|the|cái|con|quả|trái|chiếc|đôi|bộ)\s+/i, '');

  return dialectDatabase.filter((entry) => {
    const matchKey = entry.keys.some((k) => {
      const nk = k.toLowerCase().trim();
      return nk === norm || nk === query.toLowerCase().trim();
    });
    const north = entry.northern.toLowerCase();
    const south = entry.southern.toLowerCase();
    const northBare = north.replace(/^(cái|con|quả|trái|chiếc|đôi|bộ)\s+/i, '');
    const southBare = south.replace(/^(cái|con|quả|trái|chiếc|đôi|bộ)\s+/i, '');
    return (
      matchKey ||
      north === query.toLowerCase().trim() ||
      south === query.toLowerCase().trim() ||
      northBare === norm ||
      southBare === norm
    );
  });
}

// Tools wired directly to lib/db.js (works in both MongoDB and local db.json mode)
export const agentTools = [
  {
    type: 'function',
    function: {
      name: 'get_user_vocabulary',
      description: 'Fetch the user\'s saved Vietnamese vocabulary words learned in context so you can quiz or tailor examples.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Maximum number of words to return (default 20)' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_flashcards',
      description: 'Fetch the user\'s flashcards, optionally filtered by category deck.',
      parameters: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'Optional deck category name (e.g., Food, Family, Context)' },
          limit: { type: 'number', description: 'Maximum number of cards to return (default 20)' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'lookup_dialect',
      description: 'Look up Northern vs. Southern Vietnamese dialect differences from the app\'s dialect database.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'English or Vietnamese word to check' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'save_flashcard',
      description: 'Create a new flashcard in the user\'s Viet Learner database when they learn or want to save a word/phrase.',
      parameters: {
        type: 'object',
        properties: {
          word: { type: 'string', description: 'Vietnamese word or compound phrase with accurate tone marks' },
          definition: { type: 'string', description: 'English meaning (can include dialect/pronoun note)' },
          category: { type: 'string', description: 'Deck name such as Common Words, Food, Family, Travel, Hobbies, General, or Context' },
          example: { type: 'string', description: 'Natural Vietnamese example sentence using the word' },
          translation: { type: 'string', description: 'English translation of the example sentence' }
        },
        required: ['word', 'definition']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'save_vocabulary',
      description: 'Save a Vietnamese word or compound phrase with its context sentence into the user\'s Context Dictionary (and auto-sync to the Context flashcard deck).',
      parameters: {
        type: 'object',
        properties: {
          word: { type: 'string', description: 'Vietnamese word or compound phrase with tone marks' },
          definition: { type: 'string', description: 'English definition in context' },
          contextSentence: { type: 'string', description: 'Full Vietnamese sentence where the word appears' },
          contextTranslation: { type: 'string', description: 'English translation of the context sentence' },
          category: { type: 'string', description: 'Optional category (default Context)' }
        },
        required: ['word', 'definition', 'contextSentence', 'contextTranslation']
      }
    }
  }
];

export async function executeAgentTool(toolCall) {
  await db.connect();
  const fn = toolCall?.function || {};
  const name = fn.name;
  let args = {};
  if (typeof fn.arguments === 'string') {
    try {
      args = JSON.parse(fn.arguments);
    } catch {
      args = {};
    }
  } else if (fn.arguments && typeof fn.arguments === 'object') {
    args = fn.arguments;
  }

  try {
    if (name === 'get_user_vocabulary') {
      const vocab = await db.getVocabulary();
      const plain = JSON.parse(JSON.stringify(vocab || []));
      const sorted = plain.sort(
        (a, b) => new Date(b.dateLearned || 0).getTime() - new Date(a.dateLearned || 0).getTime()
      );
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
      return JSON.stringify(
        sorted.slice(0, limit).map((v) => ({
          word: v.word,
          definition: v.definition,
          category: v.category,
          contextSentence: v.contextSentence,
          contextTranslation: v.contextTranslation
        }))
      );
    }

    if (name === 'get_flashcards') {
      const cards = await db.getFlashcards();
      let plain = JSON.parse(JSON.stringify(cards || []));
      if (args.category) {
        const cat = String(args.category).toLowerCase();
        plain = plain.filter((c) => (c.category || '').toLowerCase() === cat);
      }
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
      return JSON.stringify(
        plain.slice(0, limit).map((c) => ({
          word: c.word,
          definition: c.definition,
          category: c.category,
          example: c.example,
          translation: c.translation,
          starred: !!c.starred
        }))
      );
    }

    if (name === 'lookup_dialect') {
      const matches = searchDialectDatabase(args.query || '');
      return JSON.stringify(
        matches.length > 0
          ? matches
          : { message: `No hardcoded dialect entry found for "${args.query || ''}". Use your own native Vietnamese knowledge.` }
      );
    }

    if (name === 'save_flashcard') {
      if (!args.word || !args.definition) {
        return JSON.stringify({ error: 'Both word and definition are required.' });
      }
      const card = await db.createFlashcard({
        word: String(args.word).trim(),
        definition: String(args.definition).trim(),
        category: String(args.category || 'Common Words').trim(),
        example: String(args.example || '').trim(),
        translation: String(args.translation || '').trim()
      });
      return JSON.stringify({ status: 'saved', id: card._id, word: card.word, category: card.category });
    }

    if (name === 'save_vocabulary') {
      if (!args.word || !args.definition || !args.contextSentence || !args.contextTranslation) {
        return JSON.stringify({ error: 'word, definition, contextSentence, and contextTranslation are required.' });
      }
      const saved = await db.createVocabulary({
        word: String(args.word).trim(),
        definition: String(args.definition).trim(),
        category: String(args.category || 'Context').trim(),
        contextSentence: String(args.contextSentence).trim(),
        contextTranslation: String(args.contextTranslation).trim(),
        source: 'AI Tutor (Local LLM)'
      });
      return JSON.stringify({ status: 'saved', word: saved.vocabItem?.word || args.word });
    }

    return JSON.stringify({ error: `Unknown tool: ${name}` });
  } catch (err) {
    return JSON.stringify({ error: err.message });
  }
}

export async function runLocalAgent(messages, { model, useTools = true, maxSteps = 3 } = {}) {
  const resolved = await resolveOllamaModel(model);
  if (!resolved.online) {
    const err = new Error(`Ollama is not reachable at ${resolved.status.url}. Start Ollama with "ollama serve" and pull a model (e.g. "ollama pull qwen3:8b").`);
    err.code = 'OLLAMA_OFFLINE';
    throw err;
  }
  if (resolved.noModels) {
    const err = new Error('Ollama is running, but no models are installed yet. Run "ollama pull qwen3:8b" in your terminal.');
    err.code = 'OLLAMA_NO_MODELS';
    throw err;
  }

  const chosenModel = resolved.model;
  const conversation = [...messages];
  const toolsUsed = [];
  let dataChanged = false;
  let lastContent = '';

  for (let step = 0; step < maxSteps; step++) {
    const data = await callOllamaChat({
      model: chosenModel,
      messages: conversation,
      tools: useTools ? agentTools : undefined,
      temperature: 0.4,
      timeoutMs: 90000
    });

    const message = data?.message || {};
    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];

    if (toolCalls.length === 0) {
      lastContent = stripThinkingTags(message.content || '');
      break;
    }

    conversation.push(message);

    for (const tc of toolCalls) {
      const toolName = tc?.function?.name || 'unknown';
      const resultStr = await executeAgentTool(tc);
      toolsUsed.push({
        name: toolName,
        result: (() => {
          try {
            return JSON.parse(resultStr);
          } catch {
            return resultStr;
          }
        })()
      });
      if (toolName === 'save_flashcard' || toolName === 'save_vocabulary') {
        dataChanged = true;
      }
      conversation.push({
        role: 'tool',
        content: resultStr
      });
    }
  }

  if (!lastContent) {
    const finalData = await callOllamaChat({
      model: chosenModel,
      messages: conversation,
      temperature: 0.4,
      timeoutMs: 60000
    });
    lastContent = stripThinkingTags(finalData?.message?.content || '');
  }

  return {
    reply: lastContent,
    toolsUsed,
    dataChanged,
    model: chosenModel
  };
}

export async function analyzePhraseWithOllama({ text, source = 'vi', target = 'en', contextSentence = '', model }) {
  const resolved = await resolveOllamaModel(model);
  if (!resolved.online || resolved.noModels) return null;

  const isViToEn = source === 'vi' && target === 'en';
  const prompt = isViToEn
    ? `You are a native Vietnamese linguist and tutor.
Analyze the clicked Vietnamese word/phrase in context.
Clicked word/phrase: "${text}"
Full sentence: "${contextSentence || text}"

Tasks:
1. If the clicked syllable is part of a multi-syllable compound word (từ ghép) or fixed phrase in the sentence (for example clicking "máy" in "máy bay"), set "compoundWord" to that FULL compound word with exact Vietnamese tone marks. Otherwise keep it as the clicked word.
2. Give the accurate English meaning in THIS sentence's context (not just a broken syllable gloss).
3. Include pronunciation guide (simple English-friendly syllable guide).
4. Explain literal meaning if it's a compound word or idiom.
5. Explain pronouns/register (anh/em/mình/tớ/bác/chú/ạ) if present.
6. Highlight Northern (Hà Nội) vs. Southern (Sài Gòn) dialect equivalents if a real difference exists.
7. Mention Sino-Vietnamese (từ Hán Việt) root briefly if helpful.

Return ONLY valid JSON with these exact keys:
{
  "compoundWord": "string",
  "translation": "string",
  "pronunciation": "string",
  "literalMeaning": "string or empty",
  "pronounNote": "string or empty",
  "dialectNote": "string or empty",
  "northVariant": "string or empty",
  "southVariant": "string or empty",
  "sinoVietNote": "string or empty",
  "exampleSentence": "natural Vietnamese example sentence",
  "exampleTranslation": "English translation"
}`
    : `You are a native Vietnamese linguist and tutor.
Translate the English word/phrase into natural Vietnamese: "${text}"
${contextSentence ? `Context sentence: "${contextSentence}"` : ''}

Return ONLY valid JSON with these exact keys:
{
  "compoundWord": "primary natural Vietnamese translation",
  "translation": "primary natural Vietnamese translation",
  "pronunciation": "simple English-friendly pronunciation guide",
  "literalMeaning": "literal breakdown if useful, else empty",
  "pronounNote": "pronoun or politeness/register nuance if relevant, else empty",
  "dialectNote": "Northern vs Southern phrasing difference if relevant, else empty",
  "northVariant": "Northern Vietnamese equivalent if distinct, else empty",
  "southVariant": "Southern Vietnamese equivalent if distinct, else empty",
  "sinoVietNote": "Sino-Vietnamese root note if helpful, else empty",
  "exampleSentence": "natural Vietnamese example sentence using the translated phrase",
  "exampleTranslation": "English translation of the example sentence"
}`;

  try {
    const data = await callOllamaChat({
      model: resolved.model,
      messages: [
        { role: 'system', content: 'Respond with a single valid JSON object only. Preserve Vietnamese diacritics accurately.' },
        { role: 'user', content: prompt }
      ],
      format: 'json',
      temperature: 0.2,
      timeoutMs: 25000,
      disableThinking: true
    });
    const parsed = extractJsonObject(data?.message?.content || '');
    if (!parsed || !parsed.translation) return null;
    return { ...parsed, model: resolved.model };
  } catch (err) {
    console.warn('Ollama contextual translation failed, falling back:', err.message);
    return null;
  }
}

export async function generateGradedArticleWithOllama({ topic, level, vocabWords = [], model }) {
  const resolved = await resolveOllamaModel(model);
  if (!resolved.online || resolved.noModels) return null;

  const vocabClause = vocabWords.length > 0
    ? `Try to naturally weave in several of these saved learner vocabulary words where appropriate: ${vocabWords.join(', ')}.`
    : '';

  const prompt = `Write a natural short reading passage in Vietnamese on the topic "${topic}" tailored for a ${level} level learner.
Level guidelines:
- Beginner (A1/A2): Very simple grammar, short clear sentences, everyday vocabulary.
- Intermediate (B1): Natural compound sentences, common expressions, realistic dialogue or narration.
- Advanced (B2/C1): Rich vocabulary, authentic journalistic or literary style, nuanced phrasing.
${vocabClause}

Return ONLY a valid JSON object matching this exact structure:
{
  "title": "Fitting title in Vietnamese (English title in parentheses)",
  "sentences": [
    { "text": "Vietnamese sentence with proper tone marks", "translation": "Natural English translation" }
  ],
  "vocab": [
    { "word": "key compound word or phrase", "definition": "English meaning", "pronunciation": "simple English-friendly guide" }
  ]
}
Include 4 to 7 sentences in "sentences" and 4 to 8 compound words/phrases in "vocab". Do not include markdown outside JSON.`;

  try {
    const data = await callOllamaChat({
      model: resolved.model,
      messages: [
        { role: 'system', content: 'You are an expert Vietnamese language teacher. Output only valid JSON with accurate Vietnamese tone marks.' },
        { role: 'user', content: prompt }
      ],
      format: 'json',
      temperature: 0.5,
      timeoutMs: 90000,
      disableThinking: true
    });
    const parsed = extractJsonObject(data?.message?.content || '');
    if (!parsed || !parsed.title || !Array.isArray(parsed.sentences) || parsed.sentences.length === 0) {
      return null;
    }
    return { data: parsed, model: resolved.model };
  } catch (err) {
    console.warn('Ollama article generation failed:', err.message);
    return null;
  }
}

export async function simplifyNewsWithOllama({ title, bodyText, targetLevel = 'Intermediate', model }) {
  const resolved = await resolveOllamaModel(model);
  if (!resolved.online || resolved.noModels) return null;

  const prompt = `Rewrite and adapt the following Vietnamese news excerpt into ${targetLevel}-level comprehensible Vietnamese while keeping the core facts accurate.
Title: ${title}
Source text:
${bodyText}

Return ONLY a valid JSON object:
{
  "title": "Title in Vietnamese (English title in parentheses)",
  "sentences": [
    { "text": "Adapted Vietnamese sentence", "translation": "Natural English translation" }
  ],
  "vocab": [
    { "word": "key word or compound phrase", "definition": "English definition", "pronunciation": "approximate pronunciation" }
  ]
}
Include 4 to 6 sentences and 4 to 6 key vocabulary items.`;

  try {
    const data = await callOllamaChat({
      model: resolved.model,
      messages: [
        { role: 'system', content: 'You are a Vietnamese reading tutor. Output only valid JSON with exact Vietnamese diacritics.' },
        { role: 'user', content: prompt }
      ],
      format: 'json',
      temperature: 0.3,
      timeoutMs: 90000,
      disableThinking: true
    });
    const parsed = extractJsonObject(data?.message?.content || '');
    if (!parsed || !Array.isArray(parsed.sentences) || parsed.sentences.length === 0) {
      return null;
    }
    return { data: parsed, model: resolved.model };
  } catch (err) {
    console.warn('Ollama news simplification failed:', err.message);
    return null;
  }
}
