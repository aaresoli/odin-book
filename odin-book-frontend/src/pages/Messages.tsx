import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Loader2, Mail, Send } from "lucide-react";
import useTitle from "../hooks/useTitle";
import {
  useConversationsQuery,
  useMarkThreadReadMutation,
  useMessageThread,
  useSendMessageMutation,
} from "../features/messages/hooks/useMessages";
import { useSuggestedUsersQuery } from "../features/social/hooks/useUsersQuery";
import {
  formatHandle,
  formatPostTimestamp,
  formatTimeDifference,
} from "../utils/formatJoinDate";
import useAuth from "../features/auth/context/useAuth";
import useRealtimeEvents from "../hooks/useRealtimeEvents";
import { sendTypingIndicator } from "../features/messages/api/messagesApi";
import type { PostAuthor, PublicUser } from "../shared/types";
import QueryErrorState from "../components/QueryErrorState";

const typingTimers = new Map<string, number>();

export default function Messages() {
  const [selectedUser, setSelectedUser] = useState<PostAuthor | PublicUser | null>(null);
  const [draft, setDraft] = useState("");
  const [typingFrom, setTypingFrom] = useState<Set<string>>(new Set());
  const [presence, setPresence] = useState<Map<string, boolean>>(new Map());
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  const lastTypingSentRef = useRef<number>(0);

  const { user } = useAuth();
  const {
    data: conversations,
    isLoading: conversationsLoading,
    error: conversationsError,
    refetch: refetchConversations,
  } = useConversationsQuery();
  const { data: suggestionsData } = useSuggestedUsersQuery(8);

  const suggestions = useMemo(() => {
    const ids = new Set((conversations ?? []).map((c) => c.user.id));
    return (suggestionsData?.users ?? []).filter((u) => !ids.has(u.id));
  }, [conversations, suggestionsData]);

  useTitle("Messages / Odin Book");

  const activeUser = useMemo<PostAuthor | PublicUser | null>(() => {
    if (selectedUser) return selectedUser;
    return conversations?.[0]?.user ?? suggestions[0] ?? null;
  }, [conversations, selectedUser, suggestions]);

  const {
    data: threadData,
    isLoading: threadLoading,
    error: threadError,
    refetch: refetchThread,
  } = useMessageThread(activeUser?.id ?? "");
  const sendMessageMutation = useSendMessageMutation(activeUser?.id ?? "");
  const markReadMutation = useMarkThreadReadMutation(activeUser?.id ?? "");

  const messages = useMemo(
    () => threadData?.pages.flatMap((page) => page.messages) ?? [],
    [threadData],
  );

  useRealtimeEvents({
    onMessageTyping: ({ fromUserId }) => {
      setTypingFrom((prev) => {
        const next = new Set(prev);
        next.add(fromUserId);
        return next;
      });
      const existing = typingTimers.get(fromUserId);
      if (existing) window.clearTimeout(existing);
      const id = window.setTimeout(() => {
        setTypingFrom((prev) => {
          const next = new Set(prev);
          next.delete(fromUserId);
          return next;
        });
      }, 3500);
      typingTimers.set(fromUserId, id);
    },
    onPresence: ({ userId, online }) => {
      setPresence((prev) => {
        const next = new Map(prev);
        next.set(userId, online);
        return next;
      });
    },
  });

  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [activeUser?.id, messages.length]);

  useEffect(() => {
    const threadIsVisible =
      mobileThreadOpen || window.matchMedia("(min-width: 640px)").matches;
    if (activeUser?.id && threadIsVisible) markReadMutation.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUser?.id, messages.length, mobileThreadOpen]);

  useEffect(
    () => () => {
      typingTimers.forEach((timer) => window.clearTimeout(timer));
      typingTimers.clear();
    },
    [],
  );

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.trim() || !activeUser?.id) return;
    try {
      await sendMessageMutation.mutateAsync(draft.trim());
      setDraft("");
    } catch {
      // The mutation error is rendered below the thread.
    }
  };

  const openConversation = (nextUser: PostAuthor | PublicUser) => {
    setSelectedUser(nextUser);
    setMobileThreadOpen(true);
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!activeUser?.id) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current > 2500) {
      lastTypingSentRef.current = now;
      sendTypingIndicator(activeUser.id).catch(() => {
        // ignore typing errors
      });
    }
  };

  return (
    <div className="grid h-[calc(100dvh-5rem)] min-h-[32rem] grid-cols-1 overflow-hidden sm:h-screen sm:min-h-screen sm:grid-cols-[280px_1fr]">
      <section
        aria-label="Conversation list"
        className={`${mobileThreadOpen ? "hidden" : "flex"} min-h-0 flex-col border-r border-white/10 sm:flex`}
      >
        <header className="shrink-0 border-b border-white/10 p-4 text-xl font-bold text-white">
          Messages
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {suggestions.length > 0 && (
            <div className="border-b border-white/10 p-4">
              <p className="mb-3 text-sm text-gray-secondary">
                Start a conversation
              </p>
              <div className="space-y-2">
                {suggestions.slice(0, 4).map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    aria-label={`Start conversation with ${u.username}`}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-post-hover"
                    onClick={() => openConversation(u)}
                  >
                    {u.avatar ? (
                      <img
                        src={u.avatar}
                        alt={u.username}
                        loading="lazy"
                        decoding="async"
                        className="h-10 w-10 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-sm font-bold text-white">
                        {u.username[0]}
                      </div>
                    )}
                    <div>
                      <div className="font-semibold text-white">{u.username}</div>
                      <div className="text-sm text-gray-secondary">
                        {formatHandle(u.handler)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-1 p-2">
            {conversationsError ? (
              <QueryErrorState
                title="Messages are unavailable"
                message={conversationsError.message}
                onRetry={() => void refetchConversations()}
              />
            ) : conversationsLoading ? (
              <div className="flex items-center justify-center py-8 text-gray-secondary">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : (
              (conversations ?? []).map((conversation) => {
                const online = presence.get(conversation.user.id) ?? false;
                return (
                  <button
                    key={conversation.user.id}
                    type="button"
                    aria-label={`Open conversation with ${conversation.user.username}`}
                    aria-current={
                      activeUser?.id === conversation.user.id
                        ? "true"
                        : undefined
                    }
                    className={`w-full rounded-xl px-3 py-3 text-left transition ${
                      activeUser?.id === conversation.user.id
                        ? "bg-post-hover"
                        : "hover:bg-post-hover"
                    }`}
                    onClick={() => openConversation(conversation.user)}
                  >
                    <div className="flex items-start gap-3">
                      <div className="relative">
                        {conversation.user.avatar ? (
                          <img
                            src={conversation.user.avatar}
                            alt={conversation.user.username}
                            loading="lazy"
                            decoding="async"
                            className="h-10 w-10 rounded-full object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-sm font-bold text-white">
                            {conversation.user.username[0]}
                          </div>
                        )}
                        {online && (
                          <span
                            className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-black bg-success"
                            aria-label="Online"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="block truncate font-semibold text-white">
                              {conversation.user.username}
                            </span>
                            <span className="block truncate text-xs text-gray-secondary">
                              {formatHandle(conversation.user.handler)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-secondary">
                              {formatTimeDifference(
                                conversation.lastMessage.createdAt,
                              )}
                            </span>
                            {conversation.unreadCount > 0 && (
                              <span className="rounded-full bg-btn-blue px-2 py-0.5 text-xs font-bold text-white">
                                {conversation.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="truncate pt-1 text-sm text-gray-secondary">
                          {conversation.lastMessage.content}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
            {!conversationsLoading &&
              !conversationsError &&
              (conversations?.length ?? 0) === 0 &&
              suggestions.length === 0 && (
                <div className="px-4 py-10 text-center text-sm text-gray-secondary">
                  Find someone in Explore to start your first conversation.
                </div>
              )}
          </div>
        </div>
      </section>

      <section
        aria-label={
          activeUser ? `Conversation with ${activeUser.username}` : "Conversation"
        }
        className={`${mobileThreadOpen ? "flex" : "hidden"} min-h-0 flex-col sm:flex`}
      >
        <header className="flex min-h-16 shrink-0 items-center gap-2 border-b border-white/10 p-3 sm:p-4">
          <button
            type="button"
            aria-label="Back to conversations"
            className="rounded-full p-2 text-white transition hover:bg-white/10 sm:hidden"
            onClick={() => setMobileThreadOpen(false)}
          >
            <ArrowLeft size={20} />
          </button>
          {activeUser ? (
            <div className="flex items-center gap-3">
              {presence.get(activeUser.id) && (
                <span
                  className="h-2.5 w-2.5 rounded-full bg-success"
                  aria-label="Online"
                />
              )}
              <div>
                <h1 className="text-xl font-bold text-white">
                  {activeUser.username}
                </h1>
                <p className="text-sm text-gray-secondary">
                  {formatHandle(activeUser.handler)}
                </p>
              </div>
            </div>
          ) : (
            <div className="text-gray-secondary">
              Select a user to start messaging
            </div>
          )}
        </header>

        <div
          ref={threadRef}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
        >
          {!activeUser ? (
            <div className="flex h-full flex-col items-center justify-center text-gray-secondary">
              <Mail className="mb-3 h-8 w-8" />
              No conversations yet
            </div>
          ) : threadError ? (
            <QueryErrorState
              title="This conversation is unavailable"
              message={threadError.message}
              onRetry={() => void refetchThread()}
            />
          ) : threadLoading ? (
            <div className="flex items-center justify-center py-8 text-gray-secondary">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-gray-secondary">
              <Mail className="mb-3 h-8 w-8" />
              Start the conversation with {activeUser.username}
            </div>
          ) : (
            messages.map((message) => {
              const isOutgoing = user ? message.senderId === user.id : false;
              return (
                <div
                  key={message.id}
                  className={`flex ${isOutgoing ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[70%] rounded-2xl px-4 py-3 text-sm ${
                      isOutgoing
                        ? "bg-btn-blue text-white"
                        : "bg-[#202327] text-white"
                    }`}
                  >
                    {message.content}
                    <div
                      className={`flex items-center justify-end gap-1 pt-2 text-[11px] ${
                        isOutgoing ? "text-white/80" : "text-gray-secondary"
                      }`}
                    >
                      <span>{formatPostTimestamp(message.createdAt)}</span>
                      {isOutgoing && (
                        <span aria-label={message.isRead ? "Seen" : "Sent"}>
                          {message.isRead ? "· seen" : ""}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          {activeUser && typingFrom.has(activeUser.id) && (
            <div className="flex items-center gap-2 text-sm text-gray-secondary">
              <span className="inline-flex h-2 w-2 animate-pulse rounded-full bg-gray-secondary" />
              {activeUser.username} is typing…
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-white/10">
          {sendMessageMutation.error && (
            <p
              className="border-b border-red-500/20 bg-red-500/10 px-4 py-2 text-sm text-red-300"
              role="alert"
            >
              Message wasn&apos;t sent. {sendMessageMutation.error.message}
            </p>
          )}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-3 p-4"
          >
            <input
              aria-label="Message text"
              value={draft}
              onChange={(event) => handleDraftChange(event.target.value)}
              className="flex-1 rounded-full border border-white/15 bg-black px-4 py-3 text-white outline-none focus:border-btn-blue"
              placeholder={
                activeUser ? `Message ${activeUser.username}` : "Select a user"
              }
              disabled={!activeUser || sendMessageMutation.isPending}
            />
            <button
              type="submit"
              aria-label="Send message"
              disabled={
                !activeUser || !draft.trim() || sendMessageMutation.isPending
              }
              className="rounded-full bg-white p-3 text-black disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
