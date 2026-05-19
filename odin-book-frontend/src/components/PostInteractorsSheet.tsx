import { useMemo } from "react";
import { Loader2 } from "lucide-react";
import { Modal } from "./ui/Modal";
import UserList from "./UserList";
import { usePostInteractorsQuery } from "../features/social/hooks/useUsersQuery";

interface PostInteractorsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  postId: string;
  type: "likes" | "reposts" | "bookmarks";
}

const titleMap: Record<PostInteractorsSheetProps["type"], string> = {
  likes: "Liked by",
  reposts: "Reposted by",
  bookmarks: "Bookmarked by",
};

const PostInteractorsSheet = ({
  open,
  onOpenChange,
  postId,
  type,
}: PostInteractorsSheetProps) => {
  const query = usePostInteractorsQuery(postId, type, open);
  const users = useMemo(
    () => query.data?.pages.flatMap((page) => page.users) ?? [],
    [query.data],
  );

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={titleMap[type]}
      maxWidth="max-w-md"
    >
      <div className="mt-4 max-h-[60vh] overflow-y-auto">
        {query.isLoading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-gray-secondary" />
          </div>
        ) : (
          <>
            <UserList users={users} emptyText="No one here yet" />
            {query.hasNextPage && (
              <button
                type="button"
                onClick={() => query.fetchNextPage()}
                className="x-btn-secondary mx-auto my-4 flex"
                disabled={query.isFetchingNextPage}
              >
                {query.isFetchingNextPage ? "Loading..." : "Load more"}
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};

export default PostInteractorsSheet;
