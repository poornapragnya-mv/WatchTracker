import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import type { Collection, Title } from './types';

interface Store {
  titles: Title[];
  collections: Collection[];
  loading: boolean;
  error: string | null;
  tmdbReady: boolean | null;
  reload: () => Promise<void>;
  upsertTitle: (t: Title) => void;
  dropTitle: (id: number) => void;
  openTitle: (id: number | null) => void;
  openId: number | null;
  toast: (msg: string) => void;
  toastMsg: string | null;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [titles, setTitles] = useState<Title[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tmdbReady, setTmdbReady] = useState<boolean | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [t, c] = await Promise.all([api.titles(), api.collections()]);
      setTitles(t);
      setCollections(c);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    api.health().then((h) => setTmdbReady(h.tmdb)).catch(() => setTmdbReady(null));
  }, [reload]);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((m) => (m === msg ? null : m)), 2600);
  }, []);

  const value = useMemo<Store>(
    () => ({
      titles,
      collections,
      loading,
      error,
      tmdbReady,
      reload,
      upsertTitle: (t) =>
        setTitles((list) => {
          const i = list.findIndex((x) => x.id === t.id);
          if (i === -1) return [...list, t];
          const copy = list.slice();
          copy[i] = { ...t, collection_ids: t.collection_ids ?? list[i].collection_ids };
          return copy;
        }),
      dropTitle: (id) => setTitles((list) => list.filter((t) => t.id !== id)),
      openTitle: setOpenId,
      openId,
      toast,
      toastMsg,
    }),
    [titles, collections, loading, error, tmdbReady, reload, openId, toast, toastMsg],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}

const regionNames = typeof Intl !== 'undefined' && 'DisplayNames' in Intl ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const languageNames = typeof Intl !== 'undefined' && 'DisplayNames' in Intl ? new Intl.DisplayNames(['en'], { type: 'language' }) : null;
export const countryName = (code: string) => {
  try {
    return regionNames?.of(code) || code;
  } catch {
    return code;
  }
};
export const languageName = (code: string | null) => {
  if (!code) return '';
  try {
    return languageNames?.of(code) || code;
  } catch {
    return code;
  }
};

/** Collection display path, e.g. "Marvel / MCU movies". */
export function collectionPath(collections: Collection[], id: number): string {
  const byId = new Map(collections.map((c) => [c.id, c]));
  const parts: string[] = [];
  let c = byId.get(id);
  while (c) {
    parts.unshift(c.name);
    c = c.parent_id ? byId.get(c.parent_id) : undefined;
  }
  return parts.join(' / ');
}

/** The collection plus all its sub-collections. */
export function descendants(collections: Collection[], id: number): Set<number> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of collections) if (c.parent_id != null && out.has(c.parent_id) && !out.has(c.id)) (out.add(c.id), (grew = true));
  }
  return out;
}
