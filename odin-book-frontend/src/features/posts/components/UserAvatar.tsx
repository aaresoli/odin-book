import AvatarIcon from "../../../components/Avatar";
import { cn } from "../../../shared/lib/cn";
import { avatarSources } from "../../../shared/lib/imageSources";

interface UserAvatarProps {
  user: { username: string; avatar: string | null };
  size?: number;
  className?: string;
}

/** Round avatar, decorative (`alt=""`): it always sits next to the visible name. */
const UserAvatar = ({ user, size = 40, className }: UserAvatarProps) =>
  user.avatar ? (
    <img
      {...avatarSources(user.avatar, size)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={cn("shrink-0 rounded-full bg-surface object-cover", className)}
      style={{ width: size, height: size }}
    />
  ) : (
    <span className={cn("inline-block shrink-0", className)} style={{ width: size, height: size }}>
      <AvatarIcon size={size} />
    </span>
  );

export default UserAvatar;
