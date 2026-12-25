import { useQueryClient } from "@tanstack/react-query";
import { useSessionMutation } from "../../../shared/api/useSessionMutation";
import { toast } from "@/shared/lib/toast";
import type { FollowStateResponse, ProfileUser } from "@shared/types";
import useAuth from "../../auth/context/useAuth";
import { getErrorMessage } from "../../../shared/api/ApiError";
import { queryKeys } from "../../../shared/api/queryKeys";
import { setFollowing } from "../api/usersApi";
import { cancelUserQueries, patchUserEverywhere } from "../lib/userCache";

export interface FollowVariables {
  userId: string;
  handler: string;
  /** Desired state: `true` follows (`PUT`), `false` unfollows (`DELETE`). */
  follow: boolean;
}

/**
 * Follow/unfollow with an optimistic update of every cache that shows the user (profile header,
 * every profile tab, search, suggestions, follower lists — FE-03) and of the viewer's own
 * "Following" count. Pass `scopeUserId` to run requests for that user one at a time (mutation
 * scope), so fast double clicks can't race; the last one wins.
 */
const useFollowMutation = (scopeUserId?: string) => {
  const queryClient = useQueryClient();
  const { user: me } = useAuth();

  const patchOwnFollowingCount = (delta: number) => {
    if (!me) return;
    queryClient.setQueryData<ProfileUser>(queryKeys.users.profile(me.handler), (profile) =>
      profile
        ? { ...profile, _count: { ...profile._count, following: Math.max(0, profile._count.following + delta) } }
        : profile,
    );
  };

  return useSessionMutation<FollowStateResponse, Error, FollowVariables>({
    mutationKey: ["follow"],
    scope: scopeUserId ? { id: `follow:${scopeUserId}` } : undefined,
    mutationFn: ({ userId, follow }) => setFollowing(userId, follow),
    onMutate: async ({ userId, follow }) => {
      await cancelUserQueries(queryClient);
      patchUserEverywhere(queryClient, userId, { following: follow, followerDelta: follow ? 1 : -1 });
      patchOwnFollowingCount(follow ? 1 : -1);
    },
    onSuccess: (result, { userId }) => {
      patchUserEverywhere(queryClient, userId, { following: result.following, followerCount: result.followerCount });
    },
    onError: (error, { userId, handler, follow }) => {
      // Undo only this user's optimistic change (requests per user run one at a time), so other
      // follows that succeeded meanwhile keep their state (R2-01).
      patchUserEverywhere(queryClient, userId, { following: !follow, followerDelta: follow ? -1 : 1 });
      patchOwnFollowingCount(follow ? -1 : 1);
      toast.error(follow ? `Couldn't follow @${handler}` : `Couldn't unfollow @${handler}`, {
        description: getErrorMessage(error),
      });
    },
    onSettled: () => {
      // The Following timeline depends on who you follow.
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts.feed("following") });
    },
  });
};

export default useFollowMutation;
