import { useQueryClient } from "@tanstack/react-query";
import { useSessionMutation } from "../shared/api/useSessionMutation";
import type { AuthUser, ProfileUser, UpdateProfileInput } from "@shared/types";
import useAuth from "../features/auth/context/useAuth";
import { queryKeys } from "../shared/api/queryKeys";
import { updateMe } from "../features/social/api/usersApi";
import { uploadToCloudinary } from "../shared/api/uploadsApi";

/** `File` uploads a new image, `null` removes the current one, `undefined` keeps it. */
export type ProfileImageChange = File | null | undefined;

export interface EditProfileVariables {
  username?: string;
  about?: string;
  avatar?: ProfileImageChange;
  banner?: ProfileImageChange;
  /** Progress callback for the form's button text. */
  onStage?: (stage: "uploading" | "saving") => void;
}

const toPublicId = async (change: ProfileImageChange, purpose: "avatar" | "banner") => {
  if (change === undefined) return undefined;
  if (change === null) return null;
  const { publicId } = await uploadToCloudinary(change, purpose);
  return publicId;
};

/**
 * Edit profile: signed avatar/banner uploads (D2), then `PATCH /api/user/me` with only the
 * changed fields. The session user is replaced in place (no app-wide refetch or spinner) and the
 * caches that embed the user (own profile, posts as author, DMs) are patched or refreshed.
 */
const useEditUserProfile = () => {
  const queryClient = useQueryClient();
  const { user, setUser } = useAuth();

  return useSessionMutation<AuthUser, Error, EditProfileVariables>({
    mutationFn: async ({ username, about, avatar, banner, onStage }) => {
      const input: UpdateProfileInput = {};
      if (username !== undefined) input.username = username;
      if (about !== undefined) input.about = about;
      if (avatar !== undefined || banner !== undefined) {
        if (avatar instanceof File || banner instanceof File) onStage?.("uploading");
        const [avatarPublicId, bannerPublicId] = await Promise.all([
          toPublicId(avatar, "avatar"),
          toPublicId(banner, "banner"),
        ]);
        if (avatarPublicId !== undefined) input.avatarPublicId = avatarPublicId;
        if (bannerPublicId !== undefined) input.bannerPublicId = bannerPublicId;
      }
      onStage?.("saving");
      return updateMe(input);
    },
    onSuccess: (updated) => {
      setUser(updated);
      const handle = user?.handler ?? updated.handler;
      queryClient.setQueryData<ProfileUser>(queryKeys.users.profile(handle), (profile) =>
        profile
          ? {
              ...profile,
              username: updated.username,
              about: updated.about,
              avatar: updated.avatar,
              banner: updated.banner,
            }
          : profile,
      );
      // Your name/avatar is embedded in posts, user lists and DMs.
      void queryClient.invalidateQueries({ queryKey: queryKeys.posts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.all });
    },
  });
};

export default useEditUserProfile;
