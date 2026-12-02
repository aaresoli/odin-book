import { GiphyFetch } from "@giphy/js-fetch-api";
import { GIPHY_API_KEY } from "./giphyConfig";

/** Only loaded (lazily) when `isGiphyConfigured`; see `giphyConfig.ts`. */
export const giphyClient = new GiphyFetch(GIPHY_API_KEY);
