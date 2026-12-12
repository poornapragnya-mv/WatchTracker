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
        <button className="icon-btn" onClick={toggleTheme} aria-label="Toggle dark mode" title="Toggle dark mode">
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
        {NAV.map((n) => (
          <a key={n.hash} href={n.hash} className={active(n.hash) ? 'on' : ''}>
            <span className="nav-icon">{n.icon}</span>
            <span>{n.label.split(' ')[0]}</span>
          </a>
        ))}
      </nav>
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
