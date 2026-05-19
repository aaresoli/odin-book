import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authenticatedFetch } from "../shared/api/authenticatedFetch";
import { queryKeys } from "../shared/api/queryKeys";
import useAuth from "../features/auth/context/useAuth";
import { setPostAcrossInfiniteData } from "../shared/lib/postCache";
import type { Post } from "../shared/types";

type InteractionType = "likes" | "reposts" | "bookmarks";

const interactionToCountKey: Record<InteractionType, keyof Post["_count"]> = {
  likes: "likes",
  reposts: "reposts",
  bookmarks: "bookmarks",
};

interface InteractionVariables {
  postId: string;
  interactionType: InteractionType;
  parentPostId?: string;
  handler?: string;
  isParentPost?: boolean;
}

const useInteractionMutation = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: ({ postId, interactionType }: InteractionVariables) =>
      authenticatedFetch(`/api/post/${postId}/${interactionType}`, { method: "POST" }),
    onMutate: async ({ postId, interactionType }) => {
      if (!user) return undefined;
      await queryClient.cancelQueries({ queryKey: queryKeys.posts.all });
      const previousPostDetail = queryClient.getQueryData<Post>(queryKeys.posts.detail(postId));

      const updater = (post: Post): Post => {
        const currentItems = post[interactionType] ?? [];
        const alreadyActive = currentItems.some((item) => item.userId === user.id);
        const countKey = interactionToCountKey[interactionType];
        const nextCount = alreadyActive
          ? Math.max(0, (post._count[countKey] || 0) - 1)
          : (post._count[countKey] || 0) + 1;

        return {
          ...post,
          [interactionType]: alreadyActive
            ? currentItems.filter((item) => item.userId !== user.id)
            : [...currentItems, { userId: user.id }],
          _count: {
            ...post._count,
            [countKey]: nextCount,
          },
        } as Post;
      };

      setPostAcrossInfiniteData(queryClient, { queryKey: queryKeys.posts.all }, postId, updater);
      queryClient.setQueryData<Post>(queryKeys.posts.detail(postId), (old) =>
        old ? updater(old) : old,
      );

      return { previousPostDetail };
    },
    onError: (_err, variables, context) => {
      if (context?.previousPostDetail) {
        queryClient.setQueryData(
          queryKeys.posts.detail(variables.postId),
          context.previousPostDetail,
        );
      }
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.posts.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.posts.detail(variables.postId) });
      if (variables.parentPostId) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.posts.replies(variables.parentPostId),
        });
      }
      if (variables.handler) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.posts.user(variables.handler),
        });
      }
    },
  });
};

export default useInteractionMutation;
