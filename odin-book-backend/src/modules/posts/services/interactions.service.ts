/**
 * Like / repost / bookmark (D6, K4, SEC-16, BE-30): idempotent set/unset that return the
 * resulting state and the trigger-maintained counter.
 *
 * Each change is ONE database round trip: the `odin_set_interaction` function (migration
 * 20261203000400_interaction_function) applies the visibility rules, takes the user-pair lock and
 * re-checks blocks under it (R1-03), writes the row idempotently, creates/removes the
 * notification (deduped by unique indexes) and returns the counter. The notification event is
 * published after the statement commits.
 */
import { Prisma } from "@prisma/client";
import prisma from "../../../db/prisma.js";
import { sql } from "../../../db/sql.js";
import { AppError } from "../../../lib/AppError.js";
import { publishAfterCommit } from "../../notifications/notify.js";

export type InteractionKind = "like" | "repost" | "bookmark";

export interface InteractionState {
  active: boolean;
  count: number;
}

const exists = async (kind: InteractionKind, userId: string, postId: string): Promise<boolean> => {
  switch (kind) {
    case "like":
      return (await prisma.like.count({ where: { userId, postId } })) > 0;
    case "repost":
      return (await prisma.repost.count({ where: { userId, postId } })) > 0;
    case "bookmark":
      return (await prisma.bookmark.count({ where: { userId, postId } })) > 0;
  }
};

type SetInteractionRow = {
  status: "ok" | "not_found" | "forbidden";
  post_count: number;
  notification_id: string | null;
  recipient_id: string | null;
};

const setInteraction = (viewerId: string, postId: string, kind: InteractionKind, active: boolean) =>
  publishAfterCommit(async (outbox): Promise<InteractionState> => {
    const [row] = await sql<SetInteractionRow>(
      Prisma.sql`SELECT * FROM odin_set_interaction(${kind}, ${active}, ${viewerId}, ${postId})`,
      { name: "set-interaction" },
    );
    if (!row || row.status === "not_found") throw AppError.notFound("Post not found");
    if (row.status === "forbidden") throw AppError.forbidden("You can't interact with this account");
    if (row.notification_id && row.recipient_id) {
      outbox.add(row.recipient_id, "notification", {
        notificationId: row.notification_id,
        type: kind === "like" ? "LIKE" : "REPOST",
      });
    }
    return { active, count: row.post_count };
  });

/**
 * Sets the interaction (no-op when already set). The post must be visible and its author
 * interactable (D8): 404 when hidden or missing, 403 when a block appears concurrently.
 */
export const addInteraction = (viewerId: string, postId: string, kind: InteractionKind): Promise<InteractionState> =>
  setInteraction(viewerId, postId, kind, true);

/**
 * Removes the interaction (no-op when absent). Allowed even when the post is now hidden
 * (e.g. after a block) so users can always undo; 404 only when the post does not exist.
 */
export const removeInteraction = (viewerId: string, postId: string, kind: InteractionKind): Promise<InteractionState> =>
  setInteraction(viewerId, postId, kind, false);

/** Legacy toggle (`POST /:id/likes|reposts|bookmarks`): flips the current state idempotently. */
export async function toggleInteraction(
  viewerId: string,
  postId: string,
  kind: InteractionKind,
): Promise<InteractionState> {
  const active = await exists(kind, viewerId, postId);
  return active ? removeInteraction(viewerId, postId, kind) : addInteraction(viewerId, postId, kind);
}

/** Wire shapes: `{ liked, likeCount }`, `{ reposted, repostCount }`, `{ bookmarked, bookmarkCount }`. */
export const toInteractionResponse = (kind: InteractionKind, state: InteractionState) => {
  switch (kind) {
    case "like":
      return { liked: state.active, likeCount: state.count };
    case "repost":
      return { reposted: state.active, repostCount: state.count };
    case "bookmark":
      return { bookmarked: state.active, bookmarkCount: state.count };
  }
};
