import { useEffect, useRef, useState } from 'react';
import { attachPinch } from './cardSize';
import { TitleModal } from './components/TitleModal';
import { Collections, CollectionView } from './pages/Collections';
import { Data } from './pages/Data';
import { Discover } from './pages/Discover';
import { Library } from './pages/Library';
import { Search } from './pages/Search';
import { Stats } from './pages/Stats';
import { StoreProvider, useStore } from './store';

const MOBILE_NAV = [
  { hash: '#/', label: 'Library', icon: '▦' },
  { hash: '#/discover', label: 'Discover', icon: '✦' },
  { hash: '#/collections', label: 'Collections', icon: '☰' },
];
const MORE = [
  { hash: '#/stats', label: 'Stats', icon: '▤' },
  { hash: '#/data', label: 'Import / Backup', icon: '⇅' },
];

const NAV = [
  { hash: '#/', label: 'Library', icon: '▦' },
  { hash: '#/search', label: 'Search', icon: '⌕' },
  { hash: '#/discover', label: 'Discover', icon: '✦' },
  { hash: '#/collections', label: 'Collections', icon: '☰' },
  { hash: '#/stats', label: 'Stats', icon: '▤' },
  { hash: '#/data', label: 'Import / Backup', icon: '⇅' },
];

function useHash() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const on = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem('wt.theme') || 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('wt.theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f1115' : '#f6f7f9');
  }, [theme]);
  return [theme, () => setTheme(theme === 'dark' ? 'light' : 'dark')] as const;
}

function Shell() {
  const hash = useHash();
  const [theme, toggleTheme] = useTheme();
  const { toastMsg, openTitle } = useStore();
  useEffect(() => openTitle(null), [hash, openTitle]);
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => setMoreOpen(false), [hash]);
  useEffect(() => {
    // Android app's Back button asks the page first: close the More sheet if it is open.
    (window as unknown as { wtBack?: () => boolean }).wtBack = () => {
      if (!moreOpen) return false;
      setMoreOpen(false);
      return true;
    };
  }, [moreOpen]);
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => (mainRef.current ? attachPinch(mainRef.current) : undefined), []);
  const go = (h: string) => {
    window.location.hash = h;
    window.scrollTo(0, 0);
  };

  let page;
  const colMatch = hash.match(/^#\/collections\/(\d+)/);
  if (colMatch) page = <CollectionView id={Number(colMatch[1])} go={go} />;
  else if (hash.startsWith('#/search')) page = <Search />;
  else if (hash.startsWith('#/discover')) page = <Discover go={go} />;
  else if (hash.startsWith('#/collections')) page = <Collections go={go} />;
  else if (hash.startsWith('#/stats')) page = <Stats />;
  else if (hash.startsWith('#/data')) page = <Data go={go} />;
  else page = <Library go={go} />;

  const active = (h: string) => (h === '#/' ? hash === '#/' || hash === '' : hash.startsWith(h));

  return (
    <>
      <header className="topbar">
        <a className="brand" href="#/">
          <img src="/logo-mark.png" alt="" height={26} width={63} />
          <span>Watch Tracker</span>
        </a>
        <nav className="nav-desktop">
          {NAV.map((n) => (
            <a key={n.hash} href={n.hash} className={active(n.hash) ? 'on' : ''}>
              {n.label}
            </a>
          ))}
        </nav>
        <a className={'icon-btn search-btn' + (active('#/search') ? ' on' : '')} href="#/search" aria-label="Search" title="Search">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5L21 21" />
          </svg>
        </a>
        <button className="icon-btn theme-btn" onClick={toggleTheme} aria-label="Toggle dark mode" title="Toggle dark mode">
          {theme === 'dark' ? '☀' : '☾'}
        </button>
      </header>
      <main className="main" ref={mainRef}>
        {page}
      </main>
      <footer className="footer">
        <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer" className="tmdb-attr">
          <img src="/tmdb-logo.svg" alt="TMDB" height={14} onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')} />
          This product uses the TMDB API but is not endorsed or certified by TMDB.
        </a>
      </footer>
      <nav className="nav-mobile">
        {MOBILE_NAV.map((n) => (
          <a key={n.hash} href={n.hash} className={active(n.hash) ? 'on' : ''}>
            <span className="nav-icon">{n.icon}</span>
            <span>{n.label}</span>
          </a>
        ))}
        <button className={MORE.some((m) => active(m.hash)) || moreOpen ? 'on' : ''} onClick={() => setMoreOpen((o) => !o)}>
          <span className="nav-icon">⋯</span>
          <span>More</span>
        </button>
      </nav>
      {moreOpen && (
        <div className="more-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="more-sheet" onClick={(e) => e.stopPropagation()}>
            {MORE.map((m) => (
              <a key={m.hash} href={m.hash} className={active(m.hash) ? 'on' : ''}>
                <span className="nav-icon">{m.icon}</span>
                {m.label}
              </a>
            ))}
            <button onClick={toggleTheme}>
              <span className="nav-icon">{theme === 'dark' ? '☀' : '☾'}</span>
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
          </div>
        </div>
      )}
      <TitleModal />
      {toastMsg && <div className="toast">{toastMsg}</div>}
    </>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
