import { useCallback, useMemo, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { ArrowLeft, CalendarDays } from "lucide-react";
import useTitle from "../hooks/useTitle";
import { useUserPosts } from "../features/posts/hooks/usePosts";
import Post from "../components/Post";
import AvatarIcon from "../components/Avatar";
import { formatHandle, formatJoinDate } from "../utils/formatJoinDate";
import useAuth from "../features/auth/context/useAuth";
import ToggleFollowButton from "../components/ToggleFollowButton";
import { ProfileSkeletonLoader } from "../components/LoadingSkeleton";
import useSafetyMutation from "../features/social/hooks/useSafetyMutation";
import VirtualizedPostList from "../components/VirtualizedPostList";
import QueryErrorState from "../components/QueryErrorState";
import { Modal } from "../components/ui/Modal";
import EditProfileForm from "../components/EditProfileForm";
import type { Post as PostType, PublicUser } from "../shared/types";

type ProfileTab = "posts" | "replies" | "media" | "likes";

interface ExtendedProfile extends PublicUser {
  followers: { followerId: string }[];
  following: { followingId: string }[];
  _count: { followers: number; following: number; posts?: number };
}

export default function Profile() {
  const { handler } = useParams<{ handler: string }>();
  const [tab, setTab] = useState<ProfileTab>("posts");
  const [editing, setEditing] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();
  const muteMutation = useSafetyMutation("mute");
  const blockMutation = useSafetyMutation("block");
  const reportMutation = useSafetyMutation("report");

  useTitle(handler ? `${handler}'s profile` : "Profile / Odin Book");

  const {
    status,
    fetchNextPage,
    hasNextPage,
    data,
    isFetchingNextPage,
    error,
    refetch,
  } = useUserPosts(handler ?? "", tab);

  const profile = (data?.pages[0] as { user?: ExtendedProfile } | undefined)
    ?.user;
  const posts = useMemo(
    () => data?.pages.flatMap((page) => page.posts) ?? [],
    [data],
  );
  const currentUser = profile?.id === user?.id;

  const renderPost = useCallback(
    (post: PostType) => (
      <Post
        post={post}
        key={post.id}
        handler={profile?.handler}
        profile={profile ?? null}
      />
    ),
    [profile],
  );

  if (status === "error") {
    return (
      <QueryErrorState
        title="Profile is unavailable"
        message={error?.message}
        onRetry={() => void refetch()}
      />
    );
  }
  if (status === "pending" || !profile) {
    return <ProfileSkeletonLoader />;
  }

  const tabs: { id: ProfileTab; label: string }[] = [
    { id: "posts", label: "Posts" },
    { id: "replies", label: "Replies" },
    { id: "media", label: "Media" },
    { id: "likes", label: "Likes" },
  ];

  return (
    <>
      <header className="sticky top-0 z-10 flex h-14 items-center gap-4 border-b border-white/10 bg-black/80 px-2 backdrop-blur">
        <button
          type="button"
          aria-label="Go back"
          className="rounded-full p-2 transition hover:bg-white/10"
          onClick={() => navigate(-1)}
        >
          <ArrowLeft color="white" size={20} />
        </button>
        <div className="flex flex-col">
          <h1 className="text-[21px] font-bold leading-tight text-white">
            {profile.username}
          </h1>
          <span className="text-[13px] leading-tight text-gray-secondary">
            {profile._count.posts ?? 0} posts
          </span>
        </div>
      </header>

      <Modal
        open={editing}
        onOpenChange={setEditing}
        title="Edit profile"
        maxWidth="max-w-xl"
        hideCloseButton
      >
        <div className="mt-2">
          <EditProfileForm onClose={() => setEditing(false)} />
        </div>
      </Modal>

      <div>
        <section className="relative">
          <div className="h-56 bg-zinc-800">
            {profile.banner && (
              <img
                src={profile.banner}
                alt=""
                className="h-56 w-full object-cover"
              />
            )}
          </div>
          <div className="absolute left-4 top-[155px] rounded-full border-4 border-black bg-black">
            {profile.avatar ? (
              <img
                src={profile.avatar}
                alt={`${profile.username}'s avatar`}
                loading="lazy"
                decoding="async"
                className="h-[125px] w-[125px] rounded-full object-cover"
              />
            ) : (
              <AvatarIcon size={120} />
            )}
          </div>
        </section>

        <section className="flex flex-col gap-3 p-4 pt-2">
          <div className="flex justify-end gap-2">
            {currentUser ? (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="x-btn-secondary"
              >
                Edit profile
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="x-btn-secondary"
                  onClick={() =>
                    muteMutation.mutate({
                      userId: profile.id,
                      handler: profile.handler,
                    })
                  }
                >
                  Mute
                </button>
                <button
                  type="button"
                  className="x-btn-secondary"
                  onClick={() =>
                    blockMutation.mutate({
                      userId: profile.id,
                      handler: profile.handler,
                    })
                  }
                >
                  Block
                </button>
                <button
                  type="button"
                  className="x-btn-secondary"
                  onClick={() =>
                    reportMutation.mutate({
                      userId: profile.id,
                      reason: "Profile report",
                      handler: profile.handler,
                    })
                  }
                >
                  Report
                </button>
                <ToggleFollowButton
                  isFollowing={profile.followers.length > 0}
                  user={profile}
                />
              </>
            )}
          </div>

          <div className="leading-tight">
            <h2 className="text-[22px] font-bold">{profile.username}</h2>
            <div className="flex items-center gap-2 text-[15px] text-gray-secondary">
              <span>{formatHandle(profile.handler)}</span>
              {!currentUser && profile.following.length > 0 && (
                <span className="rounded-sm bg-[#202327] p-0.5 text-[11.5px] text-gray-secondary">
                  Follows you
                </span>
              )}
            </div>
          </div>

          {profile.about && (
            <p className="break-words text-[15px]">{profile.about}</p>
          )}

          {profile.createdAt && (
            <div className="flex items-center gap-1 text-sm text-gray-secondary">
              <CalendarDays size={16} />
              <span>{formatJoinDate(profile.createdAt)}</span>
            </div>
          )}

          <div className="flex gap-4 text-sm">
            <Link
              to={`/${profile.handler}/following`}
              className="hover:underline"
            >
              <span className="font-bold text-white">
                {profile._count.following}
              </span>{" "}
              <span className="text-gray-secondary">Following</span>
            </Link>
            <Link
              to={`/${profile.handler}/followers`}
              className="hover:underline"
            >
              <span className="font-bold text-white">
                {profile._count.followers}
              </span>{" "}
              <span className="text-gray-secondary">Followers</span>
            </Link>
          </div>
        </section>

        <nav
          role="tablist"
          aria-label="Profile sections"
          className="grid grid-cols-4 border-b border-white/10 bg-black text-[15px]"
        >
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`relative h-12 transition hover:bg-white/5 ${
                tab === id ? "font-bold text-white" : "text-gray-secondary"
              }`}
            >
              {label}
              {tab === id && (
                <span className="absolute inset-x-1/4 bottom-0 h-1 rounded-full bg-btn-blue" />
              )}
            </button>
          ))}
        </nav>

        <VirtualizedPostList
          items={posts}
          renderItem={renderPost}
          hasNextPage={hasNextPage}
          isFetchingNextPage={isFetchingNextPage}
          fetchNextPage={fetchNextPage}
          endText={`No more ${tab}`}
          emptyText={`@${profile.handler} hasn't posted ${tab} yet`}
        />
      </div>
    </>
  );
}
