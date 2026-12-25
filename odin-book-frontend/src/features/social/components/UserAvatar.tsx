import AvatarIcon from "../../../components/Avatar";
import { cn } from "../../../shared/lib/cn";
import { avatarSources } from "../../../shared/lib/imageSources";

interface UserAvatarProps {
  user: { avatar: string | null; username: string };
  size?: number;
  className?: string;
  /** Alt text; decorative (empty) by default because the name is always shown next to it. */
  alt?: string;
}

/** Round avatar with the default silhouette when the user has none. */
const UserAvatar = ({ user, size = 40, className, alt = "" }: UserAvatarProps) =>
  user.avatar ? (
    <img
      {...avatarSources(user.avatar, size)}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={cn("shrink-0 rounded-full bg-surface-raised object-cover", className)}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className={cn("inline-flex shrink-0", className)}
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
    >
      <AvatarIcon size={size} />
    </span>
  );

export default UserAvatar;
