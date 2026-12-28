import { NextResponse } from 'next/server';
import db from '../../../../lib/db';
import { extractJsonObject, generateGradedArticleWithOllama } from '../../../../lib/localAgent';

export async function POST(req) {
  await db.connect();
  try {
    const { topic, level, useSavedVocab = true, model } = await req.json();
    if (!topic || !level) {
      return NextResponse.json({ error: 'topic and level are required' }, { status: 400 });
    }

    // Pull recent learner vocabulary for comprehensible input (i+1)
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
      return NextResponse.json(
        {
          error:
            'No AI engine available. Start Ollama locally ("ollama serve" and "ollama pull qwen3:8b") or set GEMINI_API_KEY in .env.local.'
        },
        { status: 503 }
      );
    }

    const savedArticle = await db.createArticle({
      title: generatedData.title || topic,
      level,
      sentences: generatedData.sentences,
      source: engine === 'ollama' ? `Local AI (${usedModel})` : `AI Generated (${usedModel})`
    });

    const plainArticle = JSON.parse(JSON.stringify(savedArticle));
    const canonicalId = plainArticle.id || plainArticle._id;

    // Auto-create flashcards for key vocabulary words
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

    return NextResponse.json({
      ...plainArticle,
      id: canonicalId,
      engine,
      model: usedModel,
      vocabAdded: createdVocab,
      targetVocabUsed: targetVocabWords
    });
  } catch (err) {
    console.error('Error generating article:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
