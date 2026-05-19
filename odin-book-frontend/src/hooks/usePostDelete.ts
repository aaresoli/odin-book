import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authenticatedFetch } from "../shared/api/authenticatedFetch";
import { queryKeys } from "../shared/api/queryKeys";
import useAuth from "../features/auth/context/useAuth";
import { removePostAcrossInfiniteData } from "../shared/lib/postCache";
import type { Post } from "../shared/types";

interface DeleteArgs {
  postId: string;
  authorId: string;
  parentPostId?: string;
  handler?: string;
}

const usePostDelete = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: ({ postId, authorId }: DeleteArgs) => {
      if (!user || authorId !== user.id) return Promise.resolve();
      return authenticatedFetch(`/api/post/${postId}/delete`, { method: "DELETE" });
    },
    onMutate: async ({ postId, parentPostId, handler }: DeleteArgs) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.posts.all });
      if (parentPostId) {
        await queryClient.cancelQueries({
          queryKey: queryKeys.posts.replies(parentPostId),
        });
      }
      const previousPostDetail = queryClient.getQueryData<Post>(
        queryKeys.posts.detail(postId),
      );

      removePostAcrossInfiniteData(queryClient, { queryKey: queryKeys.posts.all }, postId);
      if (parentPostId) {
        removePostAcrossInfiniteData(
          queryClient,
          { queryKey: queryKeys.posts.replies(parentPostId) },
          postId,
        );
      }
      if (handler) {
        removePostAcrossInfiniteData(
          queryClient,
          { queryKey: queryKeys.posts.user(handler) },
          postId,
        );
      }
      queryClient.removeQueries({ queryKey: queryKeys.posts.detail(postId) });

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

export default usePostDelete;
