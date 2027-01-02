'use client';

import React from 'react';
import {
  IconBookOpen,
  IconBookmark,
  IconLayers,
  IconMessageCircle,
  IconArrowRight,
} from './Icons';

export default function DashboardView({
  progress,
  vocabulary = [],
  vocabCount,
  flashcardCount,
  onNavigate,
}) {
  const articlesReadCount = Array.isArray(progress?.articlesRead)
    ? progress.articlesRead.length
    : 0;
  const streak = progress?.streak || 0;

  const suggestions = [];

  if (vocabCount === 0) {
    suggestions.push({
      title: 'Read your first graded passage',
      desc: 'Tap words as you read to look up definitions in context and build your notebook.',
      Icon: IconBookOpen,
      action: 'reading',
    });
  } else {
    suggestions.push({
      title: 'Review saved vocabulary',
      desc: `Revisit the ${vocabCount} ${vocabCount === 1 ? 'word' : 'words'} you saved alongside their original sentences.`,
      Icon: IconBookmark,
      action: 'dictionary',
    });
  }

  suggestions.push({
    title: 'Practice a flashcard deck',
    desc: 'Drill terms by category or flip through starred cards with cloze blanks.',
    Icon: IconLayers,
    action: 'flashcards',
  });

  suggestions.push({
    title: 'Ask the local tutor',
    desc: 'Work through pronoun choices, dialects, or dialogue practice using your own saved words.',
    Icon: IconMessageCircle,
    action: 'tutor',
  });

  // Show the most recently saved word if available, otherwise a quiet fallback prompt
  const featuredWord = vocabulary.length > 0 ? vocabulary[0] : null;

  return (
    <div className="page-section">
      {/* Compact stats ledger */}
      <section className="stats-strip" aria-label="Study metrics">
        <div className="stat-cell">
          <span className="stat-label">Streak</span>
          <div className="stat-value">
            {streak}
            <span className="stat-unit">{streak === 1 ? 'day' : 'days'}</span>
          </div>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Articles Read</span>
          <div className="stat-value">{articlesReadCount}</div>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Saved Words</span>
          <div className="stat-value">{vocabCount}</div>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Flashcards</span>
          <div className="stat-value">{flashcardCount}</div>
        </div>
      </section>

      <div className="dashboard-grid">
        <section className="card">
          <h2 className="section-heading">Suggested next steps</h2>
          <p className="section-caption">Pick up where you left off.</p>
          <div className="next-steps-list">
            {suggestions.map(({ title, desc, Icon, action }) => (
              <button
                key={action}
                type="button"
                className="next-step-item"
                onClick={() => onNavigate(action)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <span className="next-step-icon">
                    <Icon size={17} />
                  </span>
                  <div>
                    <div className="next-step-title">{title}</div>
                    <div className="next-step-desc">{desc}</div>
                  </div>
                </div>
                <IconArrowRight size={16} className="next-step-arrow" />
              </button>
            ))}
          </div>
        </section>

        <aside className="daily-note-card">
          {featuredWord ? (
            <>
              <div className="daily-note-kicker">Recently saved</div>
              <div className="daily-note-word">{featuredWord.word}</div>
              <div className="daily-note-meaning">{featuredWord.definition}</div>
              {featuredWord.contextSentence && (
                <>
                  <p className="daily-note-quote">{featuredWord.contextSentence}</p>
                  {featuredWord.contextTranslation && (
                    <p className="daily-note-trans">{featuredWord.contextTranslation}</p>
                  )}
                </>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onNavigate('dictionary')}
              >
                Open dictionary
              </button>
            </>
          ) : (
            <>
              <div className="daily-note-kicker">Phrase to start</div>
              <div className="daily-note-word">Học đi đôi với hành</div>
              <div className="daily-note-meaning">Learning goes hand in hand with practice.</div>
              <p className="daily-note-quote">
                Words stick faster when you keep the sentence you met them in.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onNavigate('reading')}
              >
                Open Reading Lounge
              </button>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
