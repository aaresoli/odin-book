import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { MessagesSquare, UserX } from "lucide-react";
import type { PublicUserSummary } from "@shared/types";
import useTitle from "../hooks/useTitle";
import useAuth from "../features/auth/context/useAuth";
import { useProfileQuery } from "../features/social/hooks/useUsersQuery";
import ConversationList from "../features/messages/components/ConversationList";
import MessageThread from "../features/messages/components/MessageThread";
import type { ConversationsData } from "../features/messages/lib/threadCache";
import Spinner from "../components/Spinner";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { buttonClasses } from "../components/ui/buttonClasses";
import { queryKeys } from "../shared/api/queryKeys";
import { isApiError } from "../shared/api/ApiError";
import { cn } from "../shared/lib/cn";
import { TWO_PANE_UP, useMediaQuery } from "../hooks/useMediaQuery";

/** Partner summary from the conversation list cache, so the thread header renders instantly. */
const useCachedPartner = (handle: string): PublicUserSummary | undefined => {
  const queryClient = useQueryClient();
  const data = queryClient.getQueryData<ConversationsData>(queryKeys.messages.conversations);
  const lower = handle.toLowerCase();
  for (const page of data?.pages ?? []) {
    const match = page.conversations.find((c) => c.user.handler.toLowerCase() === lower);
    if (match) return match.user;
  }
  return undefined;
};

const ThreadPage = ({ handle, besideList }: { handle: string; besideList: boolean }) => {
  const { user: me } = useAuth();
  const cached = useCachedPartner(handle);
  const profileQuery = useProfileQuery(handle);
  const profile = profileQuery.data;
  const partner: PublicUserSummary | undefined = profile
    ? { id: profile.id, username: profile.username, handler: profile.handler, avatar: profile.avatar }
    : cached;

  useTitle(partner ? `Messages with ${partner.username}` : "Messages");

  const back = besideList ? undefined : (
    <Link to="/messages" className={buttonClasses({ variant: "secondary" })}>
      Back to messages
    </Link>
  );

  if (profileQuery.isError && !partner) {
    return isApiError(profileQuery.error) && profileQuery.error.status === 404 ? (
      <EmptyState
        icon={<UserX size={26} />}
        title="This account doesn't exist"
        description={`There's no one with the handle @${handle} to message.`}
        action={back}
      />
    ) : (
      <ErrorState
        title="Couldn't open this conversation."
        onRetry={() => void profileQuery.refetch()}
        retrying={profileQuery.isRefetching}
      />
    );
  }
  if (!partner) {
    return (
      <div className="flex h-[60dvh] items-center justify-center">
        <Spinner label="Opening conversation…" />
      </div>
    );
  }
  if (partner.id === me?.id) {
    return (
      <EmptyState
        title="That's you!"
        description="You can't send messages to yourself. Pick someone else from your inbox."
        action={back}
      />
    );
  }
  return (
    <MessageThread key={partner.id} partner={partner} relationship={profile?.relationship} besideList={besideList} />
  );
};

/** The page title while no conversation is open. */
const InboxTitle = () => {
  useTitle("Messages");
  return null;
};

const NothingOpen = () => (
  <div className="flex h-dvh items-center">
    <EmptyState
      icon={<MessagesSquare size={26} />}
      title="Your conversations"
      description="Pick one from the list, or start a new one with the button at its top."
    />
  </div>
);

/**
 * Messages: `/messages` is the inbox, `/messages/:handle` one conversation. Wide screens show the
 * list and the conversation side by side, each with its own scrolling; elsewhere it is one or the
 * other. Both keep their place in the tree, so resizing the window keeps an unsent draft.
 */
export default function Messages() {
  const { handle } = useParams<{ handle?: string }>();
  const twoPane = useMediaQuery(TWO_PANE_UP);
  return (
    <div className={cn(twoPane && "flex h-dvh")}>
      {!handle && <InboxTitle />}
      {(twoPane || !handle) && (
        <div className={cn(twoPane && "w-[320px] shrink-0 overflow-y-auto border-r border-border xl:w-[360px]")}>
          <ConversationList selectedHandle={handle} narrow={twoPane} />
        </div>
      )}
      {(twoPane || handle) && (
        <div className={cn(twoPane && "min-w-0 flex-1")}>
          {handle ? <ThreadPage handle={handle} besideList={twoPane} /> : <NothingOpen />}
        </div>
      )}
    </div>
  );
}
