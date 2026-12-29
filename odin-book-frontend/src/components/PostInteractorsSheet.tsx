import { useMemo } from "react";
import { Modal } from "./ui/Modal";
import { ErrorState } from "./ui/ErrorState";
import { Button } from "./ui/Button";
import Spinner from "./Spinner";
import UserList from "./UserList";
import { usePostInteractorsQuery } from "../features/social/hooks/useUsersQuery";

interface PostInteractorsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  postId: string;
  /** "Who bookmarked" was removed for privacy (D9). */
  type: "likes" | "reposts";
}

const titleMap: Record<PostInteractorsSheetProps["type"], string> = {
  likes: "Liked by",
  reposts: "Reposted by",
};

const PostInteractorsSheet = ({ open, onOpenChange, postId, type }: PostInteractorsSheetProps) => {
  const query = usePostInteractorsQuery(postId, type, open);
  const users = useMemo(() => query.data?.pages.flatMap((page) => page.users) ?? [], [query.data]);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={titleMap[type]} maxWidth="sm:max-w-md">
      <div className="-mx-4 mt-2 min-h-[120px] sm:-mx-5">
        {query.isPending ? (
          <Spinner className="py-10" />
        ) : query.isError && !query.data ? (
          <ErrorState
            compact
            title="Couldn't load this list."
            onRetry={() => void query.refetch()}
            retrying={query.isRefetching}
          />
        ) : (
          <>
            <UserList users={users} emptyText={type === "likes" ? "No likes yet" : "No reposts yet"} />
            {query.isFetchNextPageError && (
              <ErrorState
                compact
                title="Couldn't load more."
                onRetry={() => void query.fetchNextPage()}
                retrying={query.isFetchingNextPage}
              />
            )}
            {query.hasNextPage && !query.isFetchNextPageError && (
              <div className="flex justify-center py-3">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void query.fetchNextPage()}
                  loading={query.isFetchingNextPage}
                >
                  Show more
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};

export default PostInteractorsSheet;
