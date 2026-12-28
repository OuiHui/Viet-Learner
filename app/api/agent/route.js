import { NextResponse } from 'next/server';
import { getOllamaStatus, runLocalAgent } from '../../../lib/localAgent';

const SYSTEM_PROMPT = `You are a friendly, native Vietnamese language tutor and autonomous agent integrated into the Viet Learner app.
Rules:
1. Preserve Vietnamese diacritics (tone marks) accurately in every Vietnamese word or sentence.
2. Explain compound words (từ ghép), Sino-Vietnamese roots (từ Hán Việt) when helpful, and exact pronoun/register usage (anh, em, mình, tớ, bạn, chú, bác, ạ).
3. Highlight Northern (Hà Nội) vs. Southern (Sài Gòn) dialect differences when relevant; you can call 'lookup_dialect' to check the app's dialect notes.
4. When the user wants to practice, quiz, or review words, call 'get_user_vocabulary' or 'get_flashcards' first so exercises use words they are actively learning.
5. When the user asks to save a word/phrase or struggles with a useful expression, call 'save_flashcard' or 'save_vocabulary' directly and confirm what you saved.
6. Keep explanations clear, concise, and practical for English-speaking learners.`;

export async function GET() {
  const status = await getOllamaStatus(1500);
  return NextResponse.json(status);
}

export async function POST(req) {
  try {
    const { messages, contextArticle, model } = await req.json();
    if (!Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json({ error: 'messages array is required' }, { status: 400 });
    }

    const systemContext = contextArticle
      ? `${SYSTEM_PROMPT}\n\nThe user is currently reading this article in the Reading Lounge:\n${contextArticle}`
      : SYSTEM_PROMPT;

    const fullMessages = [
      { role: 'system', content: systemContext },
      ...messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    ];

    const result = await runLocalAgent(fullMessages, { model, useTools: true });
    return NextResponse.json(result);
  } catch (err) {
    const status = err.code === 'OLLAMA_OFFLINE' || err.code === 'OLLAMA_NO_MODELS' ? 503 : 500;
    return NextResponse.json(
      { error: err.message || 'Failed to connect to local LLM', code: err.code || 'AGENT_ERROR' },
      { status }
    );
  }
}
