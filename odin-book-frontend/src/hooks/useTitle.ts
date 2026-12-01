import { useEffect } from "react";

export const APP_NAME = "Odin Book";

/** "Page" → "Page / Odin Book"; titles that already name the app are left alone. */
export const formatTitle = (title: string): string => {
  const trimmed = title.trim();
  if (!trimmed) return APP_NAME;
  return trimmed.includes(APP_NAME) ? trimmed : `${trimmed} / ${APP_NAME}`;
};

const useTitle = (title: string): void => {
  useEffect(() => {
    document.title = formatTitle(title);
  }, [title]);
};

export default useTitle;
