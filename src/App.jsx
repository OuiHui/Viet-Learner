import React, { useState, useEffect, useCallback, useMemo } from 'react';
import DashboardView from '../components/DashboardView';
import ReadingLoungeView from '../components/ReadingLoungeView';
import FlashcardsView from '../components/FlashcardsView';
import DictionaryView from '../components/DictionaryView';
import TranslatorView from '../components/TranslatorView';
import TutorView from '../components/TutorView';
import {
  IconHome,
  IconBookOpen,
  IconBookmark,
  IconLayers,
  IconLanguages,
  IconMessageCircle,
  IconFlame,
  IconMenu,
  IconSun,
  IconMoon,
} from '../components/Icons';

const NAV_GROUPS = [
  {
    label: 'Study',
    items: [
      { id: 'dashboard', label: 'Overview', Icon: IconHome },
      { id: 'reading', label: 'Reading Lounge', Icon: IconBookOpen },
      { id: 'dictionary', label: 'Context Dictionary', Icon: IconBookmark },
      { id: 'flashcards', label: 'Decks & Cards', Icon: IconLayers },
    ],
  },
  {
    label: 'Tools',
    items: [
      { id: 'translator', label: 'Translator', Icon: IconLanguages },
      { id: 'tutor', label: 'Tutor', Icon: IconMessageCircle },
    ],
  },
];

const VIEW_META = {
  dashboard: {
    title: 'Overview',
    subtitle: 'Your reading progress and suggested next steps',
  },
  reading: {
    title: 'Reading Lounge',
    subtitle: 'Tap any word to see its meaning in context and save it to your notes',
  },
  dictionary: {
    title: 'Context Dictionary',
    subtitle: 'Saved words paired with the sentences where you first met them',
  },
  flashcards: {
    title: 'Decks & Cards',
    subtitle: 'Organize saved terms by topic and review with flashcards',
  },
  translator: {
    title: 'Translator',
    subtitle: 'Compare Northern and Southern usage with notes and examples',
  },
  tutor: {
    title: 'Tutor',
    subtitle: 'Local Ollama conversation with access to your vocabulary and decks',
  },
};

export default function AppHome() {
  const [activeView, setActiveView] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [progress, setProgress] = useState({ streak: 0, articlesRead: [] });
  const [flashcards, setFlashcards] = useState([]);
  const [vocabulary, setVocabulary] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [ollamaOnline, setOllamaOnline] = useState(null);
  const [tutorArticleContext, setTutorArticleContext] = useState(null);
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('vl-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {}
    return 'dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('vl-theme', theme);
    } catch {}
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const loadAllData = useCallback(async () => {
    try {
      const [progRes, vocabRes, cardsRes, catsRes] = await Promise.all([
        fetch('/api/progress'),
        fetch('/api/vocabulary'),
        fetch('/api/flashcards'),
        fetch('/api/categories'),
      ]);

      if (progRes.ok && vocabRes.ok && cardsRes.ok && catsRes.ok) {
        const [prog, vocab, cards, cats] = await Promise.all([
          progRes.json(),
          vocabRes.json(),
          cardsRes.json(),
          catsRes.json(),
        ]);
        setProgress(prog);
        setVocabulary(vocab);
        setFlashcards(cards);
        setCategories(cats.map((c) => c.name));
      }
    } catch (err) {
      console.error('Failed to load application data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initializeApp = async () => {
      try {
        await fetch('/api/progress/active', { method: 'POST' });
      } catch (err) {
        console.error('Active check-in failed:', err);
      }
      await loadAllData();
      try {
        const llmRes = await fetch('/api/agent', { cache: 'no-store' });
        if (llmRes.ok) {
          const llmData = await llmRes.json();
          setOllamaOnline(Boolean(llmData.online && llmData.models?.length > 0));
        } else {
          setOllamaOnline(false);
        }
      } catch {
        setOllamaOnline(false);
      }
    };
    initializeApp();
  }, [loadAllData]);

  const handleMarkAsRead = useCallback(async (articleId) => {
    try {
      const res = await fetch('/api/progress/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ articleId }),
      });
      if (res.ok) {
        const updatedProg = await res.json();
        setProgress(updatedProg);
      }
    } catch (err) {
      console.error('Could not log article read progress:', err);
    }
  }, []);

  const handleNavigate = (viewId) => {
    setActiveView(viewId);
    setSidebarOpen(false);
  };

  const handleAskTutor = useCallback((article) => {
    setTutorArticleContext(article);
    setActiveView('tutor');
    setSidebarOpen(false);
  }, []);

  const savedWordList = useMemo(() => vocabulary.map((v) => v.word.toLowerCase()), [vocabulary]);
  const meta = VIEW_META[activeView] || VIEW_META.dashboard;
  const streakCount = progress?.streak || 0;

  return (
    <div className="app-container">
      {/* Mobile Header */}
      <div className="mobile-header">
        <button type="button" className="brand-link" onClick={() => handleNavigate('dashboard')}>
          <span className="logo-mark">V</span>
          <span className="logo-text">Viet Learner</span>
        </button>
        <button
          type="button"
          className="menu-toggle"
          aria-label="Toggle navigation"
          onClick={() => setSidebarOpen(!sidebarOpen)}
        >
          <IconMenu size={18} />
        </button>
      </div>

      {/* Mobile Backdrop */}
      <div
        className={`sidebar-backdrop ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      {/* Sidebar Navigation */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <button type="button" className="brand-link" onClick={() => handleNavigate('dashboard')}>
            <span className="logo-mark">V</span>
            <div>
              <div className="logo-text">Viet Learner</div>
              <div className="logo-sub">Tiếng Việt</div>
            </div>
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {NAV_GROUPS.map((group) => (
            <React.Fragment key={group.label}>
              <div className="nav-section-label">{group.label}</div>
              {group.items.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`nav-item ${activeView === id ? 'active' : ''}`}
                  onClick={() => handleNavigate(id)}
                  aria-current={activeView === id ? 'page' : undefined}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                </button>
              ))}
            </React.Fragment>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button type="button" className="status-row" onClick={toggleTheme}>
            <span className="status-row-left">
              {theme === 'dark' ? <IconSun size={14} /> : <IconMoon size={14} />}
              <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </span>
          </button>

          <button type="button" className="status-row" onClick={() => handleNavigate('tutor')}>
            <span className="status-row-left">
              <span
                className={`status-dot ${
                  ollamaOnline === null ? 'checking' : ollamaOnline ? 'online' : 'offline'
                }`}
              />
              <span>Local Ollama</span>
            </span>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              {ollamaOnline === null ? '...' : ollamaOnline ? 'Ready' : 'Offline'}
            </span>
          </button>

          <div className="streak-row">
            <span className="streak-row-left">
              <IconFlame size={15} />
              <span>Streak</span>
            </span>
            <span className="streak-count">
              {streakCount} {streakCount === 1 ? 'day' : 'days'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-content">
        <header className="content-header">
          <div>
            <h1 className="page-title">{meta.title}</h1>
            <p className="page-subtitle">{meta.subtitle}</p>
          </div>
        </header>

        <div className="content-body">
          {loading ? (
            <div className="loading-state">
              <span className="spinner" />
              <span>Loading your study desk…</span>
            </div>
          ) : (
            <>
              {activeView === 'dashboard' && (
                <DashboardView
                  progress={progress}
                  vocabulary={vocabulary}
                  vocabCount={vocabulary.length}
                  flashcardCount={flashcards.length}
                  onNavigate={handleNavigate}
                />
              )}
              {activeView === 'reading' && (
                <ReadingLoungeView
                  savedWords={savedWordList}
                  onVocabSaved={loadAllData}
                  onMarkAsRead={handleMarkAsRead}
                  onAskTutor={handleAskTutor}
                />
              )}
              {activeView === 'dictionary' && (
                <DictionaryView
                  vocabulary={vocabulary}
                  onVocabDeleted={loadAllData}
                  setVocabulary={setVocabulary}
                />
              )}
              {activeView === 'flashcards' && (
                <FlashcardsView
                  flashcards={flashcards}
                  categories={categories}
                  onFlashcardsChange={loadAllData}
                  setFlashcards={setFlashcards}
                />
              )}
              {activeView === 'translator' && (
                <TranslatorView
                  savedWords={savedWordList}
                  categories={categories}
                  onVocabSaved={loadAllData}
                />
              )}
              {activeView === 'tutor' && (
                <TutorView
                  articleContext={tutorArticleContext}
                  onClearArticleContext={() => setTutorArticleContext(null)}
                  onDataChanged={loadAllData}
                />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
