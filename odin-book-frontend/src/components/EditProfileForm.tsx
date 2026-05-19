import { useRef, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import AvatarIcon from "./Avatar";
import StyledFormInput from "./StyledFormInput";
import useAuth from "../features/auth/context/useAuth";
import useEditUserProfile from "../hooks/useEditUserProfile";

interface EditProfileFormProps {
  onClose: () => void;
}

const EditProfileForm = ({ onClose }: EditProfileFormProps) => {
  const { user } = useAuth();
  const [selectedBanner, setSelectedBanner] = useState<string | null>(null);
  const [selectedAvatar, setSelectedAvatar] = useState<string | null>(null);
  const [bio, setBio] = useState(user?.about || "");
  const [username, setUsername] = useState(user?.username || "");
  const [error, setError] = useState<string | null>(null);
  const bannerFileRef = useRef<HTMLInputElement>(null);
  const avatarFileRef = useRef<HTMLInputElement>(null);

  const profileMutation = useEditUserProfile();

  if (!user) return null;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!username.trim()) {
      setError("Username required");
      return;
    }

    const formData = new FormData();
    if (selectedBanner && bannerFileRef.current?.files?.[0]) {
      formData.append("banner", bannerFileRef.current.files[0]);
    }
    if (selectedAvatar && avatarFileRef.current?.files?.[0]) {
      formData.append("avatar", avatarFileRef.current.files[0]);
    }
    if (username !== user.username) formData.append("username", username);
    if (bio !== user.about) formData.append("about", bio);

    try {
      await profileMutation.mutateAsync(formData);
      toast.success("Profile updated");
      onClose();
    } catch (mutateError) {
      const message =
        mutateError instanceof Error ? mutateError.message : "Could not update";
      toast.error(message);
    }
  };

  const onSelectFile = (
    event: React.ChangeEvent<HTMLInputElement>,
    setter: (value: string | null) => void,
    current: string | null,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (current) URL.revokeObjectURL(current);
    setter(URL.createObjectURL(file));
  };

  const remove = (
    type: "banner" | "avatar",
  ) => {
    if (type === "banner" && selectedBanner) {
      URL.revokeObjectURL(selectedBanner);
      setSelectedBanner(null);
      if (bannerFileRef.current) bannerFileRef.current.value = "";
    }
    if (type === "avatar" && selectedAvatar) {
      URL.revokeObjectURL(selectedAvatar);
      setSelectedAvatar(null);
      if (avatarFileRef.current) avatarFileRef.current.value = "";
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <header className="flex items-center justify-between">
        <button
          type="button"
          onClick={onClose}
          aria-label="Cancel"
          className="rounded-full p-1.5 hover:bg-white/10"
        >
          <X color="white" size={20} />
        </button>
        <h1 className="ml-2 mr-auto text-xl font-bold text-white">Edit profile</h1>
        <button type="submit" className="x-btn-primary px-5 py-1.5">
          {profileMutation.isPending ? (
            <>
              Saving
              <Loader2 className="h-4 w-4 animate-spin" />
            </>
          ) : (
            "Save"
          )}
        </button>
      </header>
      <main>
        <div className="relative mt-2 h-52 bg-black">
          {(selectedBanner || user.banner) && (
            <img
              src={selectedBanner || (user.banner ?? "")}
              alt="Banner"
              className="h-52 w-full rounded-sm object-cover"
            />
          )}
          {selectedBanner && (
            <button
              type="button"
              onClick={() => remove("banner")}
              aria-label="Remove banner"
              className="absolute left-2 top-2 rounded-full bg-black/70 p-1 text-white"
            >
              <X size={16} />
            </button>
          )}
          <label
            htmlFor="banner-image"
            className="absolute left-[230px] top-11 cursor-pointer rounded-full bg-black/60 p-4 opacity-90 hover:scale-105"
          >
            <Camera color="white" />
          </label>
          <input
            type="file"
            id="banner-image"
            ref={bannerFileRef}
            onChange={(event) =>
              onSelectFile(event, setSelectedBanner, selectedBanner)
            }
            accept="image/*"
            className="hidden"
          />
          <div className="absolute left-4 top-[147px]">
            <label
              htmlFor="avatar-image"
              className="absolute left-10 top-11 cursor-pointer rounded-full bg-black/60 p-2 opacity-75 hover:scale-110"
            >
              <input
                type="file"
                id="avatar-image"
                ref={avatarFileRef}
                onChange={(event) =>
                  onSelectFile(event, setSelectedAvatar, selectedAvatar)
                }
                accept="image/*"
                className="hidden"
              />
              <Camera color="white" />
            </label>
            {user.avatar || selectedAvatar ? (
              <>
                {selectedAvatar && (
                  <button
                    type="button"
                    onClick={() => remove("avatar")}
                    aria-label="Remove avatar"
                    className="absolute right-0 top-2 rounded-full bg-black/70 p-1 text-white"
                  >
                    <X size={16} />
                  </button>
                )}
                <img
                  src={selectedAvatar || (user.avatar ?? "")}
                  alt="Avatar"
                  className="h-[120px] w-[120px] rounded-full object-cover"
                />
              </>
            ) : (
              <AvatarIcon size={120} />
            )}
          </div>
        </div>
        <StyledFormInput
          label="Username"
          value={username}
          onChange={setUsername}
          maxLength={30}
          error={error || undefined}
        />
        <StyledFormInput
          label="Bio"
          value={bio}
          onChange={setBio}
          maxLength={100}
          isTextArea
        />
      </main>
    </form>
  );
};

export default EditProfileForm;
