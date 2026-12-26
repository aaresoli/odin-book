import { useLayoutEffect, useRef } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSessionMutation } from "../../../shared/api/useSessionMutation";
import { toast } from "@/shared/lib/toast";
import type { BlockStateResponse, MuteStateResponse, SuccessResponse } from "@shared/types";
import { getErrorMessage } from "../../../shared/api/ApiError";
import { queryKeys } from "../../../shared/api/queryKeys";
import { reportUser, setBlocking, setMuting } from "../api/usersApi";
import { cancelUserQueries, patchUserEverywhere } from "../lib/userCache";

interface TargetUser {
  userId: string;
  handler: string;
}

export interface MuteVariables extends TargetUser {
  muting: boolean;
}

export interface BlockVariables extends TargetUser {
  blocking: boolean;
}

export interface ReportUserVariables extends TargetUser {
  reason?: string;
}

/** Content from/about the user may have appeared or disappeared everywhere (D8). */
const refreshAfterSafetyChange = (queryClient: QueryClient, kind: "mute" | "block") => {
  void queryClient.invalidateQueries({ queryKey: queryKeys.posts.all });
  void queryClient.invalidateQueries({ queryKey: queryKeys.trends.all });
  void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
  void queryClient.invalidateQueries({ queryKey: kind === "mute" ? queryKeys.users.muted : queryKeys.users.blocked });
  void queryClient.invalidateQueries({ queryKey: queryKeys.users.suggestedAll });
  void queryClient.invalidateQueries({ queryKey: queryKeys.users.searchAll });
  if (kind === "block") {
    // Blocking removes follows both ways (counts) and hides DMs.
    void queryClient.invalidateQueries({ queryKey: queryKeys.users.all, refetchType: "active" });
    void queryClient.invalidateQueries({ queryKey: queryKeys.messages.all });
  }
};

/**
 * Mute / unmute (`PUT|DELETE /api/user/:id/mute`). Optimistic; muting shows a toast with Undo
 * instead of a confirmation (UX-16).
 */
export const useMuteMutation = () => {
  const queryClient = useQueryClient();
  const mutateRef = useRef<(variables: MuteVariables) => void>(() => undefined);

  const mutation = useSessionMutation<MuteStateResponse, Error, MuteVariables>({
    mutationFn: ({ userId, muting }) => setMuting(userId, muting),
    onMutate: async ({ userId, muting }) => {
      await cancelUserQueries(queryClient);
      patchUserEverywhere(queryClient, userId, { muting });
    },
    onSuccess: (result, variables) => {
      patchUserEverywhere(queryClient, variables.userId, { muting: result.muting });
      refreshAfterSafetyChange(queryClient, "mute");
      if (result.muting) {
        toast(`Muted @${variables.handler}`, {
          description: "You won't see their posts or notifications.",
          action: { label: "Undo", onClick: () => mutateRef.current({ ...variables, muting: false }) },
        });
      } else {
        toast(`Unmuted @${variables.handler}`);
      }
    },
    onError: (error, { userId, handler, muting }) => {
      patchUserEverywhere(queryClient, userId, { muting: !muting });
      toast.error(muting ? `Couldn't mute @${handler}` : `Couldn't unmute @${handler}`, {
        description: getErrorMessage(error),
      });
    },
  });
  const { mutate } = mutation;
  useLayoutEffect(() => {
    mutateRef.current = mutate;
  }, [mutate]);
  return mutation;
};

/** Block / unblock (`PUT|DELETE /api/user/:id/block`). Callers confirm blocking first. */
export const useBlockMutation = () => {
  const queryClient = useQueryClient();

  return useSessionMutation<BlockStateResponse, Error, BlockVariables>({
    mutationFn: ({ userId, blocking }) => setBlocking(userId, blocking),
    onMutate: async ({ userId, blocking }) => {
      await cancelUserQueries(queryClient);
      patchUserEverywhere(queryClient, userId, { blocking, clearFollows: blocking });
    },
    onSuccess: (result, { userId, handler }) => {
      patchUserEverywhere(queryClient, userId, { blocking: result.blocking });
      refreshAfterSafetyChange(queryClient, "block");
      toast(result.blocking ? `Blocked @${handler}` : `Unblocked @${handler}`);
    },
    onError: (error, { userId, handler, blocking }) => {
      // Blocking also cleared follows optimistically; flip the flag back and reload user data from
      // the server rather than restoring a whole-cache snapshot (R2-01).
      patchUserEverywhere(queryClient, userId, { blocking: !blocking });
      void queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      toast.error(blocking ? `Couldn't block @${handler}` : `Couldn't unblock @${handler}`, {
        description: getErrorMessage(error),
      });
    },
  });
};

/** `POST /api/user/:id/report` (idempotent). */
export const useReportUserMutation = () =>
  useSessionMutation<SuccessResponse, Error, ReportUserVariables>({
    mutationFn: ({ userId, reason }) => reportUser(userId, reason),
    onSuccess: (_result, { handler }) => {
      toast.success(`Thanks for reporting @${handler}`, {
        description: "We'll review the account. You can also mute or block it.",
      });
    },
    onError: (error) => {
      toast.error("Couldn't send the report", { description: getErrorMessage(error) });
    },
  });
