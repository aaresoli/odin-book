import { useEffect, useId, useState, type ReactElement } from "react";
import { Loader2, Search } from "lucide-react";
import { ErrorState } from "../../../components/ui/ErrorState";
import { useResolvedTheme } from "../../../shared/lib/theme";

/** The parts of a Giphy GIF object the composer uses. */
export interface GiphyGif {
  id: string;
  title: string;
  images: {
    downsized_medium?: { url: string; width: number | string; height: number | string };
    fixed_height_small?: { url: string; width: number | string; height: number | string };
    original: { url: string; width: number | string; height: number | string };
  };
}

export interface PickedGif {
  url: string;
  previewUrl: string;
  alt: string;
  width?: number;
  height?: number;
}

interface GiphyLike {
  trending: (args: { limit: number; rating?: string }) => Promise<{ data: unknown[] }>;
  search: (term: string, args: { limit: number; rating?: string }) => Promise<{ data: unknown[] }>;
}

const toInt = (value: number | string | undefined): number | undefined => {
  const n = typeof value === "string" ? Number.parseInt(value, 10) : value;
  return n && Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
};

/** A size that's light enough for feeds (`downsized_medium`, ≤5 MB) rather than the original. */
const pickGif = (gif: GiphyGif): PickedGif => {
  const rendition = gif.images.downsized_medium?.url ? gif.images.downsized_medium : gif.images.original;
  return {
    url: rendition.url,
    previewUrl: gif.images.fixed_height_small?.url ?? rendition.url,
    alt: gif.title?.trim() || "GIF",
    width: toInt(rendition.width),
    height: toInt(rendition.height),
  };
};

interface GifPickerProps {
  onPick: (gif: PickedGif) => void;
}

/** Giphy search grid. The client is code-split and loaded on first open. */
export const GifPicker = ({ onPick }: GifPickerProps) => {
  const [client, setClient] = useState<GiphyLike | null>(null);
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<GiphyGif[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const inputId = useId();

  useEffect(() => {
    let cancelled = false;
    import("../../../shared/lib/giphyClient")
      .then(({ giphyClient }) => {
        if (!cancelled) setClient(giphyClient as unknown as GiphyLike);
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    if (!client) return undefined;
    let cancelled = false;
    const id = window.setTimeout(() => {
      setStatus("loading");
      const query = term.trim();
      (query ? client.search(query, { limit: 12, rating: "pg-13" }) : client.trending({ limit: 12, rating: "pg-13" }))
        .then((result) => {
          if (cancelled) return;
          setResults(result.data as GiphyGif[]);
          setStatus("ready");
        })
        .catch(() => {
          if (!cancelled) setStatus("error");
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [client, term, attempt]);

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <label htmlFor={inputId} className="sr-only">
          Search GIFs
        </label>
        <Search
          size={16}
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
        />
        <input
          id={inputId}
          type="search"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Search GIFs"
          autoComplete="off"
          className="field h-10 rounded-full pl-9"
          // The picker was just opened by the user: focus moves into it like a dialog.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
        />
      </div>
      {status === "error" ? (
        <ErrorState compact title="Couldn't load GIFs." onRetry={() => setAttempt((n) => n + 1)} />
      ) : (
        <div className="relative min-h-[120px]" aria-busy={status === "loading"}>
          {status === "loading" && results.length === 0 && (
            <div className="flex justify-center py-8 text-muted">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <span className="sr-only">Loading GIFs…</span>
            </div>
          )}
          {status === "ready" && results.length === 0 && (
            <p className="py-8 text-center text-sm text-muted">No GIFs found.</p>
          )}
          <ul className="grid grid-cols-3 gap-1.5">
            {results.map((gif) => {
              const picked = pickGif(gif);
              return (
                <li key={gif.id}>
                  <button
                    type="button"
                    onClick={() => onPick(picked)}
                    className="block aspect-square w-full overflow-hidden rounded-lg bg-surface"
                    aria-label={`Choose GIF: ${picked.alt}`}
                  >
                    <img src={picked.previewUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="text-right text-[11px] text-muted">Powered by GIPHY</p>
    </div>
  );
};

type EmojiPickerComponent = (props: {
  data: unknown;
  onEmojiSelect: (emoji: { native: string }) => void;
  theme?: string;
  set?: string;
  emojiButtonColors?: string[];
  emojiSize?: number;
  perLine?: number;
  previewPosition?: string;
  skinTonePosition?: string;
  maxFrequentRows?: number;
  navPosition?: string;
  autoFocus?: boolean;
}) => ReactElement;

/** emoji-mart, code-split and loaded on first open. */
export const EmojiPicker = ({ onPick }: { onPick: (emoji: string) => void }) => {
  const [loaded, setLoaded] = useState<{ Picker: EmojiPickerComponent; data: unknown } | null>(null);
  const [failed, setFailed] = useState(false);
  const theme = useResolvedTheme();

  useEffect(() => {
    let cancelled = false;
    Promise.all([import("@emoji-mart/react"), import("@emoji-mart/data")])
      .then(([pickerModule, dataModule]) => {
        if (!cancelled) setLoaded({ Picker: pickerModule.default as EmojiPickerComponent, data: dataModule.default });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) return <ErrorState compact title="Couldn't load emoji." />;
  if (!loaded) {
    return (
      <div className="flex h-[120px] w-[300px] items-center justify-center text-muted">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
        <span className="sr-only">Loading emoji…</span>
      </div>
    );
  }
  const { Picker, data } = loaded;
  return (
    <Picker
      data={data}
      onEmojiSelect={(emoji) => onPick(emoji.native)}
      theme={theme}
      set="native"
      emojiButtonColors={["rgba(245, 184, 61, 0.25)"]}
      emojiSize={20}
      perLine={8}
      previewPosition="none"
      skinTonePosition="search"
      maxFrequentRows={2}
      navPosition="bottom"
      // The picker was just opened by the user: focus moves into it like a dialog.
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
    />
  );
};
