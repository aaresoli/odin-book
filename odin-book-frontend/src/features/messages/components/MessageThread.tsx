import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, Ban, Send } from "lucide-react";
import type { Message, PublicUserSummary, Relationship } from "@shared/types";
import { MAX_MESSAGE_LENGTH } from "@shared/limits";
import { toast } from "@/shared/lib/toast";
import useAuth from "../../auth/context/useAuth";
import { usePresence, useRealtimeEvent } from "../../realtime";
import { useMarkThreadReadMutation, useMessageThread, useSendMessageMutation } from "../hooks/useMessages";
import { sendTypingIndicator } from "../api/messagesApi";
import { flattenThread, markThreadMessagesRead } from "../lib/threadCache";
import { claimUnsentMessages, keepUnsentMessage } from "../lib/unsentMessages";
import { dayKey, dayLabel, fullDateLabel, timeLabel } from "../lib/format";
import UserAvatar from "../../social/components/UserAvatar";
import { PresenceDot } from "./ConversationList";
import Spinner from "../../../components/Spinner";
import { Button } from "../../../components/ui/Button";
import { IconButton } from "../../../components/ui/IconButton";
import { ErrorState } from "../../../components/ui/ErrorState";
import { getErrorMessage, isApiError } from "../../../shared/api/ApiError";
import { formatHandle } from "../../../utils/formatJoinDate";
import { cn } from "../../../shared/lib/cn";

/** How long "is typing…" stays up after the last typing event (server throttles to 1 per 2 s). */
const TYPING_TIMEOUT_MS = 4_000;
/** Minimum gap between our own typing pings. */
const TYPING_SEND_INTERVAL_MS = 2_000;
/** "Near the bottom" threshold for keeping the view pinned to new messages. */
const PIN_THRESHOLD_PX = 120;

interface PendingMessage {
  clientId: string;
  content: string;
  createdAt: string;
  status: "sending" | "failed";
  error?: string;
}

const useDocumentVisible = () => {
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
};

const newClientId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface MessageThreadProps {
  partner: PublicUserSummary;
  /** From the partner's profile; blocks disable the composer. */
  relationship?: Relationship;
  /** Shown next to the conversation list, which has the page's `<h1>` and needs no way back. */
  besideList?: boolean;
}

/** `/messages/:handle`: one conversation (detail half of the list/detail flow). */
const MessageThread = ({ partner, relationship, besideList = false }: MessageThreadProps) => {
  const { user: me } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const blocked = Boolean(relationship?.blocking || relationship?.blockedBy);
  // Blocked pairs can't read or send DMs (D8): don't even ask.
  const query = useMessageThread(partner.id, !blocked);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const sendMutation = useSendMessageMutation(partner.id, {
    onError: (error, { content }) => {
      // An open thread shows the failure on the message itself, with Retry.
      if (mounted.current) return;
      keepUnsentMessage(partner.id, content);
      toast.error(`Your message to ${partner.username} wasn't sent`, {
        description: `${getErrorMessage(error)} The text is back in the message box.`,
        action: { label: "Open", onClick: () => void navigate(`/messages/${partner.handler}`) },
      });
    },
  });
  const markRead = useMarkThreadReadMutation(partner.id);
  const visible = useDocumentVisible();
  const online = usePresence(useMemo(() => [partner.id], [partner.id])).has(partner.id);

  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [draft, setDraft] = useState("");
  useEffect(
    () => claimUnsentMessages(partner.id, (text) => setDraft((current) => (current ? `${text}\n${current}` : text))),
    [partner.id],
  );
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<number | undefined>(undefined);
  const lastTypingSent = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const messages = useMemo(() => flattenThread(query.data), [query.data]);
  const forbidden = blocked || (isApiError(query.error) && query.error.status === 403);

  // ---- realtime: incoming messages, typing, read receipts --------------------------------
  useRealtimeEvent("message", ({ fromUserId }) => {
    if (fromUserId !== partner.id) return;
    window.clearTimeout(typingTimer.current);
    setTyping(false);
  });
  useRealtimeEvent("message:typing", ({ fromUserId }) => {
    if (fromUserId !== partner.id) return;
    setTyping(true);
    window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(() => setTyping(false), TYPING_TIMEOUT_MS);
  });
  useRealtimeEvent("message:read", ({ fromUserId }) => {
    if (fromUserId === partner.id && me) markThreadMessagesRead(queryClient, partner.id, me.id);
  });
  useEffect(() => () => window.clearTimeout(typingTimer.current), []);

  // ---- read receipts: only while visible and only when something is unread (W2-B note) -----
  const unreadIncoming = messages.filter((m) => m.senderId === partner.id && !m.isRead);
  const newestUnreadId = unreadIncoming.at(-1)?.id;
  const { mutate: markThreadRead, isPending: marking } = markRead;
  const lastReadAttempt = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!visible || !newestUnreadId || marking || lastReadAttempt.current === newestUnreadId) return;
    lastReadAttempt.current = newestUnreadId;
    markThreadRead();
  }, [visible, newestUnreadId, marking, markThreadRead]);

  // ---- scrolling: start at the bottom, stay pinned for new messages, keep place for older ----
  const scrollState = useRef({ height: 0, pinned: true, firstId: "", initialised: false });
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    scrollState.current.pinned = el.scrollHeight - el.scrollTop - el.clientHeight < PIN_THRESHOLD_PX;
  };
  const loaded = Boolean(query.data);
  const firstId = messages[0]?.id ?? "";
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const state = scrollState.current;
    if (!state.initialised && loaded) {
      el.scrollTop = el.scrollHeight;
      state.initialised = true;
    } else if (state.firstId && firstId !== state.firstId && el.scrollHeight > state.height) {
      // Older page prepended: keep the same message under the viewport.
      el.scrollTop += el.scrollHeight - state.height;
    } else if (state.pinned) {
      el.scrollTop = el.scrollHeight;
    }
    state.height = el.scrollHeight;
    state.firstId = firstId;
  }, [messages, pending, typing, firstId, loaded]);

  // Load older messages when the top of the thread comes into view.
  const topRef = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  useEffect(() => {
    const target = topRef.current;
    const root = scrollRef.current;
    // After a failure only the Retry button asks again.
    if (!target || !root || !hasNextPage || isFetchNextPageError || typeof IntersectionObserver === "undefined")
      return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && scrollState.current.initialised && !isFetchingNextPage) void fetchNextPage();
      },
      { root, rootMargin: "200px 0px 0px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  // ---- sending ------------------------------------------------------------------------------
  const { mutateAsync: sendAsync } = sendMutation;
  const deliver = useCallback(
    (clientId: string, content: string) => {
      setPending((prev) =>
        prev.map((p) => (p.clientId === clientId ? { ...p, status: "sending", error: undefined } : p)),
      );
      sendAsync({ clientId, content })
        .then(() => setPending((prev) => prev.filter((p) => p.clientId !== clientId)))
        .catch((error: unknown) =>
          setPending((prev) =>
            prev.map((p) => (p.clientId === clientId ? { ...p, status: "failed", error: getErrorMessage(error) } : p)),
          ),
        );
    },
    [sendAsync],
  );

  const submit = () => {
    const content = draft.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH || blocked) return;
    const clientId = newClientId();
    scrollState.current.pinned = true;
    setPending((prev) => [...prev, { clientId, content, createdAt: new Date().toISOString(), status: "sending" }]);
    setDraft("");
    lastTypingSent.current = 0;
    deliver(clientId, content);
    textareaRef.current?.focus();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends, Shift+Enter adds a line; never interrupt IME composition.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const onDraftChange = (value: string) => {
    setDraft(value);
    const now = Date.now();
    if (value.trim() && now - lastTypingSent.current > TYPING_SEND_INTERVAL_MS && !blocked) {
      lastTypingSent.current = now;
      sendTypingIndicator(partner.id).catch(() => undefined);
    }
  };

  // Auto-grow the textarea up to ~6 lines.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  const Heading = besideList ? "h2" : "h1";
  const lastOutgoingId = [...messages].reverse().find((m) => m.senderId === me?.id)?.id;
  const remaining = MAX_MESSAGE_LENGTH - draft.trim().length;

  // Day separators across server and pending messages.
  const separator = (createdAt: string, previous: { createdAt: string } | undefined) => {
    if (previous && dayKey(previous.createdAt) === dayKey(createdAt)) return null;
    return (
      <div role="separator" aria-label={dayLabel(createdAt)} className="flex justify-center py-3">
        <span aria-hidden="true" className="rounded-full bg-surface px-3 py-1 text-xs font-medium text-muted">
          {dayLabel(createdAt)}
        </span>
      </div>
    );
  };

  return (
    <div className="flex h-[calc(100dvh-3.5rem-var(--safe-bottom))] flex-col sm:h-dvh">
      <div
        className={cn(
          "flex h-[53px] shrink-0 items-center gap-3 border-b border-border bg-header backdrop-blur-md",
          besideList ? "px-4" : "px-2",
        )}
      >
        {!besideList && (
          <IconButton
            label="Back to messages"
            icon={<ArrowLeft size={20} />}
            onClick={() => void navigate("/messages")}
          />
        )}
        <Link to={`/${partner.handler}`} className="flex min-w-0 items-center gap-3 rounded-full pr-2">
          <span className="relative">
            <UserAvatar user={partner} size={32} />
            {online && <PresenceDot className="h-2.5 w-2.5" />}
          </span>
          <span className="min-w-0">
            <Heading className="truncate text-[17px] font-bold leading-5 text-fg">{partner.username}</Heading>
            <span className="block truncate text-[13px] leading-4 text-muted">
              {online ? <span className="text-success">Online</span> : formatHandle(partner.handler)}
            </span>
          </span>
        </Link>
      </div>

      <div
        ref={scrollRef}
        onScroll={onScroll}
        role="region"
        aria-label="Conversation"
        // Scrollable with the keyboard, also in browsers that don't make scrollers focusable.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        className="focus-visible:-outline-offset-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4"
      >
        {forbidden ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <Ban size={28} aria-hidden="true" className="text-muted" />
            <p className="font-bold text-fg">This conversation isn&apos;t available</p>
            <p className="text-sm text-muted">
              {relationship?.blocking
                ? `You blocked ${formatHandle(partner.handler)}. Unblock them from their profile to message again.`
                : `You can't exchange messages with ${formatHandle(partner.handler)}.`}
            </p>
          </div>
        ) : query.isError && !query.data ? (
          <ErrorState
            title="Couldn't load this conversation."
            onRetry={() => void query.refetch()}
            retrying={query.isRefetching}
          />
        ) : query.isPending ? (
          <div className="flex h-full items-center justify-center">
            <Spinner label="Loading messages…" />
          </div>
        ) : (
          <>
            <div ref={topRef} className="flex min-h-12 items-center justify-center py-3">
              {isFetchNextPageError && !isFetchingNextPage ? (
                <ErrorState compact title="Couldn't load older messages." onRetry={() => void fetchNextPage()} />
              ) : hasNextPage ? (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={isFetchingNextPage}
                  loadingText="Loading older messages"
                  onClick={() => void fetchNextPage()}
                >
                  Load older messages
                </Button>
              ) : (
                <div className="flex flex-col items-center gap-2 pb-4 pt-6 text-center">
                  <UserAvatar user={partner} size={64} />
                  <p className="font-bold text-fg">{partner.username}</p>
                  <p className="text-sm text-muted">
                    {messages.length === 0
                      ? `Say hello to ${formatHandle(partner.handler)}.`
                      : `This is the start of your conversation with ${formatHandle(partner.handler)}.`}
                  </p>
                </div>
              )}
            </div>
            <div
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              aria-label={`Messages with ${partner.username}`}
              className="pb-3"
            >
              {messages.map((message: Message, index) => {
                const outgoing = message.senderId === me?.id;
                const next: { senderId: string; createdAt: string } | undefined =
                  messages[index + 1] ??
                  (pending[0] && me ? { senderId: me.id, createdAt: pending[0].createdAt } : undefined);
                return (
                  <Fragment key={message.id}>
                    {separator(message.createdAt, messages[index - 1])}
                    <Bubble
                      outgoing={outgoing}
                      content={message.content}
                      createdAt={message.createdAt}
                      showTime={endsGroup(message, next)}
                      status={
                        outgoing && message.id === lastOutgoingId && pending.length === 0
                          ? message.isRead
                            ? "Seen"
                            : "Sent"
                          : undefined
                      }
                    />
                  </Fragment>
                );
              })}
              {pending.map((p, index) => (
                <Fragment key={p.clientId}>
                  {separator(p.createdAt, pending[index - 1] ?? messages.at(-1))}
                  <Bubble
                    outgoing
                    pending={p}
                    content={p.content}
                    createdAt={p.createdAt}
                    onRetry={() => deliver(p.clientId, p.content)}
                    onDiscard={() => setPending((prev) => prev.filter((x) => x.clientId !== p.clientId))}
                  />
                </Fragment>
              ))}
            </div>
          </>
        )}
      </div>

      <p role="status" className="min-h-0 shrink-0 px-4 text-sm text-muted empty:hidden">
        {typing ? `${partner.username} is typing…` : ""}
      </p>

      {forbidden ? null : (
        <form onSubmit={onSubmit} className="flex shrink-0 items-end gap-2 border-t border-border px-3 py-2">
          <div className="flex min-w-0 flex-1 flex-col rounded-2xl bg-surface-raised px-4 py-2.5 focus-within:ring-2 focus-within:ring-accent-ink">
            <textarea
              ref={textareaRef}
              aria-label="Message text"
              aria-describedby="dm-hint"
              rows={1}
              value={draft}
              maxLength={MAX_MESSAGE_LENGTH + 100}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Start a new message"
              className="max-h-40 w-full resize-none bg-transparent text-[15px] leading-5 text-fg outline-hidden placeholder:text-muted"
            />
            <span id="dm-hint" className="sr-only">
              Enter sends, Shift+Enter adds a new line.
            </span>
            {remaining < 100 && (
              <span
                aria-live="polite"
                className={cn("self-end pt-1 text-xs tabular-nums", remaining < 0 ? "text-danger" : "text-warning")}
              >
                {remaining < 0 ? `${-remaining} characters over the limit` : `${remaining} characters left`}
              </span>
            )}
          </div>
          <IconButton
            type="submit"
            label="Send message"
            icon={<Send size={18} />}
            tone="accent"
            size="lg"
            disabled={!draft.trim() || remaining < 0}
          />
        </form>
      )}
    </div>
  );
};

/** Messages from the same sender within 5 minutes form a group; only the last shows its time. */
const GROUP_GAP_MS = 5 * 60_000;
const endsGroup = (
  message: { senderId: string; createdAt: string },
  next: { senderId: string; createdAt: string } | undefined,
): boolean =>
  !next ||
  next.senderId !== message.senderId ||
  new Date(next.createdAt).getTime() - new Date(message.createdAt).getTime() > GROUP_GAP_MS ||
  dayKey(next.createdAt) !== dayKey(message.createdAt);

interface BubbleProps {
  outgoing: boolean;
  /** Show the time line (end of a group); always shown with a status or a pending state. */
  showTime?: boolean;
  content: string;
  createdAt: string;
  /** "Seen" / "Sent" under the last outgoing message. */
  status?: "Seen" | "Sent";
  pending?: PendingMessage;
  onRetry?: () => void;
  onDiscard?: () => void;
}

const Bubble = ({
  outgoing,
  showTime = true,
  content,
  createdAt,
  status,
  pending,
  onRetry,
  onDiscard,
}: BubbleProps) => {
  const failed = pending?.status === "failed";
  const meta = showTime || Boolean(status) || Boolean(pending);
  return (
    <div className={cn("flex flex-col py-0.5", outgoing ? "items-end" : "items-start")}>
      <span className="sr-only">{outgoing ? "You:" : "Them:"}</span>
      <p
        className={cn(
          "max-w-[85%] whitespace-pre-wrap wrap-break-word rounded-3xl px-4 py-2.5 text-[15px] leading-5 sm:max-w-[75%]",
          outgoing ? "rounded-br-md bg-accent text-accent-fg" : "rounded-bl-md bg-surface-raised text-fg",
          pending?.status === "sending" && "opacity-70",
          failed && "bg-danger-soft text-fg ring-1 ring-danger/60",
        )}
      >
        {content}
      </p>
      {failed ? (
        <div role="alert" className="mt-1 flex flex-wrap items-center justify-end gap-x-3 text-[13px] text-danger">
          <span className="flex items-center gap-1">
            <AlertCircle size={14} aria-hidden="true" /> Not sent{pending?.error ? `: ${pending.error}` : ""}
          </span>
          <button type="button" onClick={onRetry} className="font-semibold underline underline-offset-2">
            Retry
          </button>
          <button type="button" onClick={onDiscard} className="text-muted underline underline-offset-2">
            Delete
          </button>
        </div>
      ) : meta ? (
        <span className="mb-1.5 mt-1 px-1 text-[13px] text-muted">
          <time dateTime={createdAt} title={fullDateLabel(createdAt)}>
            {timeLabel(createdAt)}
          </time>
          {pending?.status === "sending" && " · Sending…"}
          {status && ` · ${status}`}
        </span>
      ) : (
        <span className="sr-only">
          <time dateTime={createdAt}>{timeLabel(createdAt)}</time>
        </span>
      )}
    </div>
  );
};

export default MessageThread;
