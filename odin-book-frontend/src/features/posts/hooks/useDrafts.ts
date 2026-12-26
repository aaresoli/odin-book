import { useCallback, useEffect, useState } from "react";
import useAuth from "../../auth/context/useAuth";

/**
 * Text drafts (FE-11), stored per user in localStorage so they never cross accounts. Media can't be
 * persisted, so a draft is the text only. The composer lists them in its "Drafts" dialog.
 */

const MAX_DRAFTS = 20;
const keyFor = (userId: string) => `odin_book:drafts:${userId}`;

export interface Draft {
  id: string;
  content: string;
  updatedAt: number;
}

const isDraft = (value: unknown): value is Draft =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Draft).id === "string" &&
  typeof (value as Draft).content === "string" &&
  typeof (value as Draft).updatedAt === "number";

export const readDrafts = (userId: string): Draft[] => {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isDraft) : [];
  } catch {
    return [];
  }
};

const writeDrafts = (userId: string, drafts: Draft[]) => {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(drafts.slice(0, MAX_DRAFTS)));
  } catch {
    // storage full or unavailable: drafts are best effort
  }
};

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Adds a draft outside React (e.g. "Save draft" from the discard prompt). Returns its id. */
export const addDraft = (userId: string, content: string): string | null => {
  if (!content.trim()) return null;
  const draft: Draft = { id: newId(), content, updatedAt: Date.now() };
  writeDrafts(userId, [draft, ...readDrafts(userId)]);
  return draft.id;
};

export const useDrafts = () => {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [drafts, setDrafts] = useState<Draft[]>(() => (userId ? readDrafts(userId) : []));
  const [loadedFor, setLoadedFor] = useState(userId);
  if (loadedFor !== userId) {
    setLoadedFor(userId);
    setDrafts(userId ? readDrafts(userId) : []);
  }

  useEffect(() => {
    if (!userId) return undefined;
    const onStorage = (event: StorageEvent) => {
      if (event.key === keyFor(userId)) setDrafts(readDrafts(userId));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [userId]);

  const saveDraft = useCallback(
    (content: string): string | null => {
      if (!userId) return null;
      const id = addDraft(userId, content);
      setDrafts(readDrafts(userId));
      return id;
    },
    [userId],
  );

  const removeDraft = useCallback(
    (id: string) => {
      if (!userId) return;
      const next = readDrafts(userId).filter((draft) => draft.id !== id);
      writeDrafts(userId, next);
      setDrafts(next);
    },
    [userId],
  );

  return { drafts, saveDraft, removeDraft };
};

export default useDrafts;
