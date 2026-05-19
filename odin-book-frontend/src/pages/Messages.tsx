import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Mail, Send } from "lucide-react";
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

const typingTimers = new Map<string, number>();

export default function Messages() {
  const [selectedUser, setSelectedUser] = useState<PostAuthor | PublicUser | null>(null);
  const [draft, setDraft] = useState("");
  const [typingFrom, setTypingFrom] = useState<Set<string>>(new Set());
  const [presence, setPresence] = useState<Map<string, boolean>>(new Map());
  const threadRef = useRef<HTMLDivElement>(null);
  const lastTypingSentRef = useRef<number>(0);

  const { user } = useAuth();
  const { data: conversations, isLoading: conversationsLoading } =
    useConversationsQuery();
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

  const { data: threadData, isLoading: threadLoading } = useMessageThread(
    activeUser?.id ?? "",
  );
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
    if (activeUser?.id) markReadMutation.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUser?.id, messages.length]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.trim() || !activeUser?.id) return;
    await sendMessageMutation.mutateAsync(draft.trim());
    setDraft("");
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
    <main className="grid min-h-screen grid-cols-1 sm:grid-cols-[280px_1fr]">
      <section className="border-r border-white/10">
        <header className="border-b border-white/10 p-4 text-xl font-bold text-white">
          Messages
        </header>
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
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-post-hover"
                  onClick={() => setSelectedUser(u)}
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
          {conversationsLoading ? (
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
                  className={`w-full rounded-xl px-3 py-3 text-left transition ${
                    activeUser?.id === conversation.user.id
                      ? "bg-post-hover"
                      : "hover:bg-post-hover"
                  }`}
                  onClick={() => setSelectedUser(conversation.user)}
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
        </div>
      </section>

      <section className="flex min-h-screen flex-col">
        <header className="border-b border-white/10 p-4">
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

        <div ref={threadRef} className="flex-1 space-y-3 overflow-y-auto p-4">
          {!activeUser ? (
            <div className="flex h-full flex-col items-center justify-center text-gray-secondary">
              <Mail className="mb-3 h-8 w-8" />
              No conversations yet
            </div>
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

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-3 border-t border-white/10 p-4"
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
      </section>
    </main>
  );
}
