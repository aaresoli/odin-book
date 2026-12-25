const GIPHY_API_KEY =
  import.meta.env.VITE_GIPHY_API_KEY || "kHsEVWnq4DJWsupWneBQD5gfhPENQlrO";
const GIPHY_API_URL = "https://api.giphy.com/v1/gifs";

interface GiphyImage {
  id: string;
  title: string;
  images: { fixed_width: { url: string } };
}

interface GiphyResponse {
  data: GiphyImage[];
}

const requestGifs = async (
  endpoint: "search" | "trending",
  options: { limit: number; query?: string },
): Promise<GiphyResponse> => {
  const params = new URLSearchParams({
    api_key: GIPHY_API_KEY,
    limit: String(options.limit),
    rating: "pg-13",
  });
  if (options.query) params.set("q", options.query);

  const response = await fetch(`${GIPHY_API_URL}/${endpoint}?${params}`);
  if (!response.ok) {
    throw new Error("GIF search is temporarily unavailable.");
  }
  return (await response.json()) as GiphyResponse;
};

export const giphyClient = {
  trending: ({ limit }: { limit: number }) =>
    requestGifs("trending", { limit }),
  search: (query: string, { limit }: { limit: number }) =>
    requestGifs("search", { limit, query: query.trim() }),
};
