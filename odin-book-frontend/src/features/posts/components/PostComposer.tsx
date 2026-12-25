import { useCallback, useEffect, useRef, useState } from "react";
import { ImageIcon, Loader2, Save, Smile, X } from "lucide-react";
import AvatarIcon from "../../../components/Avatar";
import GifIcon from "../../../components/GifIcon";
import useAuth from "../../auth/context/useAuth";
import useCreatePostMutation from "../hooks/useCreatePostMutation";
import { uploadFilesToCloudinary } from "../../../shared/api/uploadsApi";
import type { MediaItem, Post } from "../../../shared/types";
import { useDrafts } from "../../../hooks/useDrafts";
import type {
  EmojiClickData,
  EmojiStyle,
  SkinTonePickerLocation,
  Theme,
} from "emoji-picker-react";

type EmojiPickerComponent = typeof import("emoji-picker-react").default;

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
  const [selectedMedia, setSelectedMedia] = useState<SelectedMedia[]>([]);
  const [selectedGif, setSelectedGif] = useState<GiphyImage | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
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
  const submissionInFlightRef = useRef(false);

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
    if (!showEmojiPicker || EmojiPicker) return;
    let cancelled = false;
    void (async () => {
      const pickerModule = await import("emoji-picker-react");
      if (cancelled) return;
      setEmojiPicker(() => pickerModule.default);
    })();
    return () => {
      cancelled = true;
    };
  }, [EmojiPicker, showEmojiPicker]);

  const handleImageSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (submissionInFlightRef.current) {
      event.target.value = "";
      return;
    }
    const selectedFiles = Array.from(event.target.files || []);
    if (selectedFiles.length > 4) {
      setSubmissionError("Choose up to four images or videos.");
      event.target.value = "";
      return;
    }
    const files = selectedFiles.filter(
      (file) => file.type.startsWith("image/") || file.type.startsWith("video/"),
    );
    if (files.length !== selectedFiles.length) {
      setSubmissionError("Choose image or video files only.");
      event.target.value = "";
      return;
    }
    if (files.length === 0) return;
    setSubmissionError(null);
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

  const addEmoji = (emoji: EmojiClickData) => {
    if (submissionInFlightRef.current) return;
    if ((postContent + emoji.emoji).length > MAX_CHARS) return;
    setPostContent((prev) => prev + emoji.emoji);
    setShowEmojiPicker(false);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submissionInFlightRef.current || isSubmitDisabled) return;
    submissionInFlightRef.current = true;
    setIsSubmitting(true);
    setSubmissionError(null);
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
      setSubmissionError(
        error instanceof Error ? error.message : "Could not publish the post. Try again.",
      );
    } finally {
      submissionInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSaveDraft = () => {
    const id = saveDraft(postContent);
    if (id) setPostContent("");
  };

  const isSubmitDisabled =
    isSubmitting ||
    createPostMutation.isPending ||
    (postContent.trim() === "" &&
      selectedMedia.length === 0 &&
      !selectedGif &&
      !quotedPost);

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
          disabled={isSubmitting}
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
              disabled={isSubmitting}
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
              disabled={isSubmitting}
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
              disabled={isSubmitting}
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
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isSubmitting}
              className="rounded-full p-1.5 text-btn-blue hover:bg-blue-hover disabled:opacity-40"
              aria-label="Add media"
            >
              <ImageIcon size={18} />
            </button>
            <input
              type="file"
              multiple
              ref={fileInputRef}
              onChange={handleImageSelect}
              accept="image/*,video/*"
              aria-label="Upload images or videos"
              className="hidden"
            />
            <button
              type="button"
              aria-label="Pick a GIF"
              disabled={isSubmitting}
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
              disabled={isSubmitting}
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
              disabled={!postContent.trim() || isSubmitting}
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
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {createPostMutation.isPending ? "Posting" : "Uploading"}
                </>
              ) : (
                "Post"
              )}
            </button>
          </div>
        </div>

        {showEmojiPicker && EmojiPicker ? (
          <div className="absolute left-12 top-full z-10 mt-2">
            <EmojiPicker
              onEmojiClick={addEmoji}
              theme={"dark" as Theme}
              emojiStyle={"native" as EmojiStyle}
              width={320}
              height={360}
              previewConfig={{ showPreview: false }}
              skinTonePickerLocation={"SEARCH" as SkinTonePickerLocation}
              lazyLoadEmojis
            />
          </div>
        ) : null}

        {showGifPicker && (
          <div className="absolute left-8 top-full z-10 mt-2 w-full max-w-md rounded-2xl border border-white/10 bg-black p-4">
            <input
              type="text"
              value={searchTerm}
              disabled={isSubmitting}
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
                  disabled={isSubmitting}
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

        {(submissionError || createPostMutation.error) && (
          <p role="alert" className="mt-2 text-sm text-red-400">
            {submissionError || createPostMutation.error?.message || "Could not publish the post"}
          </p>
        )}
      </form>
    </section>
  );
};

export default PostComposer;
