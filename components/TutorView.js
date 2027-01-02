'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  IconRefresh,
  IconClose,
  IconSend,
  IconAlert,
  IconFileText,
} from './Icons';

const STARTER_PROMPTS = [
  'Practice my saved vocabulary in a short dialogue',
  'Difference between anh, em, mình, and bạn',
  'Northern vs. Southern words for everyday food',
  'Break down "máy bay" and its roots',
];

export default function TutorView({ articleContext, onClearArticleContext, onDataChanged }) {
  const [status, setStatus] = useState({
    loading: true,
    online: false,
    models: [],
    activeModel: 'qwen3:8b',
    url: 'http://127.0.0.1:11434',
  });
  const [selectedModel, setSelectedModel] = useState('');
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        'Xin chào. Ask about compound words (từ ghép), pronoun choices (anh/em/mình/bác), or Northern vs. Southern usage. I can also read your saved vocabulary, run quick quizzes, and save new flashcards to your decks.',
      toolsUsed: [],
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const endRef = useRef(null);

  const checkStatus = async () => {
    setStatus((prev) => ({ ...prev, loading: true }));
    try {
      const res = await fetch('/api/agent', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setStatus({ loading: false, ...data });
        if (!selectedModel && data.activeModel) {
          setSelectedModel(data.activeModel);
        }
      } else {
        setStatus((prev) => ({ ...prev, loading: false, online: false }));
      }
    } catch {
      setStatus((prev) => ({ ...prev, loading: false, online: false }));
    }
  };

  useEffect(() => {
    checkStatus();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const sendMessage = async (textOverride) => {
    const content = (textOverride ?? input).trim();
    if (!content || sending) return;

    const nextMessages = [...messages, { role: 'user', content }];
    setMessages(nextMessages);
    setInput('');
    setError(null);
    setSending(true);

    const formattedArticle = articleContext
      ? `Title: ${articleContext.title}\n${(articleContext.sentences || [])
          .map((s) => `- ${s.text} (${s.translation})`)
          .join('\n')}`
      : undefined;

    try {
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
          contextArticle: formattedArticle,
          model: selectedModel || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to get response from local LLM.');
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: data.reply || '(Empty response)',
            toolsUsed: data.toolsUsed || [],
            model: data.model,
          },
        ]);
        if (data.dataChanged && onDataChanged) {
          onDataChanged();
        }
      }
    } catch (err) {
      setError(err.message || 'Network error calling local agent.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage();
  };

  return (
    <div className="page-section tutor-shell">
      {/* Status bar */}
      <div className="card tutor-status-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            className={`status-dot ${
              status.loading ? 'checking' : status.online ? 'online' : 'offline'
            }`}
          />
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.89rem', color: 'var(--text-primary)' }}>
              {status.loading
                ? 'Checking Ollama…'
                : status.online
                  ? `Connected to ${status.url}`
                  : `Ollama offline (${status.url})`}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {status.online
                ? status.models?.length > 0
                  ? `${status.models.length} local ${
                      status.models.length === 1 ? 'model' : 'models'
                    } available`
                  : 'Server is running, no models pulled yet.'
                : 'Start Ollama locally to chat and analyze sentences in context.'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {status.online && status.models?.length > 0 && (
            <select
              className="form-select"
              style={{ width: 'auto', padding: '6px 10px', fontSize: '0.82rem' }}
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
            >
              {status.models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={checkStatus}>
            <IconRefresh size={13} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Offline setup instructions */}
      {!status.loading && (!status.online || status.models?.length === 0) && (
        <div className="notice-banner warning" style={{ flexDirection: 'column', gap: '4px' }}>
          <div style={{ fontWeight: 600 }}>Local setup</div>
          <p style={{ fontSize: '0.83rem' }}>
            Run these commands in your terminal to enable the local tutor and contextual lookups:
          </p>
          <pre className="code-block" style={{ width: '100%' }}>
{`ollama pull qwen3:8b
ollama serve`}
          </pre>
        </div>
      )}

      {/* Optional attached article context */}
      {articleContext && (
        <div className="notice-banner info" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem' }}>
            <IconFileText size={15} />
            <span>
              <strong>Attached passage:</strong> {articleContext.title}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ color: 'var(--color-indigo)' }}
            onClick={onClearArticleContext}
          >
            <IconClose size={13} />
            <span>Remove</span>
          </button>
        </div>
      )}

      {/* Chat thread */}
      <div className="tutor-thread">
        {messages.map((msg, idx) => (
          <div key={idx} className={`chat-msg ${msg.role}`}>
            <span className="chat-msg-meta">
              {msg.role === 'user' ? 'You' : `Tutor${msg.model ? ` · ${msg.model}` : ''}`}
            </span>
            <div className="chat-bubble">{msg.content}</div>
            {Array.isArray(msg.toolsUsed) && msg.toolsUsed.length > 0 && (
              <div className="tool-tag-row">
                {msg.toolsUsed.map((tool, tIdx) => (
                  <span key={tIdx} className="tool-tag">
                    {tool.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}

        {sending && (
          <div className="chat-msg assistant">
            <span className="chat-msg-meta">Tutor</span>
            <div className="chat-bubble" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)' }}>
              <span className="spinner" />
              <span>Thinking…</span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div className="notice-banner error">
          <IconAlert size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{error}</span>
        </div>
      )}

      {/* Starter prompts */}
      <div className="starter-prompt-list">
        {STARTER_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="starter-chip"
            onClick={() => sendMessage(prompt)}
            disabled={sending}
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} className="tutor-composer">
        <input
          type="text"
          className="form-input"
          placeholder="Ask about a phrase, dialect, pronoun, or ask to be quizzed…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
        />
        <button type="submit" className="btn btn-primary" disabled={sending || !input.trim()}>
          <IconSend size={14} />
          <span>{sending ? 'Sending…' : 'Send'}</span>
        </button>
      </form>
    </div>
  );
}
