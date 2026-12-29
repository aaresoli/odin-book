import { useCallback } from "react";
import { useNavigate } from "react-router-dom";

/**
 * The Back button of a page: the previous page of the app, or `fallback` when this is the first
 * one (a link opened in a new tab, where the browser's Back would leave the app or do nothing).
 */
const useGoBack = (fallback = "/home"): (() => void) => {
  const navigate = useNavigate();
  return useCallback(() => {
    // React Router numbers its history entries; 0 is where the app was entered.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) void navigate(-1);
    else void navigate(fallback);
  }, [fallback, navigate]);
};

export default useGoBack;
