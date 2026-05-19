import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "odin-book:drafts";
const MAX_DRAFTS = 10;

export interface Draft {
  id: string;
  content: string;
  updatedAt: number;
}

const readDrafts = (): Draft[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as Draft[];
  } catch {
    return [];
  }
};

const writeDrafts = (drafts: Draft[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts.slice(0, MAX_DRAFTS)));
  } catch {
    // localStorage unavailable, ignore
  }
};

export const useDrafts = () => {
  const [drafts, setDrafts] = useState<Draft[]>(readDrafts);

  useEffect(() => {
    const handler = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        setDrafts(readDrafts());
      }
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  }, []);

  const saveDraft = useCallback((content: string): string | null => {
    if (!content.trim()) return null;
    const id = crypto.randomUUID();
    const next: Draft = { id, content, updatedAt: Date.now() };
    const newDrafts = [next, ...readDrafts()].slice(0, MAX_DRAFTS);
    setDrafts(newDrafts);
    writeDrafts(newDrafts);
    return id;
  }, []);

  const removeDraft = useCallback((id: string) => {
    const newDrafts = readDrafts().filter((draft) => draft.id !== id);
    setDrafts(newDrafts);
    writeDrafts(newDrafts);
  }, []);

  return { drafts, saveDraft, removeDraft };
};
