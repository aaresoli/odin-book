import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { UserX } from "lucide-react";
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

const ThreadPage = ({ handle }: { handle: string }) => {
  const { user: me } = useAuth();
  const cached = useCachedPartner(handle);
  const profileQuery = useProfileQuery(handle);
  const profile = profileQuery.data;
  const partner: PublicUserSummary | undefined = profile
    ? { id: profile.id, username: profile.username, handler: profile.handler, avatar: profile.avatar }
    : cached;

  useTitle(partner ? `Messages with ${partner.username}` : "Messages");

  const back = (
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
  return <MessageThread key={partner.id} partner={partner} relationship={profile?.relationship} />;
};

const Inbox = () => {
  useTitle("Messages");
  return <ConversationList />;
};

/**
 * Messages: `/messages` is the inbox, `/messages/:handle` one conversation (UX-14). The same
 * list → detail flow works on phones and inside the 600px desktop column.
 */
export default function Messages() {
  const { handle } = useParams<{ handle?: string }>();
  return handle ? <ThreadPage handle={handle} /> : <Inbox />;
}
