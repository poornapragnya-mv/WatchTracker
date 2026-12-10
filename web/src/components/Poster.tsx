import { useState } from 'react';
import { posterUrl } from '../api';

export function Poster({ path, title, size = 'w342' }: { path: string | null; title: string; size?: 'w185' | 'w342' | 'w500' }) {
  const [failed, setFailed] = useState(false);
  const url = posterUrl(path, size);
  if (!url || failed) {
    return (
      <div className="poster poster-empty" aria-label={title}>
        <span>{title}</span>
      </div>
    );
  }
  return <img className="poster" src={url} alt={title} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}
