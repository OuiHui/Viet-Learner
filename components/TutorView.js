'use client';

import React, { useState, useEffect, useRef } from 'react';

const STARTER_PROMPTS = [
  'Practice my saved vocabulary words in a short dialogue',
  'Explain the difference between anh, em, mình, and bạn',
  'Compare Northern vs. Southern words for everyday food items',
  'Break down the compound word "máy bay" and Sino-Vietnamese roots',
];

export default function TutorView({ articleContext, onClearArticleContext, onDataChanged }) {
  const [status, setStatus] = useState({ loading: true, online: false, models: [], activeModel: 'qwen3:8b', url: 'http://127.0.0.1:11434' });
  const [selectedModel, setSelectedModel] = useState('');
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        'Xin chào! I am your local Vietnamese Tutor powered by Ollama. Ask me about compound words (từ ghép), pronoun/register choices (anh/em/mình/bác), Northern vs. Southern dialects, or ask me to quiz you using your saved vocabulary and save new flashcards directly into your decks!',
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
    <div className="page-section" style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '960px', margin: '0 auto' }}>
      {/* Status & Model Bar */}
      <div className="card-glass" style={{ padding: '18px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span
            style={{
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              backgroundColor: status.loading ? 'var(--color-accent)' : status.online ? 'var(--color-primary)' : 'var(--color-danger)',
              boxShadow: status.online ? '0 0 10px var(--color-primary)' : 'none',
              display: 'inline-block',
            }}
          />
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>
              {status.loading
                ? 'Checking local Ollama engine...'
                : status.online
                  ? `Ollama Connected (${status.url})`
                  : `Ollama Offline (${status.url})`}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {status.online
                ? status.models?.length > 0
                  ? `${status.models.length} local model${status.models.length === 1 ? '' : 's'} ready · DB tools enabled`
                  : 'Running, but no models pulled yet. Run: ollama pull qwen3:8b'
                : 'Start Ollama locally with "ollama serve" and pull "qwen3:8b"'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {status.online && status.models?.length > 0 && (
            <select
              className="form-select"
              style={{ width: 'auto', padding: '8px 12px', fontSize: '0.85rem' }}
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
            >
              {status.models.map((m) => (
                <option key={m} value={m} style={{ background: '#0e1626' }}>
                  {m}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="btn btn-secondary" style={{ padding: '8px 14px', fontSize: '0.85rem' }} onClick={checkStatus}>
            ↻ Refresh
          </button>
        </div>
      </div>

      {/* Offline quick setup notice */}
      {!status.loading && (!status.online || status.models?.length === 0) && (
        <div className="card-glass" style={{ padding: '18px 24px', borderColor: 'rgba(251, 191, 36, 0.3)', background: 'rgba(251, 191, 36, 0.05)' }}>
          <div style={{ fontWeight: 600, marginBottom: '6px', color: 'var(--color-accent)' }}>
            Quick Local LLM Setup
          </div>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '10px' }}>
            Run these commands in PowerShell or Terminal to activate the local Vietnamese tutor, contextual compound-word analysis, and graded article generation:
          </p>
          <pre style={{ background: 'rgba(0,0,0,0.4)', padding: '12px', borderRadius: '8px', fontSize: '0.82rem', overflowX: 'auto', color: '#e2e8f0' }}>
{`ollama pull qwen3:8b
ollama serve`}
          </pre>
        </div>
      )}

      {/* Optional attached article context */}
      {articleContext && (
        <div className="card-glass" style={{ padding: '14px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderColor: 'rgba(6, 182, 212, 0.3)', background: 'rgba(6, 182, 212, 0.06)' }}>
          <div style={{ fontSize: '0.88rem' }}>
            <strong style={{ color: 'var(--color-secondary)' }}>Reading Context Attached:</strong> {articleContext.title}
          </div>
          <button type="button" className="btn btn-ghost" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={onClearArticleContext}>
            ✕ Remove
          </button>
        </div>
      )}

      {/* Chat Thread */}
      <div className="card-glass" style={{ padding: '20px', minHeight: '360px', maxHeight: '52vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {messages.map((msg, idx) => (
          <div
            key={idx}
            style={{
              alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '85%',
              background:
                msg.role === 'user'
                  ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.25), rgba(6, 182, 212, 0.2))'
                  : 'rgba(255, 255, 255, 0.04)',
              border: `1px solid ${msg.role === 'user' ? 'rgba(16, 185, 129, 0.35)' : 'var(--border-glass)'}`,
              borderRadius: '14px',
              padding: '12px 16px',
            }}
          >
            <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '4px' }}>
              {msg.role === 'user' ? 'You' : `Tutor${msg.model ? ` · ${msg.model}` : ''}`}
            </div>
            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, fontSize: '0.95rem' }}>{msg.content}</div>
            {Array.isArray(msg.toolsUsed) && msg.toolsUsed.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
                {msg.toolsUsed.map((tool, tIdx) => (
                  <span
                    key={tIdx}
                    style={{
                      fontSize: '0.72rem',
                      padding: '3px 8px',
                      borderRadius: '999px',
                      background: 'rgba(6, 182, 212, 0.12)',
                      border: '1px solid rgba(6, 182, 212, 0.25)',
                      color: 'var(--color-secondary-hover)',
                    }}
                  >
                    🔧 {tool.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}

        {sending && (
          <div style={{ alignSelf: 'flex-start', fontSize: '0.88rem', color: 'var(--text-secondary)', fontStyle: 'italic', padding: '8px 12px' }}>
            Thinking locally with Ollama...
          </div>
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div className="card-glass" style={{ padding: '14px 18px', borderColor: 'rgba(248, 113, 113, 0.4)', color: 'var(--color-danger)', fontSize: '0.9rem' }}>
          ⚠️ {error}
        </div>
      )}

      {/* Starter prompts */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        {STARTER_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="btn btn-secondary"
            style={{ padding: '6px 12px', fontSize: '0.8rem', borderRadius: '999px' }}
            onClick={() => sendMessage(prompt)}
            disabled={sending}
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form onSubmit={handleSubmit} style={{ display: 'flex', gap: '12px' }}>
        <input
          type="text"
          className="form-input"
          placeholder="Ask about a Vietnamese phrase, pronoun, dialect, or say 'Quiz me on my saved words'..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
        />
        <button type="submit" className="btn btn-primary" disabled={sending || !input.trim()} style={{ whiteSpace: 'nowrap' }}>
          {sending ? 'Sending...' : 'Send'}
        </button>
      </form>
    </div>
  );
}
