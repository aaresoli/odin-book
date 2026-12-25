import AvatarIcon from "./Avatar";

/** The signed-in user's avatar image (or the default icon). */
export const AccountAvatar = ({ user, size }: { user: { avatar?: string | null }; size: number }) =>
  user.avatar ? (
    <img
      src={user.avatar}
      alt=""
      decoding="async"
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <AvatarIcon size={size} />
  );
