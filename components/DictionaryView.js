'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  IconSearch,
  IconVolume,
  IconEdit,
  IconTrash,
  IconClose,
  IconBookmark,
} from './Icons';

export default function DictionaryView({ vocabulary, onVocabDeleted, setVocabulary }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmingDeleteId, setConfirmingDeleteId] = useState(null);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingVocab, setEditingVocab] = useState({
    _id: '',
    word: '',
    definition: '',
    contextSentence: '',
    contextTranslation: '',
    source: 'Context',
  });
  const [isTranslating, setIsTranslating] = useState({
    word: false,
    definition: false,
    contextSentence: false,
    contextTranslation: false,
  });

  const audioRef = useRef(null);
  const timeoutRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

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

  const handleDeleteClick = async (vocabId, e) => {
    e.stopPropagation();

    if (confirmingDeleteId === vocabId) {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      setConfirmingDeleteId(null);

      const backupVocab = [...vocabulary];
      setVocabulary((prev) => prev.filter((v) => v._id !== vocabId));

      try {
        const res = await fetch(`/api/vocabulary/${vocabId}`, {
          method: 'DELETE',
        });
        if (res.ok) {
          onVocabDeleted();
        } else {
          setVocabulary(backupVocab);
          const err = await res.json();
          alert('Failed to delete word: ' + (err.error || 'Server error'));
        }
      } catch (err) {
        setVocabulary(backupVocab);
        alert('Failed to delete word: ' + err.message);
      }
    } else {
      setConfirmingDeleteId(vocabId);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = setTimeout(() => {
        setConfirmingDeleteId(null);
      }, 5000);
    }
  };

  const handleEditClick = (vocab, e) => {
    e.stopPropagation();
    setConfirmingDeleteId(null);
    setEditingVocab({
      _id: vocab._id,
      word: vocab.word,
      definition: vocab.definition,
      contextSentence: vocab.contextSentence,
      contextTranslation: vocab.contextTranslation,
      source: vocab.source || 'Context',
    });
    setIsEditModalOpen(true);
  };

  const translateField = async (sourceField, targetField, sourceLang, targetLang) => {
    const textToTranslate = editingVocab[sourceField];
    if (!textToTranslate || !textToTranslate.trim()) return;

    setIsTranslating((prev) => ({ ...prev, [sourceField]: true }));
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textToTranslate.trim(),
          source: sourceLang,
          target: targetLang,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setEditingVocab((prev) => ({
          ...prev,
          [targetField]: data.translation,
        }));
      }
    } catch (err) {
      console.error('Translation helper failed:', err);
    }
    setIsTranslating((prev) => ({ ...prev, [sourceField]: false }));
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (
      !editingVocab.word.trim() ||
      !editingVocab.definition.trim() ||
      !editingVocab.contextSentence.trim() ||
      !editingVocab.contextTranslation.trim()
    )
      return;

    const backupVocab = [...vocabulary];
    setVocabulary((prev) =>
      prev.map((v) => (v._id === editingVocab._id ? { ...v, ...editingVocab } : v))
    );
    setIsEditModalOpen(false);

    try {
      const res = await fetch(`/api/vocabulary/${editingVocab._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: editingVocab.word.trim(),
          definition: editingVocab.definition.trim(),
          contextSentence: editingVocab.contextSentence.trim(),
          contextTranslation: editingVocab.contextTranslation.trim(),
          source: editingVocab.source,
        }),
      });
      if (res.ok) {
        onVocabDeleted();
      } else {
        setVocabulary(backupVocab);
        const err = await res.json();
        alert(err.error || 'Failed to update vocabulary');
      }
    } catch (err) {
      setVocabulary(backupVocab);
      alert('Failed to update vocabulary: ' + err.message);
    }
  };

  const renderHighlightedSentence = (sentence, word) => {
    if (!sentence || !word) return sentence;
    const escapedWord = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?<![\\p{L}\\p{M}])(${escapedWord})(?![\\p{L}\\p{M}])`, 'giu');

    const parts = sentence.split(regex);
    if (parts.length === 1) return sentence;

    return parts.map((part, i) =>
      i % 2 === 1 ? (
        <strong key={i}>{part}</strong>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );
  };

  const filteredVocabulary = vocabulary.filter(
    (item) =>
      item.word.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.definition.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.contextSentence.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="page-section" onClick={() => setConfirmingDeleteId(null)}>
      <div className="dict-toolbar">
        <div className="search-field">
          <span className="search-icon">
            <IconSearch size={15} />
          </span>
          <input
            type="text"
            className="form-input"
            placeholder="Filter by word, meaning, or sentence…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <span className="vocab-count-note">
          {filteredVocabulary.length} {filteredVocabulary.length === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      {filteredVocabulary.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon">
            <IconBookmark size={20} />
          </span>
          <h3>{searchQuery ? 'No matching entries' : 'Your dictionary is empty'}</h3>
          <p>
            {searchQuery
              ? 'Try a different search term or clear the filter.'
              : 'Open the Reading Lounge and tap words while reading to save them with their sentence context.'}
          </p>
        </div>
      ) : (
        <div className="vocab-grid">
          {filteredVocabulary.map((vocab) => (
            <article key={vocab._id} className="card vocab-card">
              <div className="vocab-header">
                <h2 className="vocab-word">
                  {vocab.word.charAt(0).toUpperCase() + vocab.word.slice(1)}
                </h2>
                <button
                  type="button"
                  className="btn-audio"
                  aria-label={`Pronounce ${vocab.word}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    speakText(vocab.word);
                  }}
                >
                  <IconVolume size={15} />
                </button>
              </div>
              <p className="vocab-meaning">{vocab.definition}</p>
              <div className="vocab-context-box">
                <p className="vocab-sentence">
                  “{renderHighlightedSentence(vocab.contextSentence, vocab.word)}”
                </p>
                <p className="vocab-translation">{vocab.contextTranslation}</p>
              </div>
              <div className="vocab-footer">
                <span className="meta-tag">{vocab.source || 'Context'}</span>
                <div className="vocab-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={(e) => handleEditClick(vocab, e)}
                  >
                    <IconEdit size={13} />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    className={`btn btn-danger-ghost btn-sm ${
                      confirmingDeleteId === vocab._id ? 'confirming' : ''
                    }`}
                    onClick={(e) => handleDeleteClick(vocab._id, e)}
                  >
                    <IconTrash size={13} />
                    <span>{confirmingDeleteId === vocab._id ? 'Confirm' : 'Delete'}</span>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Edit Vocabulary Modal */}
      <div className={`modal-overlay ${isEditModalOpen ? 'open' : ''}`}>
        <div className="modal-content" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="modal-close"
            aria-label="Close modal"
            onClick={() => setIsEditModalOpen(false)}
          >
            <IconClose size={18} />
          </button>
          <h2 className="modal-title">Edit vocabulary entry</h2>
          <form onSubmit={handleEditSubmit}>
            <div className="form-group">
              <label htmlFor="editVocabWord" className="form-label">
                Vietnamese word
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="editVocabWord"
                  className="form-input"
                  placeholder="e.g. Chào buổi sáng"
                  value={editingVocab.word}
                  onChange={(e) => setEditingVocab({ ...editingVocab, word: e.target.value })}
                  required
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('word', 'definition', 'vi', 'en')}
                  disabled={isTranslating.word}
                >
                  {isTranslating.word ? '…' : '→ EN'}
                </button>
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="editVocabDef" className="form-label">
                English meaning
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="editVocabDef"
                  className="form-input"
                  placeholder="e.g. Good morning"
                  value={editingVocab.definition}
                  onChange={(e) => setEditingVocab({ ...editingVocab, definition: e.target.value })}
                  required
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('definition', 'word', 'en', 'vi')}
                  disabled={isTranslating.definition}
                >
                  {isTranslating.definition ? '…' : '→ VI'}
                </button>
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="editVocabSentence" className="form-label">
                Context sentence
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="editVocabSentence"
                  className="form-input"
                  placeholder="e.g. Chào buổi sáng cô ạ."
                  value={editingVocab.contextSentence}
                  onChange={(e) =>
                    setEditingVocab({ ...editingVocab, contextSentence: e.target.value })
                  }
                  required
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('contextSentence', 'contextTranslation', 'vi', 'en')}
                  disabled={isTranslating.contextSentence}
                >
                  {isTranslating.contextSentence ? '…' : '→ EN'}
                </button>
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="editVocabTranslation" className="form-label">
                Sentence translation
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="editVocabTranslation"
                  className="form-input"
                  placeholder="e.g. Good morning, ma'am."
                  value={editingVocab.contextTranslation}
                  onChange={(e) =>
                    setEditingVocab({ ...editingVocab, contextTranslation: e.target.value })
                  }
                  required
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('contextTranslation', 'contextSentence', 'en', 'vi')}
                  disabled={isTranslating.contextTranslation}
                >
                  {isTranslating.contextTranslation ? '…' : '→ VI'}
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Save changes
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
