// The theme saved in Settings, before the first paint. See src/shared/lib/theme.ts.
try {
  const t = localStorage.getItem("odin_book:theme");
  if (t === "light" || t === "dark") {
    document.documentElement.dataset.theme = t;
    for (const m of document.querySelectorAll("meta[name=theme-color]"))
      m.content = t === "light" ? "#ffffff" : "#000000";
    document.querySelector("meta[name=color-scheme]").content = t;
  }
} catch {
  // Storage is blocked.
}
