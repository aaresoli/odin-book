import { Navigate, useParams } from "react-router-dom";
import { ArrowLeft, Hash } from "lucide-react";
import { hashtagSchema } from "@shared/schemas/common";
import useTitle from "../hooks/useTitle";
import useGoBack from "../hooks/useGoBack";
import { useHashtagPosts } from "../features/posts/hooks/usePosts";
import PostList from "../features/posts/components/PostList";
import { EmptyState } from "../components/ui/EmptyState";
import { IconButton } from "../components/ui/IconButton";
import { normalizeTag } from "../shared/api/queryKeys";

/** Posts (and replies) with an exact hashtag. URLs use the bare lowercase tag (`/tag/webdev`). */
export default function HashtagFeed() {
  const { tag: rawTag = "" } = useParams<{ tag: string }>();
  const goBack = useGoBack("/explore");
  const parsed = hashtagSchema.safeParse(rawTag);
  const tag = parsed.success ? parsed.data : normalizeTag(rawTag);
  const query = useHashtagPosts(parsed.success ? tag : "");
  useTitle(`#${tag}`);

  if (parsed.success && rawTag !== tag) return <Navigate to={`/tag/${encodeURIComponent(tag)}`} replace />;

  return (
    <div>
      <div className="sticky top-0 z-10 flex h-[53px] items-center gap-6 border-b border-border bg-black/80 px-2 backdrop-blur-md">
        <IconButton label="Back" icon={<ArrowLeft size={20} />} onClick={goBack} />
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold leading-tight text-fg">#{tag}</h1>
          <p className="text-[13px] leading-tight text-muted">Hashtag</p>
        </div>
      </div>
      {parsed.success ? (
        <PostList
          query={query}
          empty={
            <EmptyState
              icon={<Hash size={26} />}
              title={`No posts with #${tag} yet`}
              description="Use the hashtag in a post and it will show up here."
            />
          }
          endText={`That's everything tagged #${tag}`}
          errorTitle="Couldn't load this hashtag."
        />
      ) : (
        <EmptyState
          icon={<Hash size={26} />}
          title="That isn't a valid hashtag"
          description="Hashtags use letters, numbers and underscores, with at least one letter."
        />
      )}
    </div>
  );
}
