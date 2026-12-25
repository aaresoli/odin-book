import AvatarIcon from "./Avatar";
import { avatarSources } from "../shared/lib/imageSources";

/** The signed-in user's avatar image (or the default icon). */
export const AccountAvatar = ({ user, size }: { user: { avatar?: string | null }; size: number }) =>
  user.avatar ? (
    <img
      {...avatarSources(user.avatar, size)}
      alt=""
      decoding="async"
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <AvatarIcon size={size} />
  );
