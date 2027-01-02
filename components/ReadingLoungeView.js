'use client';

import React, { useState, useEffect, useRef } from 'react';
import { DICTIONARY } from '../lib/articlesData';
import {
  IconPlus,
  IconClose,
  IconBookOpen,
  IconArrowLeft,
  IconMessageCircle,
  IconVolume,
  IconCheck,
  IconAlert,
} from './Icons';

export default function ReadingLoungeView({ savedWords, onVocabSaved, onMarkAsRead, onAskTutor }) {
  const [activeLevel, setActiveLevel] = useState('Beginner');
  const [selectedArticle, setSelectedArticle] = useState(null);
  const [highlightedWord, setHighlightedWord] = useState(null);
  const [translatorState, setTranslatorState] = useState({
    isOpen: false,
    word: '',
    definition: '',
    pronunciation: '',
    literalMeaning: '',
    pronounNote: '',
    dialectNote: '',
    sinoVietNote: '',
    dialectDiff: null,
    engine: '',
    model: '',
    contextSentence: '',
    contextTranslation: '',
  });
  const [isTranslating, setIsTranslating] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const viewerContentRef = useRef(null);
  const audioRef = useRef(null);

  const [articles, setArticles] = useState([]);
  const [loadingArticles, setLoadingArticles] = useState(true);

  const [showImporter, setShowImporter] = useState(false);
  const [importTab, setImportTab] = useState('ai');
  const [aiTopic, setAiTopic] = useState('');
  const [aiLevel, setAiLevel] = useState('Beginner');
  const [newsFeed, setNewsFeed] = useState('https://vnexpress.net/rss/du-lich.rss');
  const [customNewsUrl, setCustomNewsUrl] = useState('');
  const [simplifyNews, setSimplifyNews] = useState(false);
  const [newsTargetLevel, setNewsTargetLevel] = useState('Intermediate');
  const [isImporting, setIsImporting] = useState(false);
  const [importMessage, setImportMessage] = useState({ type: '', text: '' });

  const fetchArticles = async () => {
    setLoadingArticles(true);
    try {
      const res = await fetch('/api/articles');
      if (res.ok) {
        const data = await res.json();
        setArticles(data);
      } else {
        console.error('Failed to fetch articles');
      }
    } catch (err) {
      console.error('Error fetching articles:', err);
    } finally {
      setLoadingArticles(false);
    }
  };

  useEffect(() => {
    fetchArticles();
  }, []);

  useEffect(() => {
    if (selectedArticle) {
      onMarkAsRead(selectedArticle.id);
    }
  }, [selectedArticle, onMarkAsRead]);

  useEffect(() => {
    if (translatorState.word) {
      setIsSaved(savedWords.includes(translatorState.word.toLowerCase()));
    }
  }, [translatorState.word, savedWords]);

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

  const handleSelection = () => {
    const selection = window.getSelection();
    const text = selection.toString().trim();
    if (
      text &&
      text.length > 1 &&
      selection.anchorNode &&
      viewerContentRef.current?.contains(selection.anchorNode)
    ) {
      let sentence = text;
      let parent = selection.anchorNode.parentElement;
      while (parent && parent !== viewerContentRef.current) {
        if (parent.tagName === 'P') {
          sentence = parent.textContent;
          break;
        }
        parent = parent.parentElement;
      }
      translatePhrase(text, sentence);
    }
  };

  const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const containsWordBoundary = (haystack, needle) => {
    if (!haystack || !needle) return false;
    const regex = new RegExp(`(?<![\\p{L}\\p{M}])${escapeRegex(needle)}(?![\\p{L}\\p{M}])`, 'iu');
    return regex.test(haystack);
  };

  const alignWordInContext = (word, sentenceText) => {
    const lowerWord = word.toLowerCase().trim();
    if (!lowerWord) return '';
    const phrases = Object.keys(DICTIONARY)
      .filter((k) => k.length > lowerWord.length && containsWordBoundary(k, lowerWord))
      .sort((a, b) => b.length - a.length);
    for (const phrase of phrases) {
      if (containsWordBoundary(sentenceText, phrase)) {
        return phrase;
      }
    }
    return lowerWord;
  };

  const translatePhrase = async (phrase, sentenceText) => {
    const cleanPhrase = phrase.replace(/[.,!?;:"'()]/g, '').toLowerCase().trim();
    if (!cleanPhrase) return;
    await translateWord(cleanPhrase, sentenceText);
  };

  const translateWord = async (word, sentenceText, knownTranslation = '') => {
    const contextWord = alignWordInContext(word, sentenceText);
    setHighlightedWord(contextWord);

    let sentenceTranslation = knownTranslation;
    if (!sentenceTranslation && selectedArticle) {
      const sentenceObj = selectedArticle.sentences.find(
        (s) =>
          s.text.toLowerCase().includes(sentenceText.toLowerCase()) ||
          sentenceText.toLowerCase().includes(s.text.toLowerCase())
      );
      if (sentenceObj) {
        sentenceTranslation = sentenceObj.translation;
      }
    }

    const dictEntry = DICTIONARY[contextWord.toLowerCase()];

    setTranslatorState({
      isOpen: true,
      word: contextWord,
      definition: dictEntry ? dictEntry.definition : 'Looking up in context…',
      pronunciation: dictEntry?.pronunciation || '',
      literalMeaning: '',
      pronounNote: '',
      dialectNote: '',
      sinoVietNote: '',
      dialectDiff: null,
      engine: dictEntry ? 'dictionary' : '',
      model: '',
      contextSentence: sentenceText,
      contextTranslation: sentenceTranslation || 'Sentence context translation',
    });

    setIsTranslating(true);
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: word.toLowerCase(),
          source: 'vi',
          target: 'en',
          contextSentence: sentenceText,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const detectedWord = (data.compoundWord || contextWord).toLowerCase().trim();
        const useDetected = detectedWord && data.engine === 'ollama' ? detectedWord : contextWord;
        setHighlightedWord(useDetected);
        setTranslatorState({
          isOpen: true,
          word: useDetected,
          definition:
            data.engine === 'ollama'
              ? data.translation
              : dictEntry?.definition || data.translation || 'Unknown word',
          pronunciation: data.pronunciation || dictEntry?.pronunciation || '',
          literalMeaning: data.literalMeaning || '',
          pronounNote: data.pronounNote || '',
          dialectNote: data.dialectNote || '',
          sinoVietNote: data.sinoVietNote || '',
          dialectDiff: data.dialectDiff || null,
          engine: data.engine || 'google',
          model: data.model || '',
          contextSentence: sentenceText,
          contextTranslation:
            sentenceTranslation || data.exampleTranslation || 'Sentence context translation',
        });
        setIsTranslating(false);
        return;
      }
    } catch (err) {
      console.error('Translation error:', err);
    }
    setIsTranslating(false);

    if (!dictEntry) {
      setTranslatorState((prev) => ({
        ...prev,
        definition: 'Unknown word',
        engine: 'error',
      }));
    }
  };

  const saveToVocabulary = async () => {
    if (isSaved || !translatorState.word) return;
    try {
      const res = await fetch('/api/vocabulary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: translatorState.word.toLowerCase(),
          definition: translatorState.definition,
          contextSentence: translatorState.contextSentence,
          contextTranslation: translatorState.contextTranslation,
          source: `Reading: ${selectedArticle ? selectedArticle.title : 'Graded Article'}`,
          category: 'Context',
        }),
      });

      if (res.ok) {
        setIsSaved(true);
        if (onVocabSaved) {
          onVocabSaved();
        }
      } else {
        const err = await res.json();
        alert('Could not save word: ' + (err.error || 'Server error'));
      }
    } catch (err) {
      alert('Failed to save word: ' + err.message);
    }
  };

  const tokenizeSentence = (sentenceText) => {
    const phrases = Object.keys(DICTIONARY).sort((a, b) => b.length - a.length);
    const segments = [];
    let index = 0;
    const regexBoundary = /[^\p{L}\p{M}]/u;

    while (index < sentenceText.length) {
      let matched = false;

      for (const phrase of phrases) {
        const len = phrase.length;
        if (index + len <= sentenceText.length) {
          const sub = sentenceText.substring(index, index + len).toLowerCase();
          if (sub === phrase) {
            const prevChar = index > 0 ? sentenceText[index - 1] : ' ';
            const nextChar = index + len < sentenceText.length ? sentenceText[index + len] : ' ';

            if (regexBoundary.test(prevChar) && regexBoundary.test(nextChar)) {
              segments.push({
                text: sentenceText.substring(index, index + len),
                phraseKey: phrase,
              });
              index += len;
              matched = true;
              break;
            }
          }
        }
      }

      if (!matched) {
        let wordEnd = index;
        const regexAlpha = /[\p{L}\p{M}]/u;
        const isAlpha = regexAlpha.test(sentenceText[index]);

        if (isAlpha) {
          while (wordEnd < sentenceText.length && regexAlpha.test(sentenceText[wordEnd])) {
            wordEnd++;
          }
        } else {
          wordEnd++;
        }
        segments.push({
          text: sentenceText.substring(index, wordEnd),
          phraseKey: null,
        });
        index = wordEnd;
      }
    }

    return segments;
  };

  const renderSentenceText = (sentence) => {
    const segments = tokenizeSentence(sentence.text);
    const regexWord = /[\p{L}\p{M}]/u;

    return segments.map((segment, idx) => {
      const isWord = regexWord.test(segment.text);
      if (isWord) {
        const cleanWord = segment.text.replace(/[.,!?;:"'\-()]/g, '').toLowerCase().trim();
        const saved = savedWords.includes(cleanWord);
        const highlighted =
          !!highlightedWord &&
          (highlightedWord === cleanWord ||
            (highlightedWord.includes(' ') &&
              containsWordBoundary(highlightedWord, cleanWord) &&
              containsWordBoundary(sentence.text, highlightedWord)));

        return (
          <span
            key={idx}
            className={`word-span ${saved ? 'saved' : ''} ${highlighted ? 'highlighted' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              if (window.getSelection().toString().trim().length > 0) {
                return;
              }
              translateWord(cleanWord, sentence.text, sentence.translation);
            }}
          >
            {segment.text}
          </span>
        );
      }
      return <React.Fragment key={idx}>{segment.text}</React.Fragment>;
    });
  };

  const handleGenerateAI = async (e) => {
    e.preventDefault();
    if (!aiTopic.trim()) return;
    setIsImporting(true);
    setImportMessage({ type: '', text: '' });
    try {
      const res = await fetch('/api/articles/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: aiTopic.trim(), level: aiLevel }),
      });
      if (res.ok) {
        const newArt = await res.json();
        setImportMessage({ type: 'success', text: `Created passage: "${newArt.title}"` });
        setAiTopic('');
        await fetchArticles();
        if (onVocabSaved) onVocabSaved();
        setSelectedArticle(newArt);
        setShowImporter(false);
      } else {
        const err = await res.json();
        setImportMessage({ type: 'error', text: err.error || 'Generation failed.' });
      }
    } catch (err) {
      setImportMessage({ type: 'error', text: err.message });
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportNews = async (e) => {
    e.preventDefault();
    const urlToScrape = customNewsUrl.trim() || newsFeed;
    if (!urlToScrape) return;
    setIsImporting(true);
    setImportMessage({ type: '', text: '' });
    try {
      const res = await fetch('/api/articles/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: urlToScrape,
          simplify: simplifyNews,
          targetLevel: newsTargetLevel,
        }),
      });
      if (res.ok) {
        const newArt = await res.json();
        setImportMessage({ type: 'success', text: `Imported article: "${newArt.title}"` });
        setCustomNewsUrl('');
        await fetchArticles();
        if (onVocabSaved) onVocabSaved();
        setSelectedArticle(newArt);
        setActiveLevel(newArt.level || activeLevel);
        setShowImporter(false);
      } else {
        const err = await res.json();
        setImportMessage({ type: 'error', text: err.error || 'News import failed.' });
      }
    } catch (err) {
      setImportMessage({ type: 'error', text: err.message });
    } finally {
      setIsImporting(false);
    }
  };

  const filteredArticles = articles.filter((a) => a.level === activeLevel);

  return (
    <div className="page-section">
      {!selectedArticle ? (
        <div>
          <div className="toolbar-row">
            <div className="segmented-control" role="tablist" aria-label="Reading level">
              {['Beginner', 'Intermediate', 'Advanced'].map((level) => (
                <button
                  key={level}
                  type="button"
                  role="tab"
                  aria-selected={activeLevel === level}
                  className={`segment-btn ${activeLevel === level ? 'active' : ''}`}
                  onClick={() => setActiveLevel(level)}
                >
                  {level}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`btn ${showImporter ? 'btn-secondary' : 'btn-primary'}`}
              onClick={() => {
                setShowImporter(!showImporter);
                setImportMessage({ type: '', text: '' });
              }}
            >
              {showImporter ? <IconClose size={15} /> : <IconPlus size={15} />}
              <span>{showImporter ? 'Close' : 'Add reading'}</span>
            </button>
          </div>

          {showImporter && (
            <div className="card" style={{ marginBottom: '22px' }}>
              <div className="tab-strip">
                <button
                  type="button"
                  className={`tab-btn ${importTab === 'ai' ? 'active' : ''}`}
                  onClick={() => setImportTab('ai')}
                >
                  Generate passage
                </button>
                <button
                  type="button"
                  className={`tab-btn ${importTab === 'news' ? 'active' : ''}`}
                  onClick={() => setImportTab('news')}
                >
                  Import VnExpress news
                </button>
              </div>

              {importTab === 'ai' ? (
                <form onSubmit={handleGenerateAI}>
                  <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                    Draft a short Vietnamese passage on a topic of your choice with line-by-line translations and key terms.
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end' }}>
                    <div style={{ flex: '1 1 260px' }}>
                      <label className="form-label" htmlFor="aiTopicInput">
                        Topic
                      </label>
                      <input
                        id="aiTopicInput"
                        type="text"
                        className="form-input"
                        placeholder="e.g. Ordering cà phê sữa đá, Hanoi autumn, weekend market"
                        value={aiTopic}
                        onChange={(e) => setAiTopic(e.target.value)}
                        disabled={isImporting}
                      />
                    </div>
                    <div style={{ flex: '0 0 160px' }}>
                      <label className="form-label" htmlFor="aiLevelSelect">
                        Level
                      </label>
                      <select
                        id="aiLevelSelect"
                        className="form-select"
                        value={aiLevel}
                        onChange={(e) => setAiLevel(e.target.value)}
                        disabled={isImporting}
                      >
                        <option value="Beginner">Beginner</option>
                        <option value="Intermediate">Intermediate</option>
                        <option value="Advanced">Advanced</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={isImporting || !aiTopic.trim()}
                      style={{ height: '40px' }}
                    >
                      {isImporting ? 'Generating…' : 'Generate'}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleImportNews}>
                  <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                    Fetch a real Vietnamese news story from VnExpress, split it into sentences, and translate each line.
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
                      <div>
                        <label className="form-label" htmlFor="rssSelect">
                          RSS feed section
                        </label>
                        <select
                          id="rssSelect"
                          className="form-select"
                          value={newsFeed}
                          onChange={(e) => setNewsFeed(e.target.value)}
                          disabled={isImporting || !!customNewsUrl}
                        >
                          <option value="https://vnexpress.net/rss/du-lich.rss">Du lịch (Travel)</option>
                          <option value="https://vnexpress.net/rss/gia-dinh.rss">Ẩm thực &amp; Đời sống (Food &amp; Life)</option>
                          <option value="https://vnexpress.net/rss/the-gioi.rss">Tin thế giới (World)</option>
                          <option value="https://vnexpress.net/rss/giai-tri.rss">Giải trí (Entertainment)</option>
                        </select>
                      </div>
                      <div>
                        <label className="form-label" htmlFor="customUrlInput">
                          Or paste a specific article URL
                        </label>
                        <input
                          id="customUrlInput"
                          type="url"
                          className="form-input"
                          placeholder="https://vnexpress.net/..."
                          value={customNewsUrl}
                          onChange={(e) => setCustomNewsUrl(e.target.value)}
                          disabled={isImporting}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <label className="save-checkbox-label" style={{ fontSize: '0.85rem' }}>
                          <input
                            type="checkbox"
                            checked={simplifyNews}
                            onChange={(e) => setSimplifyNews(e.target.checked)}
                            disabled={isImporting}
                          />
                          <span>Rewrite with Ollama for level:</span>
                        </label>
                        {simplifyNews && (
                          <select
                            className="form-select"
                            style={{ width: 'auto', padding: '5px 10px', fontSize: '0.83rem' }}
                            value={newsTargetLevel}
                            onChange={(e) => setNewsTargetLevel(e.target.value)}
                            disabled={isImporting}
                          >
                            <option value="Beginner">Beginner</option>
                            <option value="Intermediate">Intermediate</option>
                            <option value="Advanced">Advanced</option>
                          </select>
                        )}
                      </div>

                      <button type="submit" className="btn btn-primary" disabled={isImporting}>
                        {isImporting ? 'Importing…' : 'Import article'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {importMessage.text && (
                <div
                  className={`notice-banner ${importMessage.type === 'success' ? 'success' : 'error'}`}
                  style={{ marginTop: '14px' }}
                >
                  {importMessage.type === 'success' ? (
                    <IconCheck size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                  ) : (
                    <IconAlert size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                  )}
                  <span>{importMessage.text}</span>
                </div>
              )}
            </div>
          )}

          {loadingArticles ? (
            <div className="loading-state" style={{ padding: '48px 0' }}>
              <span className="spinner" />
              <span>Loading passages…</span>
            </div>
          ) : filteredArticles.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon">
                <IconBookOpen size={20} />
              </span>
              <h3>No {activeLevel.toLowerCase()} passages yet</h3>
              <p style={{ marginBottom: '16px' }}>
                Generate a short story or import a VnExpress article to start reading.
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowImporter(true)}
              >
                Add reading
              </button>
            </div>
          ) : (
            <div className="article-selector">
              {filteredArticles.map((art) => (
                <article
                  key={art.id}
                  className="card card-interactive article-card"
                  onClick={() => setSelectedArticle(art)}
                >
                  <div>
                    <h3 className="article-card-title">{art.title}</h3>
                    {art.sentences?.[0]?.text && (
                      <p className="article-card-excerpt">{art.sentences[0].text}</p>
                    )}
                  </div>
                  <div className="article-card-meta">
                    <span className="meta-tag">{art.level}</span>
                    <span>{art.sentences.length} sentences</span>
                    {art.source && <span>· {art.source}</span>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div>
          <div className="toolbar-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setSelectedArticle(null);
                setHighlightedWord(null);
                setTranslatorState({ ...translatorState, isOpen: false });
              }}
            >
              <IconArrowLeft size={14} />
              <span>All passages</span>
            </button>

            {onAskTutor && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onAskTutor(selectedArticle)}
              >
                <IconMessageCircle size={14} />
                <span>Discuss with tutor</span>
              </button>
            )}
          </div>

          <div className="reading-layout">
            <article className="article-sheet">
              <div className="article-kicker">
                <span>{selectedArticle.level}</span>
                {selectedArticle.source && <span>· {selectedArticle.source}</span>}
              </div>
              <h2 className="article-title">{selectedArticle.title}</h2>
              <div
                className="article-content"
                ref={viewerContentRef}
                onMouseUp={handleSelection}
                onTouchEnd={handleSelection}
              >
                {selectedArticle.sentences.map((sentence, idx) => (
                  <p key={idx}>{renderSentenceText(sentence)}</p>
                ))}
              </div>
            </article>

            <aside className="card translator-panel">
              {!translatorState.isOpen ? (
                <div className="translation-placeholder">
                  <span className="empty-state-icon" style={{ marginBottom: '10px' }}>
                    <IconBookOpen size={18} />
                  </span>
                  <p>
                    Click any word or highlight a phrase to look up its meaning, hear pronunciation,
                    and save it with its sentence.
                  </p>
                </div>
              ) : (
                <div className="translation-result">
                  <div className="trans-word-header">
                    <div>
                      <div className="trans-word">{translatorState.word}</div>
                      {translatorState.engine && (
                        <div
                          className={`trans-source-label ${
                            translatorState.engine === 'ollama' ? 'local' : ''
                          }`}
                        >
                          {translatorState.engine === 'ollama'
                            ? `Local Ollama · ${translatorState.model || 'model'}`
                            : translatorState.engine === 'dictionary'
                              ? 'Built-in glossary'
                              : 'Google Translate'}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn-audio"
                      aria-label={`Pronounce ${translatorState.word}`}
                      onClick={() => speakText(translatorState.word)}
                    >
                      <IconVolume size={15} />
                    </button>
                  </div>

                  <p className="trans-definition">{translatorState.definition}</p>

                  {translatorState.pronunciation && (
                    <p className="trans-pronunciation">/{translatorState.pronunciation}/</p>
                  )}

                  {(translatorState.literalMeaning ||
                    translatorState.pronounNote ||
                    translatorState.dialectNote ||
                    translatorState.sinoVietNote ||
                    translatorState.dialectDiff) && (
                    <div className="linguistic-notes">
                      {translatorState.literalMeaning && (
                        <p>
                          <strong>Literal:</strong> {translatorState.literalMeaning}
                        </p>
                      )}
                      {translatorState.pronounNote && (
                        <p>
                          <strong>Register:</strong> {translatorState.pronounNote}
                        </p>
                      )}
                      {translatorState.dialectDiff && (
                        <p>
                          <strong>North / South:</strong> {translatorState.dialectDiff.northern}{' '}
                          (Bắc) · {translatorState.dialectDiff.southern} (Nam)
                        </p>
                      )}
                      {translatorState.dialectNote && !translatorState.dialectDiff && (
                        <p>
                          <strong>Dialect:</strong> {translatorState.dialectNote}
                        </p>
                      )}
                      {translatorState.sinoVietNote && (
                        <p>
                          <strong>Sino-Vietnamese:</strong> {translatorState.sinoVietNote}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="trans-context">
                    <div className="trans-context-label">In context</div>
                    <p className="trans-context-sentence">{translatorState.contextSentence}</p>
                    <p className="trans-context-translation">{translatorState.contextTranslation}</p>
                  </div>

                  <button
                    type="button"
                    className={`btn ${isSaved ? 'btn-secondary' : 'btn-primary'}`}
                    style={{ width: '100%' }}
                    onClick={saveToVocabulary}
                    disabled={isSaved || isTranslating}
                  >
                    {isSaved && <IconCheck size={15} />}
                    <span>{isSaved ? 'Saved to dictionary' : 'Save to dictionary'}</span>
                  </button>
                </div>
              )}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
