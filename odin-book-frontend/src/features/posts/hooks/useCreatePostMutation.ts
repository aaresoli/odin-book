import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createPost } from "../api/postsApi";
import { queryKeys } from "../../../shared/api/queryKeys";
import { prependPostToFeed } from "../../../shared/lib/postCache";
import type { CreatePostInput, Post } from "../../../shared/types";

interface UseCreatePostOptions {
  parentId?: string | null;
  onSuccess?: (post: Post) => void | Promise<void>;
}

const useCreatePostMutation = ({
  parentId,
  onSuccess,
}: UseCreatePostOptions = {}) => {
  const queryClient = useQueryClient();

  return useMutation<Post, Error, CreatePostInput>({
    mutationFn: createPost,
    onSuccess: async (post) => {
      if (parentId) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.posts.replies(parentId),
        });
        await queryClient.invalidateQueries({
          queryKey: queryKeys.posts.detail(parentId),
        });
      } else {
        prependPostToFeed(queryClient, queryKeys.posts.feed("for-you"), post);
        prependPostToFeed(queryClient, queryKeys.posts.feed("following"), post);
        await queryClient.invalidateQueries({ queryKey: queryKeys.posts.all });
      }
      if (onSuccess) await onSuccess(post);
    },
    onError: (error) => {
      toast.error(error.message || "Could not post");
    },
  });
};

export default useCreatePostMutation;
