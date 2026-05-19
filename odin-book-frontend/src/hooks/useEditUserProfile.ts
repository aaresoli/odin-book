import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authenticatedFetch } from "../shared/api/authenticatedFetch";
import { queryKeys } from "../shared/api/queryKeys";
import useAuth from "../features/auth/context/useAuth";

const useEditUserProfile = () => {
  const queryClient = useQueryClient();
  const { user, updateUser } = useAuth();

  return useMutation({
    mutationFn: (formData: FormData) =>
      authenticatedFetch("/api/user/edit", { method: "POST", body: formData }),
    onSuccess: () => {
      updateUser();
      if (user?.handler) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.posts.user(user.handler),
        });
      }
    },
  });
};

export default useEditUserProfile;
