import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { authenticatedFetch } from "../../../shared/api/authenticatedFetch";
import { queryKeys } from "../../../shared/api/queryKeys";

type SafetyAction = "mute" | "block" | "report";

interface SafetyVariables {
  userId: string;
  reason?: string;
  handler?: string;
}

const actionLabels: Record<SafetyAction, { success: string; error: string }> = {
  mute: { success: "User muted", error: "Could not mute" },
  block: { success: "User blocked", error: "Could not block" },
  report: { success: "Report submitted", error: "Could not submit report" },
};

const useSafetyMutation = (action: SafetyAction) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ userId, reason }: SafetyVariables) =>
      authenticatedFetch(`/api/user/${userId}/${action}`, {
        method: "POST",
        body: reason ? { reason } : undefined,
      }),
    onSuccess: async (_data, variables) => {
      const label = actionLabels[action];
      toast.success(label.success, {
        description: variables.handler ? `@${variables.handler}` : undefined,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      await queryClient.invalidateQueries({ queryKey: ["suggestedUsers"] });
      await queryClient.invalidateQueries({ queryKey: ["userSearch"] });
      if (variables.handler) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.posts.user(variables.handler),
        });
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.posts.all });
    },
    onError: (error: Error) => {
      const label = actionLabels[action];
      toast.error(error.message || label.error);
    },
  });
};

export default useSafetyMutation;
