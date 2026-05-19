import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import useAuth from "../../auth/context/useAuth";
import { authenticatedFetch } from "../../../shared/api/authenticatedFetch";
import { queryKeys } from "../../../shared/api/queryKeys";
import type { PublicUser } from "../../../shared/types";

interface FollowVariables {
  userId: string;
  handler: string;
}

interface UsersListData {
  users?: PublicUser[];
}

const useFollowMutation = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: ({ userId }: FollowVariables) =>
      authenticatedFetch<{ following: boolean }>(`/api/user/${userId}/follow`, {
        method: "POST",
      }),
    onMutate: async ({ userId }) => {
      if (!user) return undefined;
      await queryClient.cancelQueries({ queryKey: queryKeys.users.all });

      const updater = (data: UsersListData | PublicUser[] | undefined) => {
        if (!data) return data;
        const list = Array.isArray(data) ? data : data.users;
        if (!list) return data;
        const nextList = list.map((entry) => {
          if (entry.id !== userId) return entry;
          const followers = entry.followers ?? [];
          const alreadyFollowing = followers.some(
            (follower) => follower.followerId === user.id,
          );
          return {
            ...entry,
            followers: alreadyFollowing
              ? followers.filter((follower) => follower.followerId !== user.id)
              : [...followers, { followerId: user.id }],
            _count: {
              ...(entry._count || { followers: 0, following: 0 }),
              followers: Math.max(
                0,
                (entry._count?.followers || 0) + (alreadyFollowing ? -1 : 1),
              ),
            },
          } as PublicUser;
        });
        return Array.isArray(data) ? nextList : { ...data, users: nextList };
      };

      queryClient.setQueriesData(
        { queryKey: queryKeys.users.all },
        updater as never,
      );
      queryClient.setQueriesData(
        { queryKey: ["suggestedUsers"] },
        updater as never,
      );
      return undefined;
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not update follow");
    },
    onSettled: (data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      queryClient.invalidateQueries({ queryKey: ["suggestedUsers"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.posts.all });
      if (variables.handler) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.posts.user(variables.handler),
        });
        queryClient.invalidateQueries({
          queryKey: queryKeys.users.followers(variables.handler),
        });
        queryClient.invalidateQueries({
          queryKey: queryKeys.users.following(variables.handler),
        });
      }
      if (user?.handler) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.posts.user(user.handler),
        });
      }
      if (data?.following) {
        toast.success(`Following @${variables.handler}`);
      } else if (data && data.following === false) {
        toast(`Unfollowed @${variables.handler}`);
      }
    },
  });
};

export default useFollowMutation;
