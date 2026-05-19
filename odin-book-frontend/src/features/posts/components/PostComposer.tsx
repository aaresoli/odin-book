import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ImageIcon, Loader2, Save, Smile, X } from "lucide-react";
import AvatarIcon from "../../../components/Avatar";
import GifIcon from "../../../components/GifIcon";
import useAuth from "../../auth/context/useAuth";
import useCreatePostMutation from "../hooks/useCreatePostMutation";
import { uploadFilesToCloudinary } from "../../../shared/api/uploadsApi";
import type { MediaItem, Post } from "../../../shared/types";
import { useDrafts } from "../../../hooks/useDrafts";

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
  backgroundImageFn?: () => string;
}) => JSX.Element;

interface GiphyImage {
  id: string;
  title: string;
  images: {
    original: { url: string };
    fixed_height_small: { url: string };
  };
}

interface SelectedMedia {
  file: File;
  preview: string;
  type: "VIDEO" | "IMAGE";
}

export interface PostComposerProps {
  parentId?: string | null;
  quotedPost?: Post | null;
  placeholderText?: string;
  showAvatar?: boolean;
  containerClassName?: string;
  onSuccess?: (post: Post) => void | Promise<void>;
  onQuotedPostClear?: () => void;
  initialContent?: string;
}

const MAX_CHARS = 300;

const PostComposer = ({
  parentId,
  quotedPost,
  placeholderText = "What is happening?!",
  showAvatar = true,
  containerClassName = "flex p-4 border-b border-white/10 gap-3 text-xl",
  onSuccess,
  onQuotedPostClear,
  initialContent = "",
}: PostComposerProps) => {
  const [postContent, setPostContent] = useState(initialContent);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showGifPicker, setShowGifPicker] = useState(false);
  const [EmojiPicker, setEmojiPicker] = useState<EmojiPickerComponent | null>(null);
  const [emojiData, setEmojiData] = useState<unknown>(null);
  const [selectedMedia, setSelectedMedia] = useState<SelectedMedia[]>([]);
  const [selectedGif, setSelectedGif] = useState<GiphyImage | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [gifResults, setGifResults] = useState<GiphyImage[]>([]);
  const [giphyClient, setGiphyClient] = useState<{
    trending: (args: { limit: number }) => Promise<{ data: GiphyImage[] }>;
    search: (
      term: string,
      args: { limit: number },
    ) => Promise<{ data: GiphyImage[] }>;
  } | null>(null);

  const { user } = useAuth();
  const { saveDraft } = useDrafts();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const clearSelectedMedia = useCallback(() => {
    setSelectedMedia((current) => {
      current.forEach((media) => URL.revokeObjectURL(media.preview));
      return [];
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const createPostMutation = useCreatePostMutation({
    parentId,
    onSuccess: async (post) => {
      setPostContent("");
      setSelectedGif(null);
      setSearchTerm("");
      clearSelectedMedia();
      onQuotedPostClear?.();
      if (onSuccess) await onSuccess(post);
    },
  });

  useEffect(() => {
    return () => {
      selectedMedia.forEach((media) => URL.revokeObjectURL(media.preview));
    };
  }, [selectedMedia]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
    }
  }, [postContent]);

  useEffect(() => {
    if (!showGifPicker) return;
    let cancelled = false;
    void (async () => {
      const { giphyClient: loadedClient } = await import(
        "../../../shared/lib/giphyClient"
      );
      if (!cancelled) setGiphyClient(loadedClient as never);
    })();
    return () => {
      cancelled = true;
    };
  }, [showGifPicker]);

  useEffect(() => {
    if (!showEmojiPicker || (EmojiPicker && emojiData)) return;
    let cancelled = false;
    void (async () => {
      const [pickerModule, dataModule] = await Promise.all([
        import("@emoji-mart/react"),
        import("@emoji-mart/data"),
      ]);
      if (cancelled) return;
      setEmojiPicker(() => pickerModule.default as EmojiPickerComponent);
      setEmojiData(dataModule.default);
    })();
    return () => {
      cancelled = true;
    };
  }, [EmojiPicker, emojiData, showEmojiPicker]);

  const handleImageSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []).slice(0, 4);
    if (files.length === 0) return;
    clearSelectedMedia();
    setSelectedMedia(
      files.map((file) => ({
        file,
        preview: URL.createObjectURL(file),
        type: file.type.startsWith("video/") ? "VIDEO" : "IMAGE",
      })),
    );
    setSelectedGif(null);
  };

  const searchGifs = useCallback(
    async (term: string) => {
      if (!giphyClient) return;
      try {
        const result =
          term === "trending"
            ? await giphyClient.trending({ limit: 9 })
            : await giphyClient.search(term, { limit: 9 });
        setGifResults(result.data);
      } catch (error) {
        console.error("Error searching GIFs:", error);
      }
    },
    [giphyClient],
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (!giphyClient) return;
      if (searchTerm) searchGifs(searchTerm);
      else if (showGifPicker) searchGifs("trending");
    }, 300);
    return () => window.clearTimeout(id);
  }, [giphyClient, searchGifs, searchTerm, showGifPicker]);

  const addEmoji = (emoji: { native: string }) => {
    if ((postContent + emoji.native).length > MAX_CHARS) return;
    setPostContent((prev) => prev + emoji.native);
    setShowEmojiPicker(false);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const uploadedMedia =
        selectedMedia.length > 0
          ? await uploadFilesToCloudinary(selectedMedia.map((m) => m.file))
          : ([] as MediaItem[]);

      if (selectedGif) {
        uploadedMedia.push({
          url: selectedGif.images.original.url,
          type: "GIF",
          urlPublicId: null,
        });
      }

      await createPostMutation.mutateAsync({
        content: postContent,
        parentId: parentId ?? null,
        quotedPostId: quotedPost?.id ?? null,
        media: uploadedMedia,
      });
    } catch (error) {
      console.error("Error submitting post", error);
    }
  };

  const handleSaveDraft = () => {
    const id = saveDraft(postContent);
    if (id) setPostContent("");
  };

  const isSubmitDisabled = useMemo(
    () =>
      createPostMutation.isPending ||
      (postContent.trim() === "" &&
        selectedMedia.length === 0 &&
        !selectedGif &&
        !quotedPost),
    [
      createPostMutation.isPending,
      postContent,
      quotedPost,
      selectedGif,
      selectedMedia.length,
    ],
  );

  return (
    <section className={containerClassName}>
      {showAvatar && (
        <div className="shrink-0">
          {user?.avatar ? (
            <img
              src={user.avatar}
              className="h-11 w-11 rounded-full object-cover"
              alt={`${user.username}'s avatar`}
            />
          ) : (
            <AvatarIcon size={44} />
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="relative flex w-full flex-col">
        <textarea
          ref={textareaRef}
          aria-label="Post content"
          className="min-h-[64px] w-full resize-none overflow-hidden bg-transparent text-xl text-white outline-none placeholder:text-gray-secondary"
          rows={2}
          placeholder={placeholderText}
          value={postContent}
          disabled={createPostMutation.isPending}
          onChange={(event) => {
            if (
              event.target.value.length <= MAX_CHARS ||
              event.target.value.length < postContent.length
            ) {
              setPostContent(event.target.value);
            }
          }}
        />

        {selectedMedia.length > 0 && (
          <div
            className={`relative mt-2 grid gap-2 ${
              selectedMedia.length > 1 ? "grid-cols-2" : "grid-cols-1"
            }`}
          >
            {selectedMedia.map((media, index) => (
              <div key={media.preview} className="relative">
                {media.type === "VIDEO" ? (
                  <video
                    src={media.preview}
                    className="max-h-[50vh] w-full rounded-2xl object-cover"
                    controls
                  />
                ) : (
                  <img
                    src={media.preview}
                    alt={`Selected media ${index + 1}`}
                    className="max-h-[50vh] w-full rounded-2xl object-cover"
                  />
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={clearSelectedMedia}
              aria-label="Remove selected media"
              className="absolute left-2 top-2 rounded-full bg-black/70 p-1 text-white"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {selectedGif && (
          <div className="relative mb-2 mt-2">
            <img
              src={selectedGif.images.original.url}
              alt={selectedGif.title}
              className="h-auto max-w-full rounded-2xl"
            />
            <button
              type="button"
              onClick={() => setSelectedGif(null)}
              aria-label="Remove GIF"
              className="absolute left-2 top-2 rounded-full bg-black/70 p-1 text-white"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {quotedPost && (
          <div className="relative mt-3 rounded-2xl border border-white/15 p-3">
            <button
              type="button"
              onClick={onQuotedPostClear}
              aria-label="Remove quoted post"
              className="absolute right-2 top-2 rounded-full p-1 text-gray-secondary hover:bg-white/10"
            >
              <X size={16} />
            </button>
            <div className="text-xs uppercase tracking-wide text-gray-secondary">
              Quoting
            </div>
            <div className="mt-1 flex items-center gap-2 text-sm">
              <span className="font-semibold text-white">
                {quotedPost.author.username}
              </span>
              <span className="text-gray-secondary">
                @{quotedPost.author.handler}
              </span>
            </div>
            {quotedPost.content && (
              <p className="mt-2 break-words text-sm text-white">
                {quotedPost.content}
              </p>
            )}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
          <div className="flex items-center gap-3">
            <label
              htmlFor="image-upload"
              className="cursor-pointer rounded-full p-1.5 text-btn-blue hover:bg-blue-hover"
              aria-label="Add media"
            >
              <ImageIcon size={18} />
            </label>
            <input
              id="image-upload"
              type="file"
              multiple
              ref={fileInputRef}
              onChange={handleImageSelect}
              accept="image/*,video/*"
              className="hidden"
            />
            <button
              type="button"
              aria-label="Pick a GIF"
              className="rounded-full p-1.5 text-btn-blue hover:bg-blue-hover"
              onClick={() => {
                setShowGifPicker(!showGifPicker);
                setShowEmojiPicker(false);
              }}
            >
              <GifIcon size={18} />
            </button>
            <button
              type="button"
              aria-label="Add emoji"
              className="rounded-full p-1.5 text-btn-blue hover:bg-blue-hover"
              onClick={() => {
                setShowEmojiPicker(!showEmojiPicker);
                setShowGifPicker(false);
              }}
            >
              <Smile size={18} />
            </button>
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={!postContent.trim()}
              aria-label="Save draft"
              className="rounded-full p-1.5 text-btn-blue hover:bg-blue-hover disabled:opacity-40"
            >
              <Save size={18} />
            </button>
          </div>

          <div className="flex items-center gap-3">
            {postContent.length > 0 && (
              <span className="text-sm text-btn-blue">
                {postContent.length}/{MAX_CHARS}
              </span>
            )}
            <button type="submit" className="x-btn-primary" disabled={isSubmitDisabled}>
              {createPostMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Posting
                </>
              ) : (
                "Post"
              )}
            </button>
          </div>
        </div>

        {showEmojiPicker && EmojiPicker && emojiData ? (
          <div className="absolute left-12 top-full z-10 mt-2">
            <EmojiPicker
              data={emojiData}
              onEmojiSelect={addEmoji}
              theme="dark"
              set="x"
              emojiButtonColors={["#1D9BF0"]}
              emojiSize={20}
              perLine={8}
              previewPosition="none"
              skinTonePosition="search"
              maxFrequentRows={4}
              navPosition="bottom"
              backgroundImageFn={() => "none"}
            />
          </div>
        ) : null}

        {showGifPicker && (
          <div className="absolute left-8 top-full z-10 mt-2 w-full max-w-md rounded-2xl border border-white/10 bg-black p-4">
            <input
              type="text"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search GIFs"
              aria-label="Search GIFs"
              className="mb-3 w-full rounded-lg bg-white/5 p-2 text-sm text-white outline-none placeholder:text-gray-secondary"
            />
            <div className="grid grid-cols-3 gap-2">
              {!giphyClient && (
                <div className="col-span-3 flex items-center justify-center py-6 text-sm text-gray-secondary">
                  Loading GIF picker...
                </div>
              )}
              {gifResults.map((gif) => (
                <button
                  type="button"
                  key={gif.id}
                  onClick={() => {
                    setSelectedGif(gif);
                    setShowGifPicker(false);
                    setSearchTerm("");
                    clearSelectedMedia();
                  }}
                >
                  <img
                    src={gif.images.fixed_height_small.url}
                    alt={gif.title}
                    className="h-auto w-full rounded"
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {createPostMutation.error && (
          <span className="mt-2 text-sm text-red-500">
            {createPostMutation.error.message || "Unknown error"}
          </span>
        )}
      </form>
    </section>
  );
};

export default PostComposer;
