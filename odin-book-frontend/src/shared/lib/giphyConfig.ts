/**
 * Giphy is optional: without `VITE_GIPHY_API_KEY` the composer disables the GIF picker and says
 * why. There is deliberately no built-in fallback key (SEC-23). Kept separate from
 * `giphyClient.ts` so checking it doesn't pull the lazily loaded Giphy SDK into the main bundle.
 */
export const GIPHY_API_KEY = import.meta.env.VITE_GIPHY_API_KEY?.trim() ?? "";

export const isGiphyConfigured = GIPHY_API_KEY !== "";

export const GIPHY_UNAVAILABLE_REASON = "GIFs aren't available: this site has no Giphy API key configured.";
