import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Mail, MailPlus } from "lucide-react";
import type { Conversation } from "@shared/types";
import useAuth from "../../auth/context/useAuth";
import { usePresence } from "../../realtime";
import { useConversationsQuery } from "../hooks/useMessages";
import UserAvatar from "../../social/components/UserAvatar";
import NewMessageDialog from "./NewMessageDialog";
import InfiniteScrollLoader from "../../../components/InfiniteScrollLoader";
import { Button } from "../../../components/ui/Button";
import { IconButton } from "../../../components/ui/IconButton";
import { EmptyState } from "../../../components/ui/EmptyState";
import { ErrorState } from "../../../components/ui/ErrorState";
import { Skeleton } from "../../../components/ui/Skeleton";
import { Time } from "../../../components/ui/Time";
import { formatHandle } from "../../../utils/formatJoinDate";
import { cn } from "../../../shared/lib/cn";

/** Green dot on an avatar; the state is also spoken via `sr-only` text in the row. */
export const PresenceDot = ({ className }: { className?: string }) => (
  <span
    aria-hidden="true"
    className={cn("absolute bottom-0 right-0 h-3 w-3 rounded-full bg-success ring-2 ring-bg", className)}
  />
);

const ConversationRow = ({
  conversation,
  online,
  myId,
  selected,
  narrow,
}: {
  conversation: Conversation;
  online: boolean;
  myId?: string;
  selected: boolean;
  narrow: boolean;
}) => {
  const { user, lastMessage, unreadCount } = conversation;
  const unread = unreadCount > 0;
  const fromMe = lastMessage.senderId === myId;
  return (
    <Link
      to={`/messages/${user.handler}`}
      aria-current={selected ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 px-4 py-3 transition-colors",
        selected ? "bg-tint/8 shadow-[inset_3px_0_0_var(--color-accent-ink)]" : "hover:bg-surface",
      )}
    >
      <span className="relative shrink-0">
        <UserAvatar user={user} size={48} />
        {online && <PresenceDot />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate font-bold text-fg">{user.username}</span>
          <span className={narrow ? "sr-only" : "truncate text-[15px] text-muted"}>{formatHandle(user.handler)}</span>
          <span aria-hidden="true" className="text-muted">
            ·
          </span>
          <span className="shrink-0 text-[15px] text-muted">
            <Time value={lastMessage.createdAt} />
          </span>
        </span>
        <span className={cn("truncate text-[15px]", unread ? "font-semibold text-fg" : "text-muted")}>
          {fromMe && "You: "}
          {lastMessage.content}
        </span>
        <span className="sr-only">
          {online ? ", online" : ""}
          {unread ? `, ${unreadCount} unread ${unreadCount === 1 ? "message" : "messages"}` : ""}
        </span>
      </span>
      {unread && (
        <span
          aria-hidden="true"
          className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-accent px-1.5 text-xs font-bold text-accent-fg"
        >
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </Link>
  );
};

const ListSkeleton = () => (
  <div aria-busy="true" aria-label="Loading conversations" className="space-y-5 px-4 py-4">
    {Array.from({ length: 5 }).map((_, index) => (
      <div key={index} className="flex items-center gap-3">
        <Skeleton className="h-12 w-12 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
      </div>
    ))}
  </div>
);

interface ConversationListProps {
  /** Handle of the conversation open next to the list. */
  selectedHandle?: string;
  /** The left pane: too narrow for a name and a handle, so only the name is visible. */
  narrow?: boolean;
}

/** The inbox: the whole page at `/messages`, or the left pane next to a thread. */
const ConversationList = ({ selectedHandle, narrow = false }: ConversationListProps) => {
  const { user: me } = useAuth();
  const [composeOpen, setComposeOpen] = useState(false);
  const query = useConversationsQuery();
  const conversations = useMemo(() => query.data?.pages.flatMap((page) => page.conversations) ?? [], [query.data]);
  const partnerIds = useMemo(() => conversations.slice(0, 100).map((c) => c.user.id), [conversations]);
  const online = usePresence(partnerIds);

  let body;
  if (query.isError && !query.data) {
    body = (
      <ErrorState
        title="Couldn't load your messages."
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.isPending) {
    body = <ListSkeleton />;
  } else if (conversations.length === 0) {
    body = (
      <EmptyState
        icon={<Mail size={26} />}
        title="Welcome to your inbox"
        description="Drop a line, share posts and more with private conversations between you and others on Odin Book."
        action={
          <Button size="lg" onClick={() => setComposeOpen(true)}>
            Write a message
          </Button>
        }
      />
    );
  } else {
    body = (
      <>
        <ul aria-label="Conversations">
          {conversations.map((conversation) => (
            <li key={conversation.user.id}>
              <ConversationRow
                conversation={conversation}
                online={online.has(conversation.user.id)}
                myId={me?.id}
                selected={conversation.user.handler.toLowerCase() === selectedHandle?.toLowerCase()}
                narrow={narrow}
              />
            </li>
          ))}
        </ul>
        <InfiniteScrollLoader
          hasNextPage={query.hasNextPage}
          isFetchingNextPage={query.isFetchingNextPage}
          isFetchNextPageError={query.isFetchNextPageError}
          fetchNextPage={() => void query.fetchNextPage()}
        />
      </>
    );
  }

  return (
    <div>
      <div className="sticky top-0 z-10 flex h-[53px] items-center justify-between border-b border-border bg-header px-4 backdrop-blur-md">
        <h1 className="text-xl font-bold text-fg">Messages</h1>
        <IconButton label="New message" icon={<MailPlus size={20} />} onClick={() => setComposeOpen(true)} />
      </div>
      {body}
      <NewMessageDialog open={composeOpen} onOpenChange={setComposeOpen} />
    </div>
  );
};

export default ConversationList;
