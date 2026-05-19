import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { editPost } from "../features/posts/api/postsApi";
import { queryKeys } from "../shared/api/queryKeys";
import useAuth from "../features/auth/context/useAuth";
import { setPostAcrossInfiniteData } from "../shared/lib/postCache";
import type { Post } from "../shared/types";

interface EditArgs {
  postId: string;
  content: string;
  parentPostId?: string;
  handler?: string;
}

const usePostEdit = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: ({ postId, content }: EditArgs) => editPost(postId, content),
    onMutate: async ({ postId, content, parentPostId, handler }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.posts.all });

      const patchPost = (post: Post) =>
        post.id === postId ? { ...post, content } : post;

      setPostAcrossInfiniteData(
        queryClient,
        { queryKey: queryKeys.posts.all },
        postId,
        patchPost,
      );

      if (parentPostId) {
        setPostAcrossInfiniteData(
          queryClient,
          { queryKey: queryKeys.posts.replies(parentPostId) },
          postId,
          patchPost,
        );
      }

      if (handler) {
        setPostAcrossInfiniteData(
          queryClient,
          { queryKey: queryKeys.posts.user(handler) },
          postId,
          patchPost,
        );
      }

      const previousDetail = queryClient.getQueryData<Post>(
        queryKeys.posts.detail(postId),
      );
      if (previousDetail) {
        queryClient.setQueryData(queryKeys.posts.detail(postId), {
          ...previousDetail,
          content,
        });
      }

      return { previousDetail };
    },
    onSuccess: () => {
      if (user) toast.success("Post updated");
    },
    onError: (error: Error, variables, context) => {
      if (context?.previousDetail) {
        queryClient.setQueryData(
          queryKeys.posts.detail(variables.postId),
          context.previousDetail,
        );
      }
      toast.error(error.message || "Could not update post");
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.posts.all });
      queryClient.invalidateQueries({
        queryKey: queryKeys.posts.detail(variables.postId),
      });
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

export default usePostEdit;
