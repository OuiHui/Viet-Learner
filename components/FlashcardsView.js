'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  IconPlus,
  IconClose,
  IconShuffle,
  IconUpload,
  IconSearch,
  IconVolume,
  IconStar,
  IconEdit,
  IconTrash,
  IconArrowLeft,
  IconArrowRight,
  IconLayers,
  IconCheck,
  IconAlert,
} from './Icons';

export default function FlashcardsView({
  flashcards,
  categories,
  onFlashcardsChange,
  setFlashcards,
}) {
  const [activeCategory, setActiveCategory] = useState('All');
  const [showContextOnly, setShowContextOnly] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const [studyMode, setStudyMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [practiceCards, setPracticeCards] = useState([]);

  const [isAddCatOpen, setIsAddCatOpen] = useState(false);
  const [isAddCardOpen, setIsAddCardOpen] = useState(false);
  const [isEditCardOpen, setIsEditCardOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);

  const [importCategory, setImportCategory] = useState('General');
  const [importListText, setImportListText] = useState('');
  const [importingState, setImportingState] = useState(false);
  const [importResultMsg, setImportResultMsg] = useState({ type: '', text: '' });

  const [confirmingDeleteId, setConfirmingDeleteId] = useState(null);
  const deleteTimeoutRef = useRef(null);

  const [newCatName, setNewCatName] = useState('');
  const [newCard, setNewCard] = useState({
    word: '',
    definition: '',
    category: 'General',
    example: '',
    translation: '',
  });
  const [editingCard, setEditingCard] = useState({
    _id: '',
    word: '',
    definition: '',
    category: 'General',
    example: '',
    translation: '',
  });
  const [isTranslating, setIsTranslating] = useState({
    word: false,
    definition: false,
    example: false,
    translation: false,
  });

  const audioRef = useRef(null);

  useEffect(() => {
    return () => {
      if (deleteTimeoutRef.current) {
        clearTimeout(deleteTimeoutRef.current);
      }
    };
  }, []);

  const listCards = useMemo(() => {
    let cards = [...flashcards];
    if (activeCategory === 'Starred') {
      cards = cards.filter((c) => c.starred);
    } else if (activeCategory !== 'All') {
      cards = cards.filter((c) => c.category === activeCategory);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      cards = cards.filter(
        (c) =>
          c.word.toLowerCase().includes(q) ||
          c.definition.toLowerCase().includes(q) ||
          (c.example && c.example.toLowerCase().includes(q))
      );
    }
    return cards;
  }, [activeCategory, flashcards, searchQuery]);

  const activeCard = practiceCards[currentIndex];

  const selectCategory = (cat) => {
    setActiveCategory(cat);
    setStudyMode(false);
    setSearchQuery('');
  };

  const startPractice = (shouldShuffle = false) => {
    const cards = [...listCards];
    if (shouldShuffle) {
      for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
      }
    }
    setPracticeCards(cards);
    setCurrentIndex(0);
    setIsFlipped(false);
    setStudyMode(true);
  };

  const navigateCard = (direction, e) => {
    if (e) e.stopPropagation();
    if (practiceCards.length <= 1) return;
    setIsFlipped(false);
    setTimeout(() => {
      setCurrentIndex((prev) => {
        let nextIndex = prev + direction;
        if (nextIndex < 0) nextIndex = practiceCards.length - 1;
        if (nextIndex >= practiceCards.length) nextIndex = 0;
        return nextIndex;
      });
    }, 150);
  };

  const shuffleDeck = () => {
    if (practiceCards.length <= 1) return;
    setIsFlipped(false);
    setTimeout(() => {
      setPracticeCards((prev) => {
        const shuffled = [...prev];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return shuffled;
      });
      setCurrentIndex(0);
    }, 150);
  };

  const speakText = (text, e) => {
    if (e) e.stopPropagation();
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

  const toggleStar = async (cardId, e) => {
    if (e) e.stopPropagation();
    const card = flashcards.find((c) => c._id === cardId);
    if (!card) return;
    const updatedStarred = !card.starred;

    setFlashcards((prev) =>
      prev.map((c) => (c._id === cardId ? { ...c, starred: updatedStarred } : c))
    );
    setPracticeCards((prev) =>
      prev.map((c) => (c._id === cardId ? { ...c, starred: updatedStarred } : c))
    );

    try {
      const res = await fetch(`/api/flashcards/${cardId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: card.word,
          definition: card.definition,
          category: card.category,
          example: card.example || '',
          translation: card.translation || '',
          starred: updatedStarred,
        }),
      });
      if (!res.ok) {
        setFlashcards((prev) =>
          prev.map((c) => (c._id === cardId ? { ...c, starred: !updatedStarred } : c))
        );
        setPracticeCards((prev) =>
          prev.map((c) => (c._id === cardId ? { ...c, starred: !updatedStarred } : c))
        );
        const err = await res.json();
        alert(err.error || 'Failed to update star status');
      } else {
        onFlashcardsChange();
      }
    } catch (err) {
      setFlashcards((prev) =>
        prev.map((c) => (c._id === cardId ? { ...c, starred: !updatedStarred } : c))
      );
      setPracticeCards((prev) =>
        prev.map((c) => (c._id === cardId ? { ...c, starred: !updatedStarred } : c))
      );
      alert('Failed to update star status: ' + err.message);
    }
  };

  const handleAddCategorySubmit = async (e) => {
    e.preventDefault();
    if (!newCatName.trim()) return;

    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newCatName.trim() }),
      });
      if (res.ok) {
        setNewCatName('');
        setIsAddCatOpen(false);
        onFlashcardsChange();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to create category');
      }
    } catch (err) {
      alert('Failed to save category: ' + err.message);
    }
  };

  const handleDeleteCategory = async (cat, e) => {
    e.stopPropagation();
    if (confirm(`Delete "${cat}"? Cards inside will move to General.`)) {
      try {
        const res = await fetch(`/api/categories/${encodeURIComponent(cat)}`, {
          method: 'DELETE',
        });
        if (res.ok) {
          setActiveCategory('All');
          onFlashcardsChange();
        } else {
          const err = await res.json();
          alert(err.error || 'Failed to delete category');
        }
      } catch (err) {
        alert('Failed to delete category: ' + err.message);
      }
    }
  };

  const handleDeleteCardClick = async (cardId, e) => {
    e.stopPropagation();
    if (confirmingDeleteId === cardId) {
      if (deleteTimeoutRef.current) {
        clearTimeout(deleteTimeoutRef.current);
        deleteTimeoutRef.current = null;
      }
      setConfirmingDeleteId(null);

      const backupCards = [...flashcards];
      setFlashcards((prev) => prev.filter((c) => c._id !== cardId));
      setPracticeCards((prev) => prev.filter((c) => c._id !== cardId));

      try {
        const res = await fetch(`/api/flashcards/${cardId}`, {
          method: 'DELETE',
        });
        if (res.ok) {
          onFlashcardsChange();
        } else {
          setFlashcards(backupCards);
          const err = await res.json();
          alert(err.error || 'Failed to delete card');
        }
      } catch (err) {
        setFlashcards(backupCards);
        alert('Failed to delete card: ' + err.message);
      }
    } else {
      setConfirmingDeleteId(cardId);
      if (deleteTimeoutRef.current) {
        clearTimeout(deleteTimeoutRef.current);
      }
      deleteTimeoutRef.current = setTimeout(() => {
        setConfirmingDeleteId(null);
      }, 5000);
    }
  };

  const handleEditCardClick = (card, e) => {
    if (e) e.stopPropagation();
    setConfirmingDeleteId(null);
    setEditingCard({
      _id: card._id,
      word: card.word,
      definition: card.definition,
      category: card.category || 'General',
      example: card.example || '',
      translation: card.translation || '',
    });
    setIsEditCardOpen(true);
  };

  const translateField = async (sourceField, targetField, sourceLang, targetLang, isEdit = false) => {
    const targetObj = isEdit ? editingCard : newCard;
    const textToTranslate = targetObj[sourceField];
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
        if (isEdit) {
          setEditingCard((prev) => ({ ...prev, [targetField]: data.translation }));
        } else {
          setNewCard((prev) => ({ ...prev, [targetField]: data.translation }));
        }
      }
    } catch (err) {
      console.error('Translation helper failed:', err);
    }
    setIsTranslating((prev) => ({ ...prev, [sourceField]: false }));
  };

  const handleAddCardSubmit = async (e) => {
    e.preventDefault();
    if (!newCard.word.trim() || !newCard.definition.trim() || !newCard.category) return;

    try {
      const res = await fetch('/api/flashcards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: newCard.word.trim(),
          definition: newCard.definition.trim(),
          category: newCard.category,
          example: newCard.example.trim(),
          translation: newCard.translation.trim(),
        }),
      });

      if (res.ok) {
        setNewCard({
          word: '',
          definition: '',
          category:
            activeCategory !== 'All' && activeCategory !== 'Starred' ? activeCategory : 'General',
          example: '',
          translation: '',
        });
        setIsAddCardOpen(false);
        onFlashcardsChange();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to save flashcard');
      }
    } catch (err) {
      alert('Failed to save flashcard: ' + err.message);
    }
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (!importListText.trim() || !importCategory.trim()) return;
    setImportingState(true);
    setImportResultMsg({ type: '', text: '' });
    try {
      const res = await fetch('/api/flashcards/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: importCategory, listText: importListText }),
      });
      if (res.ok) {
        const data = await res.json();
        setImportResultMsg({
          type: 'success',
          text: `Imported ${data.count} terms into "${importCategory}".`,
        });
        setImportListText('');
        onFlashcardsChange();
        setTimeout(() => {
          setIsImportOpen(false);
          setImportResultMsg({ type: '', text: '' });
        }, 1400);
      } else {
        const err = await res.json();
        setImportResultMsg({ type: 'error', text: err.error || 'Failed to import cards.' });
      }
    } catch (err) {
      setImportResultMsg({ type: 'error', text: err.message });
    } finally {
      setImportingState(false);
    }
  };

  const handleEditCardSubmit = async (e) => {
    e.preventDefault();
    if (!editingCard.word.trim() || !editingCard.definition.trim() || !editingCard.category) return;

    const backupCards = [...flashcards];
    setFlashcards((prev) =>
      prev.map((c) => (c._id === editingCard._id ? { ...c, ...editingCard } : c))
    );
    setIsEditCardOpen(false);

    try {
      const res = await fetch(`/api/flashcards/${editingCard._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: editingCard.word.trim(),
          definition: editingCard.definition.trim(),
          category: editingCard.category,
          example: editingCard.example.trim(),
          translation: editingCard.translation.trim(),
        }),
      });

      if (res.ok) {
        onFlashcardsChange();
      } else {
        setFlashcards(backupCards);
        const err = await res.json();
        alert(err.error || 'Failed to update flashcard');
      }
    } catch (err) {
      setFlashcards(backupCards);
      alert('Failed to update flashcard: ' + err.message);
    }
  };

  const blankWordInExample = (exampleText, wordText) => {
    if (!exampleText || !wordText) return exampleText;
    const escaped = wordText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?<![\\p{L}\\p{M}])${escaped}(?![\\p{L}\\p{M}])`, 'giu');
    return exampleText.replace(regex, '______');
  };

  return (
    <div className="page-section">
      <div className="flashcards-layout">
        {/* Decks sidebar */}
        <aside>
          <div className="deck-sidebar-title">Decks</div>
          <div className="category-sidebar">
            <div
              className={`cat-pill ${activeCategory === 'All' ? 'active' : ''}`}
              onClick={() => selectCategory('All')}
            >
              <span>All cards</span>
              <span className="cat-count">{flashcards.length}</span>
            </div>

            <div
              className={`cat-pill ${activeCategory === 'Starred' ? 'active' : ''}`}
              onClick={() => selectCategory('Starred')}
            >
              <span>Starred</span>
              <span className="cat-count">{flashcards.filter((c) => c.starred).length}</span>
            </div>

            <div className="deck-sidebar-divider" />

            {categories.map((cat) => {
              const count = flashcards.filter((c) => c.category === cat).length;
              const isSystem = cat === 'General' || cat === 'Context';
              return (
                <div
                  key={cat}
                  className={`cat-pill ${activeCategory === cat ? 'active' : ''}`}
                  onClick={() => selectCategory(cat)}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {cat}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                    <span className="cat-count">{count}</span>
                    {!isSystem && (
                      <button
                        type="button"
                        className="cat-delete-btn"
                        aria-label={`Delete ${cat} deck`}
                        onClick={(e) => handleDeleteCategory(cat, e)}
                      >
                        <IconClose size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ width: '100%', marginTop: '14px' }}
            onClick={() => setIsAddCatOpen(true)}
          >
            <IconPlus size={14} />
            <span>New deck</span>
          </button>
        </aside>

        {/* Main deck area */}
        <div style={{ minWidth: 0 }}>
          {!studyMode ? (
            <>
              <div className="deck-view-header">
                <div className="deck-title-row">
                  <h2 className="deck-title">
                    {activeCategory === 'All'
                      ? 'All cards'
                      : activeCategory === 'Starred'
                        ? 'Starred'
                        : activeCategory}
                  </h2>
                  <span className="deck-count-badge">
                    {listCards.length} {listCards.length === 1 ? 'term' : 'terms'}
                  </span>
                </div>

                <div className="deck-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={listCards.length === 0}
                    onClick={() => startPractice(false)}
                  >
                    Study deck
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={listCards.length === 0}
                    onClick={() => startPractice(true)}
                  >
                    <IconShuffle size={13} />
                    <span>Shuffle</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setNewCard((prev) => ({
                        ...prev,
                        category:
                          activeCategory !== 'All' && activeCategory !== 'Starred'
                            ? activeCategory
                            : 'General',
                      }));
                      setIsAddCardOpen(true);
                    }}
                  >
                    <IconPlus size={13} />
                    <span>Add card</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setImportCategory(
                        activeCategory !== 'All' && activeCategory !== 'Starred'
                          ? activeCategory
                          : 'General'
                      );
                      setImportListText('');
                      setImportResultMsg({ type: '', text: '' });
                      setIsImportOpen(true);
                    }}
                  >
                    <IconUpload size={13} />
                    <span>Import</span>
                  </button>
                </div>
              </div>

              <div style={{ marginBottom: '18px' }}>
                <div className="search-field">
                  <span className="search-icon">
                    <IconSearch size={15} />
                  </span>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Filter cards in this deck…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>

              {listCards.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-state-icon">
                    <IconLayers size={20} />
                  </span>
                  <h3>No cards here yet</h3>
                  <p>
                    {activeCategory === 'Starred'
                      ? 'Star terms from any deck to gather them here for quick review.'
                      : 'Add a card manually, import a list, or save words from the Reading Lounge.'}
                  </p>
                </div>
              ) : (
                <div className="term-list-container">
                  {listCards.map((card) => (
                    <div key={card._id} className="term-row">
                      <div className="term-row-main">
                        <div className="term-row-pair">
                          <div className="term-word-group">
                            <span className="term-word">{card.word}</span>
                            <button
                              type="button"
                              className="btn-audio"
                              style={{ width: '28px', height: '28px' }}
                              aria-label={`Pronounce ${card.word}`}
                              onClick={(e) => speakText(card.word, e)}
                            >
                              <IconVolume size={13} />
                            </button>
                          </div>
                          <span className="term-definition">{card.definition}</span>
                        </div>
                        {card.example && (
                          <div className="term-example-box">
                            <p className="term-sentence">{card.example}</p>
                            {card.translation && (
                              <p className="term-translation">{card.translation}</p>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="term-row-actions">
                        <button
                          type="button"
                          className={`star-btn ${card.starred ? 'starred' : ''}`}
                          onClick={(e) => toggleStar(card._id, e)}
                          aria-label={card.starred ? 'Unstar term' : 'Star term'}
                        >
                          <IconStar size={15} filled={card.starred} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          aria-label="Edit card"
                          onClick={(e) => handleEditCardClick(card, e)}
                        >
                          <IconEdit size={14} />
                        </button>
                        <button
                          type="button"
                          className={`btn btn-danger-ghost btn-sm ${
                            confirmingDeleteId === card._id ? 'confirming' : ''
                          }`}
                          aria-label="Delete card"
                          onClick={(e) => handleDeleteCardClick(card._id, e)}
                        >
                          <IconTrash size={14} />
                          {confirmingDeleteId === card._id && <span>Confirm</span>}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="study-stage">
              <div className="study-back-header">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setStudyMode(false)}
                >
                  <IconArrowLeft size={14} />
                  <span>Back to list</span>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <label className="save-checkbox-label">
                    <input
                      type="checkbox"
                      checked={showContextOnly}
                      onChange={(e) => setShowContextOnly(e.target.checked)}
                    />
                    <span>Cloze blanks</span>
                  </label>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={shuffleDeck}>
                    <IconShuffle size={14} />
                    <span>Shuffle</span>
                  </button>
                </div>
              </div>

              {practiceCards.length === 0 ? (
                <div className="empty-state" style={{ width: '100%', maxWidth: '540px' }}>
                  <p>No cards in this study session.</p>
                </div>
              ) : (
                <>
                  <div
                    className={`flashcard-container ${isFlipped ? 'flipped' : ''}`}
                    onClick={() => setIsFlipped(!isFlipped)}
                  >
                    <div className="flashcard-inner">
                      <div className="flashcard-front">
                        <span className="flashcard-side-label">Vietnamese</span>
                        <button
                          type="button"
                          className={`star-btn study-star-btn ${activeCard?.starred ? 'starred' : ''}`}
                          onClick={(e) => toggleStar(activeCard?._id, e)}
                          aria-label={activeCard?.starred ? 'Unstar term' : 'Star term'}
                        >
                          <IconStar size={17} filled={activeCard?.starred} />
                        </button>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', justifyContent: 'center' }}>
                          <span className="flashcard-word">{activeCard?.word}</span>
                          <button
                            type="button"
                            className="btn-audio"
                            aria-label={`Pronounce ${activeCard?.word}`}
                            onClick={(e) => speakText(activeCard?.word, e)}
                          >
                            <IconVolume size={15} />
                          </button>
                        </div>
                        <span className="flashcard-category">{activeCard?.category}</span>
                        <span className="flashcard-hint">Click card to flip</span>
                      </div>

                      <div className="flashcard-back">
                        <span className="flashcard-side-label">English</span>
                        <button
                          type="button"
                          className={`star-btn study-star-btn ${activeCard?.starred ? 'starred' : ''}`}
                          onClick={(e) => toggleStar(activeCard?._id, e)}
                          aria-label={activeCard?.starred ? 'Unstar term' : 'Star term'}
                        >
                          <IconStar size={17} filled={activeCard?.starred} />
                        </button>

                        <h3 className="flashcard-definition">{activeCard?.definition}</h3>
                        {activeCard?.example && (
                          <div className="flashcard-example-box">
                            <p className="flashcard-example">
                              {showContextOnly
                                ? blankWordInExample(activeCard.example, activeCard.word)
                                : activeCard.example}
                            </p>
                            {activeCard.translation && (
                              <p className="flashcard-translation">{activeCard.translation}</p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="deck-controls">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={(e) => navigateCard(-1, e)}
                      disabled={practiceCards.length <= 1}
                    >
                      <IconArrowLeft size={15} />
                      <span>Previous</span>
                    </button>
                    <span className="card-counter">
                      {currentIndex + 1} / {practiceCards.length}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={(e) => navigateCard(1, e)}
                      disabled={practiceCards.length <= 1}
                    >
                      <span>Next</span>
                      <IconArrowRight size={15} />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Add Category Modal */}
      <div className={`modal-overlay ${isAddCatOpen ? 'open' : ''}`} onClick={() => setIsAddCatOpen(false)}>
        <div className="modal-content" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="modal-close" aria-label="Close modal" onClick={() => setIsAddCatOpen(false)}>
            <IconClose size={18} />
          </button>
          <h2 className="modal-title">New deck</h2>
          <form onSubmit={handleAddCategorySubmit}>
            <div className="form-group">
              <label htmlFor="newCatName" className="form-label">
                Deck name
              </label>
              <input
                type="text"
                id="newCatName"
                className="form-input"
                placeholder="e.g. Street food, Family, Work"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Create deck
            </button>
          </form>
        </div>
      </div>

      {/* Add Flashcard Modal */}
      <div className={`modal-overlay ${isAddCardOpen ? 'open' : ''}`} onClick={() => setIsAddCardOpen(false)}>
        <div className="modal-content" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="modal-close" aria-label="Close modal" onClick={() => setIsAddCardOpen(false)}>
            <IconClose size={18} />
          </button>
          <h2 className="modal-title">Add flashcard</h2>
          <form onSubmit={handleAddCardSubmit}>
            <div className="form-group">
              <label htmlFor="newCardWord" className="form-label">
                Vietnamese word
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="newCardWord"
                  className="form-input"
                  placeholder="e.g. Chào buổi sáng"
                  value={newCard.word}
                  onChange={(e) => setNewCard({ ...newCard, word: e.target.value })}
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
              <label htmlFor="newCardDef" className="form-label">
                English meaning
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="newCardDef"
                  className="form-input"
                  placeholder="e.g. Good morning"
                  value={newCard.definition}
                  onChange={(e) => setNewCard({ ...newCard, definition: e.target.value })}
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
              <label htmlFor="cardCategorySelect" className="form-label">
                Deck
              </label>
              <select
                id="cardCategorySelect"
                className="form-select"
                value={newCard.category}
                onChange={(e) => setNewCard({ ...newCard, category: e.target.value })}
                required
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="newCardExample" className="form-label">
                Example sentence (optional)
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="newCardExample"
                  className="form-input"
                  placeholder="e.g. Chào buổi sáng cô ạ."
                  value={newCard.example}
                  onChange={(e) => setNewCard({ ...newCard, example: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('example', 'translation', 'vi', 'en')}
                  disabled={isTranslating.example}
                >
                  {isTranslating.example ? '…' : '→ EN'}
                </button>
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="newCardTrans" className="form-label">
                Example translation (optional)
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="newCardTrans"
                  className="form-input"
                  placeholder="e.g. Good morning, ma'am."
                  value={newCard.translation}
                  onChange={(e) => setNewCard({ ...newCard, translation: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('translation', 'example', 'en', 'vi')}
                  disabled={isTranslating.translation}
                >
                  {isTranslating.translation ? '…' : '→ VI'}
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Save card
            </button>
          </form>
        </div>
      </div>

      {/* Edit Flashcard Modal */}
      <div className={`modal-overlay ${isEditCardOpen ? 'open' : ''}`} onClick={() => setIsEditCardOpen(false)}>
        <div className="modal-content" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="modal-close" aria-label="Close modal" onClick={() => setIsEditCardOpen(false)}>
            <IconClose size={18} />
          </button>
          <h2 className="modal-title">Edit flashcard</h2>
          <form onSubmit={handleEditCardSubmit}>
            <div className="form-group">
              <label htmlFor="editCardWord" className="form-label">
                Vietnamese word
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="editCardWord"
                  className="form-input"
                  placeholder="e.g. Chào buổi sáng"
                  value={editingCard.word}
                  onChange={(e) => setEditingCard({ ...editingCard, word: e.target.value })}
                  required
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('word', 'definition', 'vi', 'en', true)}
                  disabled={isTranslating.word}
                >
                  {isTranslating.word ? '…' : '→ EN'}
                </button>
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="editCardDef" className="form-label">
                English meaning
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="editCardDef"
                  className="form-input"
                  placeholder="e.g. Good morning"
                  value={editingCard.definition}
                  onChange={(e) => setEditingCard({ ...editingCard, definition: e.target.value })}
                  required
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('definition', 'word', 'en', 'vi', true)}
                  disabled={isTranslating.definition}
                >
                  {isTranslating.definition ? '…' : '→ VI'}
                </button>
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="editCardCategorySelect" className="form-label">
                Deck
              </label>
              <select
                id="editCardCategorySelect"
                className="form-select"
                value={editingCard.category}
                onChange={(e) => setEditingCard({ ...editingCard, category: e.target.value })}
                required
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="editCardExample" className="form-label">
                Example sentence (optional)
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="editCardExample"
                  className="form-input"
                  placeholder="e.g. Chào buổi sáng cô ạ."
                  value={editingCard.example}
                  onChange={(e) => setEditingCard({ ...editingCard, example: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('example', 'translation', 'vi', 'en', true)}
                  disabled={isTranslating.example}
                >
                  {isTranslating.example ? '…' : '→ EN'}
                </button>
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="editCardTrans" className="form-label">
                Example translation (optional)
              </label>
              <div className="input-group-row">
                <input
                  type="text"
                  id="editCardTrans"
                  className="form-input"
                  placeholder="e.g. Good morning, ma'am."
                  value={editingCard.translation}
                  onChange={(e) => setEditingCard({ ...editingCard, translation: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-inline-translate"
                  onClick={() => translateField('translation', 'example', 'en', 'vi', true)}
                  disabled={isTranslating.translation}
                >
                  {isTranslating.translation ? '…' : '→ VI'}
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Save changes
            </button>
          </form>
        </div>
      </div>

      {/* Bulk Import Modal */}
      <div className={`modal-overlay ${isImportOpen ? 'open' : ''}`} onClick={() => setIsImportOpen(false)}>
        <div className="modal-content" style={{ maxWidth: '580px' }} onClick={(e) => e.stopPropagation()}>
          <button type="button" className="modal-close" aria-label="Close modal" onClick={() => setIsImportOpen(false)}>
            <IconClose size={18} />
          </button>
          <h2 className="modal-title">Bulk import cards</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '16px' }}>
            Paste Vietnamese words separated by newlines, commas, or semicolons. You can also use{' '}
            <code>word : definition | example | translation</code>.
          </p>

          <div style={{ marginBottom: '16px' }}>
            <span className="form-label">Sample lists</span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setImportCategory('Numbers');
                  setImportListText(
                    'một : one, hai : two, ba : three, bốn : four, năm : five, sáu : six, bảy : seven, tám : eight, chín : nine, mười : ten'
                  );
                }}
              >
                Numbers 1–10
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setImportCategory('Colors');
                  setImportListText(
                    'đỏ : red, xanh lá : green, xanh dương : blue, vàng : yellow, cam : orange, tím : purple, đen : black, trắng : white'
                  );
                }}
              >
                Colors
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setImportCategory('General');
                  setImportListText('táo, chuối, dâu tây, dưa hấu, quả cam, quả dừa');
                }}
              >
                Fruits (auto-translate)
              </button>
            </div>
          </div>

          <form onSubmit={handleImportSubmit}>
            <div className="form-group">
              <label htmlFor="importCategorySelect" className="form-label">
                Target deck
              </label>
              <input
                type="text"
                id="importCategorySelect"
                className="form-input"
                placeholder="e.g. Family, Food, Colors"
                value={importCategory}
                onChange={(e) => setImportCategory(e.target.value)}
                required
                disabled={importingState}
              />
            </div>

            <div className="form-group">
              <label htmlFor="importListText" className="form-label">
                Word list
              </label>
              <textarea
                id="importListText"
                className="form-input"
                style={{
                  minHeight: '140px',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  fontSize: '0.84rem',
                  resize: 'vertical',
                }}
                placeholder={'chuối\ntáo\ncam\n— or —\nđỏ : red\nvàng : yellow'}
                value={importListText}
                onChange={(e) => setImportListText(e.target.value)}
                required
                disabled={importingState}
              />
            </div>

            {importResultMsg.text && (
              <div
                className={`notice-banner ${importResultMsg.type === 'success' ? 'success' : 'error'}`}
                style={{ marginBottom: '14px' }}
              >
                {importResultMsg.type === 'success' ? (
                  <IconCheck size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                ) : (
                  <IconAlert size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                )}
                <span>{importResultMsg.text}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={importingState || !importListText.trim()}
            >
              {importingState ? 'Importing…' : 'Import cards'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
