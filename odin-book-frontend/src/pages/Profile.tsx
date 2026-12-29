import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import * as Tabs from "../components/ui/Tabs";
import {
  ArrowLeft,
  Ban,
  CalendarDays,
  Heart,
  Image as ImageIcon,
  Mail,
  MessageCircle,
  Search,
  UserX,
  VolumeX,
} from "lucide-react";
import type { FeedItem, Post, ProfileUser } from "@shared/types";
import useTitle from "../hooks/useTitle";
import useGoBack from "../hooks/useGoBack";
import { useUserPosts } from "../features/posts/hooks/usePosts";
import PostCard from "../features/posts/components/PostCard";
import InfiniteList from "../components/InfiniteList";
import ToggleFollowButton from "../components/ToggleFollowButton";
import { FollowsYouBadge } from "../components/UserList";
import { PostSkeletonLoader, ProfileSkeletonLoader } from "../components/LoadingSkeleton";
import { Button } from "../components/ui/Button";
import { TabPanel } from "../components/ui/TabPanel";
import { tabTriggerProps } from "../components/ui/tabIds";
import { buttonClasses } from "../components/ui/buttonClasses";
import { IconButton } from "../components/ui/IconButton";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import AvatarIcon from "../components/Avatar";
import { imageSources, profileAvatarWidths, profileBannerWidths } from "../shared/lib/imageSources";
import useAuth from "../features/auth/context/useAuth";
import { useProfileQuery } from "../features/social/hooks/useUsersQuery";
import { useBlockMutation, useMuteMutation } from "../features/social/hooks/useSafetyMutation";
import ProfileActionsMenu from "../features/social/components/ProfileActionsMenu";
import { isApiError } from "../shared/api/ApiError";
import { formatHandle, formatJoinDate } from "../utils/formatJoinDate";
import { formatCount } from "../features/posts/lib/media";
import { queryKeys } from "../shared/api/queryKeys";

// Only rendered while editing your own profile; keeps its form validation (zod) off page load.
const EditProfileForm = lazy(() => import("../components/EditProfileForm"));

export type ProfileTab = "posts" | "replies" | "media" | "likes";

const TABS: { id: ProfileTab; label: string }[] = [
  { id: "posts", label: "Posts" },
  { id: "replies", label: "Replies" },
  { id: "media", label: "Media" },
  { id: "likes", label: "Likes" },
];

const tabPath = (handle: string, tab: ProfileTab) => (tab === "posts" ? `/${handle}` : `/${handle}/${tab}`);

const tabFromPath = (pathname: string): ProfileTab => {
  const last = pathname.replace(/\/+$/, "").split("/").pop();
  return last === "replies" || last === "media" || last === "likes" ? last : "posts";
};

/** How long a profile's header may wait for its first page of posts (see {@link useRevealGate}). */
const REVEAL_HOLD_MS = 150;

/**
 * Shows a profile's header together with its first page of posts when that page is already on
 * its way (navigation starts both requests at once, and the posts arrive a little later):
 * rendering them separately costs a second style+layout pass, and the posts then wait behind the
 * header's frame (~15–20 ms on a phone). The header waits at most {@link REVEAL_HOLD_MS}, only the
 * first time a profile appears (a tab switch never hides it), and not at all for a cached profile.
 * Returns whether to keep showing the skeleton.
 */
const useRevealGate = (handler: string, tab: ProfileTab, profileReady: boolean): boolean => {
  const queryClient = useQueryClient();
  const postsKey = queryKeys.posts.user(handler, tab);
  const postsInFlight =
    useIsFetching({ queryKey: postsKey, exact: true }) > 0 && queryClient.getQueryData(postsKey) === undefined;
  const [gate, setGate] = useState({ handler, open: profileReady });
  const current = gate.handler === handler ? gate : { handler, open: profileReady };
  if (current !== gate) setGate(current);
  const hold = !current.open && profileReady && postsInFlight;
  if (!current.open && profileReady && !postsInFlight) setGate({ handler, open: true });
  useEffect(() => {
    if (!hold) return;
    const timer = setTimeout(() => setGate({ handler, open: true }), REVEAL_HOLD_MS);
    return () => clearTimeout(timer);
  }, [hold, handler]);
  return hold;
};

/** `/profile` (legacy link) → your own profile (FE-08). */
export const OwnProfileRedirect = () => {
  const { user } = useAuth();
  return user ? <Navigate to={`/${user.handler}`} replace /> : null;
};

const TopBar = ({ title, subtitle }: { title: string; subtitle?: string }) => {
  const goBack = useGoBack();
  return (
    <div className="sticky top-0 z-10 flex h-[53px] items-center gap-6 border-b border-border bg-black/80 px-2 backdrop-blur-md">
      <IconButton label="Back" icon={<ArrowLeft size={20} />} onClick={goBack} />
      <div className="min-w-0">
        <h1 className="truncate text-[19px] font-bold leading-6 text-fg">{title}</h1>
        {subtitle && <p className="truncate text-[13px] leading-4 text-muted">{subtitle}</p>}
      </div>
    </div>
  );
};

const Notice = ({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) => (
  <div className="mx-4 my-4 flex items-start gap-3 rounded-2xl border border-border bg-surface px-4 py-3.5">
    <span aria-hidden="true" className="mt-0.5 text-muted">
      {icon}
    </span>
    <div className="min-w-0 flex-1">
      <p className="font-bold text-fg">{title}</p>
      {children && <div className="mt-1 text-[15px] text-muted">{children}</div>}
    </div>
  </div>
);

export default function Profile() {
  const { handler = "" } = useParams<{ handler: string }>();
  const location = useLocation();
  const tab = tabFromPath(location.pathname);
  const profileQuery = useProfileQuery(handler);
  const notFound = isApiError(profileQuery.error) && profileQuery.error.status === 404;
  // A failed refresh keeps the profile on screen, unless the account is gone.
  const profile = notFound ? undefined : profileQuery.data;
  const holdForPosts = useRevealGate(handler, tab, Boolean(profile));

  useTitle(profile ? `${profile.username} (@${profile.handler})` : notFound ? "Profile not found" : "Profile");

  if (profileQuery.isError && !profile) {
    return (
      <div>
        <TopBar title="Profile" />
        {notFound ? (
          <EmptyState
            icon={<UserX size={26} />}
            title="This account doesn't exist"
            description={`There's no one with the handle @${handler}. Check the spelling or try searching.`}
            action={
              <Link to="/explore" className={buttonClasses({ variant: "contrast" })}>
                <Search size={16} aria-hidden="true" /> Search Odin Book
              </Link>
            }
          />
        ) : (
          <ErrorState
            title="Couldn't load this profile."
            onRetry={() => void profileQuery.refetch()}
            retrying={profileQuery.isRefetching}
          />
        )}
      </div>
    );
  }

  if (!profile || holdForPosts) return <ProfileSkeletonLoader />;

  if (tab === "likes" && !profile.relationship.isSelf) {
    // Likes are private (D9): only the owner sees the tab.
    return <Navigate to={`/${profile.handler}`} replace />;
  }

  return <ProfileView profile={profile} tab={tab} />;
}

const ProfileView = ({ profile, tab }: { profile: ProfileUser; tab: ProfileTab }) => {
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const tabsId = useId();
  const { isSelf, blocking, blockedBy, muting } = profile.relationship;
  const hidden = blocking || blockedBy;
  const tabs = isSelf ? TABS : TABS.filter((t) => t.id !== "likes");
  const muteMutation = useMuteMutation();
  const blockMutation = useBlockMutation();

  return (
    <div>
      <TopBar
        title={profile.username}
        subtitle={hidden ? formatHandle(profile.handler) : `${formatCount(profile._count.posts)} posts`}
      />
      <ProfileHeader profile={profile} onEdit={() => setEditing(true)} />
      {isSelf && editing && (
        <Suspense fallback={null}>
          <EditProfileForm open onOpenChange={setEditing} />
        </Suspense>
      )}

      {blockedBy ? (
        <Notice icon={<Ban size={20} />} title={`@${profile.handler} blocked you`}>
          You can&apos;t follow or message @{profile.handler}, or see their posts.
        </Notice>
      ) : blocking ? (
        <Notice icon={<Ban size={20} />} title={`You blocked @${profile.handler}`}>
          <p>They can&apos;t follow or message you, and you won&apos;t see their posts.</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            loading={blockMutation.isPending}
            onClick={() => blockMutation.mutate({ userId: profile.id, handler: profile.handler, blocking: false })}
          >
            Unblock @{profile.handler}
          </Button>
        </Notice>
      ) : (
        <>
          {muting && (
            <Notice icon={<VolumeX size={20} />} title={`You muted @${profile.handler}`}>
              <p>Their posts and notifications won&apos;t show up in your timelines.</p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                loading={muteMutation.isPending}
                onClick={() => muteMutation.mutate({ userId: profile.id, handler: profile.handler, muting: false })}
              >
                Unmute
              </Button>
            </Notice>
          )}
          <Tabs.Root
            value={tab}
            onValueChange={(value) => void navigate(tabPath(profile.handler, value as ProfileTab))}
            activationMode="manual"
          >
            <Tabs.List
              aria-label={`${profile.username}'s posts`}
              className="sticky top-[53px] z-5 flex border-b border-border bg-black/80 backdrop-blur-md"
            >
              {tabs.map(({ id, label }) => (
                <Tabs.Trigger
                  key={id}
                  value={id}
                  {...tabTriggerProps(tabsId, id)}
                  className="group relative flex h-[53px] flex-1 items-center justify-center px-2 text-[15px] font-medium text-muted transition-colors hover:bg-surface data-[state=active]:font-bold data-[state=active]:text-fg"
                >
                  {label}
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 h-1 w-14 rounded-full bg-accent opacity-0 group-data-[state=active]:opacity-100"
                  />
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <TabPanel base={tabsId} value={tab} className="outline-hidden" tabIndex={-1}>
              <ProfilePosts profile={profile} tab={tab} />
            </TabPanel>
          </Tabs.Root>
        </>
      )}
    </div>
  );
};

const ProfileHeader = ({ profile, onEdit }: { profile: ProfileUser; onEdit: () => void }) => {
  const { isSelf, following, followedBy, blocking, blockedBy } = profile.relationship;
  const hidden = blocking || blockedBy;

  return (
    <section aria-label="Profile" className="border-b border-border pb-4">
      <div className="aspect-3/1 bg-surface-raised">
        {profile.banner && !hidden && (
          <img
            {...imageSources(profile.banner, profileBannerWidths, "(min-width: 640px) 600px, 100vw")}
            alt=""
            decoding="async"
            className="h-full w-full object-cover"
          />
        )}
      </div>
      <div className="px-4">
        <div className="flex items-start justify-between gap-2">
          <div className="mt-[-12%] h-20 w-20 shrink-0 overflow-hidden rounded-full border-4 border-black bg-black min-[420px]:h-28 min-[420px]:w-28 sm:h-[134px] sm:w-[134px]">
            {profile.avatar && !hidden ? (
              <img
                {...imageSources(
                  profile.avatar,
                  profileAvatarWidths,
                  "(min-width: 640px) 126px, (min-width: 420px) 104px, 72px",
                )}
                alt={`${profile.username}'s avatar`}
                decoding="async"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="block h-full w-full [&>svg]:h-full [&>svg]:w-full">
                <AvatarIcon size={134} />
              </span>
            )}
          </div>
          <div className="flex min-h-[60px] flex-wrap items-center justify-end gap-2 pt-3">
            {isSelf ? (
              <Button variant="secondary" size="md" onClick={onEdit}>
                Edit profile
              </Button>
            ) : (
              <>
                <ProfileActionsMenu profile={profile} />
                {!hidden && (
                  <Link
                    to={`/messages/${profile.handler}`}
                    aria-label={`Message @${profile.handler}`}
                    title="Message"
                    className="inline-grid h-9 w-9 place-items-center rounded-full border border-border-strong text-fg transition-colors hover:bg-white/8"
                  >
                    <Mail size={18} aria-hidden="true" />
                  </Link>
                )}
                {!hidden && <ToggleFollowButton user={profile} following={following} size="md" />}
              </>
            )}
          </div>
        </div>

        <div className="mt-2 min-w-0">
          <h2 className="wrap-break-word text-xl font-extrabold leading-6 text-fg">{profile.username}</h2>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[15px] text-muted">{formatHandle(profile.handler)}</span>
            {!isSelf && followedBy && !hidden && <FollowsYouBadge />}
          </div>
        </div>

        {profile.about && !hidden && (
          <p className="mt-3 whitespace-pre-line wrap-break-word text-[15px] text-fg">{profile.about}</p>
        )}

        <p className="mt-3 flex items-center gap-1 text-[15px] text-muted">
          <CalendarDays size={18} aria-hidden="true" />
          {formatJoinDate(profile.createdAt)}
        </p>

        {!hidden && (
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
            <Link to={`/${profile.handler}/following`} className="hover:underline">
              <span className="font-bold text-fg">{formatCount(profile._count.following)}</span>{" "}
              <span className="text-muted">Following</span>
            </Link>
            <Link to={`/${profile.handler}/followers`} className="hover:underline">
              <span className="font-bold text-fg">{formatCount(profile._count.followers)}</span>{" "}
              <span className="text-muted">{profile._count.followers === 1 ? "Follower" : "Followers"}</span>
            </Link>
          </div>
        )}
      </div>
    </section>
  );
};

const emptyCopy = (tab: ProfileTab, self: boolean, handle: string) => {
  const who = self ? "You haven't" : `@${handle} hasn't`;
  switch (tab) {
    case "replies":
      return {
        icon: <MessageCircle size={26} />,
        title: `${who} replied to anyone yet`,
        description: "Replies will show up here.",
      };
    case "media":
      return {
        icon: <ImageIcon size={26} />,
        title: `${who} posted photos or videos yet`,
        description: "Posts with images, GIFs or videos will show up here.",
      };
    case "likes":
      return {
        icon: <Heart size={26} />,
        title: "You don't have any likes yet",
        description: "Tap the heart on any post to show it some love. Only you can see your likes.",
      };
    default:
      return {
        icon: <MessageCircle size={26} />,
        title: self ? "You haven't posted yet" : `@${handle} hasn't posted yet`,
        description: self ? "When you post, it'll show up here." : "When they do, their posts will show up here.",
      };
  }
};

const ProfilePosts = ({ profile, tab }: { profile: ProfileUser; tab: ProfileTab }) => {
  const query = useUserPosts(profile.handler, tab);
  const posts = useMemo(() => query.data?.pages.flatMap((page) => page.posts) ?? [], [query.data]);

  const renderPost = useCallback(
    (post: Post | FeedItem) => <PostCard post={post} key={"feedItemId" in post ? post.feedItemId : post.id} />,
    [],
  );

  const isPrivate = isApiError(query.error) && query.error.code === "likes_private";
  if (query.isError && (isPrivate || !query.data)) {
    return (
      <ErrorState
        title={isPrivate ? "Likes are private" : "Couldn't load posts."}
        description={isPrivate ? "Only the account owner can see their likes." : undefined}
        onRetry={isPrivate ? undefined : () => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  }
  if (query.isPending) return <PostSkeletonLoader />;
  if (posts.length === 0) {
    const copy = emptyCopy(tab, profile.relationship.isSelf, profile.handler);
    return <EmptyState icon={copy.icon} title={copy.title} description={copy.description} />;
  }

  return (
    <InfiniteList
      items={posts}
      renderItem={renderPost}
      hasNextPage={query.hasNextPage}
      isFetchingNextPage={query.isFetchingNextPage}
      isFetchNextPageError={query.isFetchNextPageError}
      fetchNextPage={() => void query.fetchNextPage()}
      endText=""
    />
  );
};
