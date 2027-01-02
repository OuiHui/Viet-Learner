'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  IconVolume,
  IconCheck,
  IconAlert,
  IconInfo,
  IconPlus,
} from './Icons';

export default function TranslatorView({ savedWords, categories = [], onVocabSaved }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [localSavedStates, setLocalSavedStates] = useState({});
  const [savingStates, setSavingStates] = useState({});
  const [wordConfig, setWordConfig] = useState({});

  const audioRef = useRef(null);

  useEffect(() => {
    if (result) {
      const states = {};
      if (result.dialectDiff && result.dialectDiff.hasDiff) {
        states[result.dialectDiff.northern.toLowerCase()] = savedWords.includes(
          result.dialectDiff.northern.toLowerCase()
        );
        states[result.dialectDiff.southern.toLowerCase()] = savedWords.includes(
          result.dialectDiff.southern.toLowerCase()
        );
      } else {
        states[result.translation.toLowerCase()] = savedWords.includes(
          result.translation.toLowerCase()
        );
      }
      setLocalSavedStates(states);
    }
  }, [result, savedWords]);

  const speakText = (text) => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audioUrl = `/api/translate/tts?q=${encodeURIComponent(text)}`;
    const audio = new Audio(audioUrl);
    audioRef.current = audio;
    audio.play().catch((err) => {
      console.warn('Google TTS failed, falling back to Web Speech synthesis:', err);
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'vi-VN';
        const voices = window.speechSynthesis.getVoices();
        const viVoice = voices.find((v) => v.lang.startsWith('vi'));
        if (viVoice) {
          utterance.voice = viVoice;
        }
        window.speechSynthesis.speak(utterance);
      }
    });
  };

  const handleTranslate = async (e) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: searchQuery, source: 'en', target: 'vi' }),
      });

      if (res.ok) {
        const data = await res.json();
        setResult(data);
      } else {
        const err = await res.json();
        setError(err.error || 'Translation failed.');
      }
    } catch (err) {
      setError('An error occurred during translation: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const saveWord = async (
    word,
    defaultDefinition,
    contextSentence,
    contextTranslation,
    isNorth,
    config
  ) => {
    const wordKey = word.toLowerCase();
    if (localSavedStates[wordKey]) return;

    setSavingStates((prev) => ({ ...prev, [wordKey]: true }));

    const suffix = result?.dialectDiff?.hasDiff ? (isNorth ? ' (North)' : ' (South)') : '';
    const formattedDefinition = `${defaultDefinition}${suffix}`;

    try {
      const promises = [];

      if (config.saveToVocab) {
        promises.push(
          fetch('/api/vocabulary', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              word: wordKey,
              definition: formattedDefinition,
              contextSentence,
              contextTranslation,
              source: 'English Translator',
              category: config.category,
            }),
          })
        );
      }

      const shouldCreateSeparateCard =
        config.saveToFlashcard && !(config.saveToVocab && config.category === 'Context');

      if (shouldCreateSeparateCard) {
        promises.push(
          fetch('/api/flashcards', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              word: wordKey,
              definition: formattedDefinition,
              category: config.category,
              example: contextSentence,
              translation: contextTranslation,
            }),
          })
        );
      }

      const responses = await Promise.all(promises);
      const allOk = responses.every((r) => r.ok);

      if (allOk) {
        setLocalSavedStates((prev) => ({ ...prev, [wordKey]: true }));
        if (onVocabSaved) {
          onVocabSaved();
        }
      } else {
        const failedResponse = responses.find((r) => !r.ok);
        const err = await failedResponse.json();
        alert('Could not save card: ' + (err.error || 'Server error'));
      }
    } catch (err) {
      alert('Failed to save card: ' + err.message);
    } finally {
      setSavingStates((prev) => ({ ...prev, [wordKey]: false }));
    }
  };

  const generateFallbackSentence = (viWord, enWord) => {
    const wordClean = viWord.replace(/[.,!?;:"'()]/g, '').trim();
    return {
      sentence: `Tôi muốn học từ "${wordClean}" ngày hôm nay.`,
      translation: `I want to learn the word "${enWord}" today.`,
    };
  };

  const renderSaveConfig = (word, isNorth, defaultCat) => {
    const wordKey = word.toLowerCase();
    const isSaved = localSavedStates[wordKey];
    const isSaving = savingStates[wordKey];

    const config = wordConfig[wordKey] || {
      saveToVocab: true,
      saveToFlashcard: true,
      category: categories.includes(defaultCat)
        ? defaultCat
        : categories[0] || 'Common Words',
    };

    const updateConfig = (field, value) => {
      setWordConfig((prev) => ({
        ...prev,
        [wordKey]: {
          ...(prev[wordKey] || config),
          [field]: value,
        },
      }));
    };

    if (isSaved) {
      return (
        <div className="save-status-success">
          <IconCheck size={14} />
          <span>Saved</span>
        </div>
      );
    }

    return (
      <div className="save-config-panel">
        <div className="save-config-row">
          <label className="save-checkbox-label">
            <input
              type="checkbox"
              checked={config.saveToVocab}
              onChange={(e) => updateConfig('saveToVocab', e.target.checked)}
            />
            <span>Dictionary</span>
          </label>
          <label className="save-checkbox-label">
            <input
              type="checkbox"
              checked={config.saveToFlashcard}
              onChange={(e) => updateConfig('saveToFlashcard', e.target.checked)}
            />
            <span>Flashcard</span>
          </label>
        </div>

        <div className="save-config-row select-row">
          <span className="select-label">Deck</span>
          <select
            className="form-select select-deck"
            value={config.category}
            onChange={(e) => updateConfig('category', e.target.value)}
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-sm"
          style={{ width: '100%' }}
          onClick={() =>
            saveWord(
              word,
              searchQuery.trim(),
              result?.dialectDiff?.contextSentence ||
                result?.exampleSentence ||
                generateFallbackSentence(word, searchQuery).sentence,
              result?.dialectDiff?.contextTranslation ||
                result?.exampleTranslation ||
                generateFallbackSentence(word, searchQuery).translation,
              isNorth,
              config
            )
          }
          disabled={isSaving || (!config.saveToVocab && !config.saveToFlashcard)}
        >
          <IconPlus size={14} />
          <span>{isSaving ? 'Saving…' : 'Save word'}</span>
        </button>
      </div>
    );
  };

  return (
    <div className="page-section translator-shell">
      <div className="card translator-search-card">
        <form onSubmit={handleTranslate} className="translator-form">
          <input
            type="text"
            className="form-input"
            style={{ fontSize: '1rem' }}
            placeholder="Type an English word or short phrase (e.g. bowl, corn, pineapple)…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            disabled={loading}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || !searchQuery.trim()}
          >
            {loading ? 'Translating…' : 'Translate'}
          </button>
        </form>
      </div>

      {loading && (
        <div className="card" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px', padding: '48px', color: 'var(--text-muted)' }}>
          <span className="spinner" />
          <span>Looking up dialects and context…</span>
        </div>
      )}

      {error && (
        <div className="notice-banner error">
          <IconAlert size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div>
          {result.dialectDiff && result.dialectDiff.hasDiff ? (
            <div className="card translator-result-card">
              <div className="dialect-badge-header">
                <span className="dialect-kind-label">Regional variation</span>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {result.engine === 'ollama'
                    ? `Local Ollama · ${result.model}`
                    : 'Dictionary match'}{' '}
                  · Suggested deck: <strong style={{ color: 'var(--text-primary)' }}>{result.dialectDiff.category}</strong>
                </span>
              </div>

              <div className="dialect-grid">
                <div className="dialect-card north">
                  <div className="dialect-card-header">
                    <span className="dialect-tag north">North · Miền Bắc</span>
                    <button
                      type="button"
                      className="btn-audio"
                      aria-label={`Pronounce ${result.dialectDiff.northern}`}
                      onClick={() => speakText(result.dialectDiff.northern)}
                    >
                      <IconVolume size={15} />
                    </button>
                  </div>
                  <h2 className="dialect-word north">{result.dialectDiff.northern}</h2>
                  {renderSaveConfig(result.dialectDiff.northern, true, result.dialectDiff.category)}
                </div>

                <div className="dialect-card south">
                  <div className="dialect-card-header">
                    <span className="dialect-tag south">South · Miền Nam</span>
                    <button
                      type="button"
                      className="btn-audio"
                      aria-label={`Pronounce ${result.dialectDiff.southern}`}
                      onClick={() => speakText(result.dialectDiff.southern)}
                    >
                      <IconVolume size={15} />
                    </button>
                  </div>
                  <h2 className="dialect-word south">{result.dialectDiff.southern}</h2>
                  {renderSaveConfig(result.dialectDiff.southern, false, result.dialectDiff.category)}
                </div>
              </div>

              <div className="dialect-sentence-box">
                <h4>Example sentence</h4>
                <p className="sentence-text">“{result.dialectDiff.contextSentence}”</p>
                <p className="sentence-translation">{result.dialectDiff.contextTranslation}</p>
              </div>

              <div className="dialect-notes-box">
                <IconInfo size={16} style={{ flexShrink: 0, marginTop: '3px', color: 'var(--color-primary)' }} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <p>{result.dialectDiff.notes}</p>
                  {result.pronounNote && (
                    <p>
                      <strong>Pronoun / register:</strong> {result.pronounNote}
                    </p>
                  )}
                  {result.sinoVietNote && (
                    <p>
                      <strong>Sino-Vietnamese:</strong> {result.sinoVietNote}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="card translator-result-card" style={{ maxWidth: '580px' }}>
              <div className="dialect-badge-header">
                <span className="dialect-kind-label standard">Standard</span>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {result.engine === 'ollama' ? `Local Ollama · ${result.model}` : 'Google Translate'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '6px' }}>
                <h2 className="standard-word">{result.translation}</h2>
                <button
                  type="button"
                  className="btn-audio btn-audio-lg"
                  aria-label={`Pronounce ${result.translation}`}
                  onClick={() => speakText(result.translation)}
                >
                  <IconVolume size={17} />
                </button>
              </div>

              {result.pronunciation && (
                <p className="trans-pronunciation" style={{ marginBottom: '12px' }}>
                  /{result.pronunciation}/
                </p>
              )}

              {(result.literalMeaning ||
                result.pronounNote ||
                result.dialectNote ||
                result.sinoVietNote) && (
                <div className="dialect-notes-box">
                  <IconInfo size={16} style={{ flexShrink: 0, marginTop: '3px', color: 'var(--color-primary)' }} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    {result.literalMeaning && (
                      <p>
                        <strong>Literal:</strong> {result.literalMeaning}
                      </p>
                    )}
                    {result.pronounNote && (
                      <p>
                        <strong>Pronoun / register:</strong> {result.pronounNote}
                      </p>
                    )}
                    {result.dialectNote && (
                      <p>
                        <strong>Dialect:</strong> {result.dialectNote}
                      </p>
                    )}
                    {result.sinoVietNote && (
                      <p>
                        <strong>Sino-Vietnamese:</strong> {result.sinoVietNote}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {(() => {
                const sentence =
                  result?.exampleSentence ||
                  generateFallbackSentence(result.translation, searchQuery).sentence;
                const translation =
                  result?.exampleTranslation ||
                  generateFallbackSentence(result.translation, searchQuery).translation;
                return (
                  <>
                    <div className="dialect-sentence-box" style={{ marginBottom: '18px' }}>
                      <h4>Example sentence</h4>
                      <p className="sentence-text">“{sentence}”</p>
                      <p className="sentence-translation">{translation}</p>
                    </div>
                    <div style={{ maxWidth: '300px' }}>
                      {renderSaveConfig(result.translation, false, 'Common Words')}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
