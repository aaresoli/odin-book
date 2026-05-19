import { GiphyFetch } from "@giphy/js-fetch-api";

const GIPHY_API_KEY =
  import.meta.env.VITE_GIPHY_API_KEY || "kHsEVWnq4DJWsupWneBQD5gfhPENQlrO";

export const giphyClient = new GiphyFetch(GIPHY_API_KEY);
