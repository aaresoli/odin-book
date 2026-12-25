-- Like / repost / bookmark as ONE round trip (D6, D8, K4, SEC-16, BE-30).
--
-- Same rules as the former multi-statement Prisma transaction, executed server-side:
-- * add: the post must be visible to the viewer (live; author not blocked either way, not muted)
--   else 'not_found'; for someone else's post the user-pair advisory lock is taken (the same key
--   as lib/relationships.ts lockUserPairs: namespace 4203001, hashtext of the two ids joined by
--   '|' in byte order) and the block is re-checked under it ('forbidden'), so a concurrent block
--   can't slip in. The row is inserted idempotently; a new like/repost notifies the author
--   unless the author mutes the viewer (dedupe by the unique notification indexes).
-- * remove: 'not_found' only when the post does not exist (undo stays possible after a block);
--   deletes the row and the notification it caused.
-- Returns the trigger-maintained counter read after the change, and the created notification
-- (for the realtime publish after commit). Each statement of a plpgsql function takes a fresh
-- snapshot under READ COMMITTED, so the re-check after the lock sees committed blocks.
CREATE OR REPLACE FUNCTION odin_set_interaction(p_kind text, p_active boolean, p_viewer text, p_post text)
RETURNS TABLE (status text, post_count integer, notification_id text, recipient_id text)
LANGUAGE plpgsql AS $$
DECLARE
  v_author text;
  v_changed integer := 0;
  v_name text;
  v_notification text;
BEGIN
  IF p_kind NOT IN ('like', 'repost', 'bookmark') THEN
    RAISE EXCEPTION 'unknown interaction kind %', p_kind;
  END IF;

  IF p_active THEN
    SELECT p."authorId" INTO v_author
    FROM "Post" p
    WHERE p.id = p_post
      AND p."deletedAt" IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM "Block" b
        WHERE (b."blockerId" = p_viewer AND b."blockedUserId" = p."authorId")
           OR (b."blockerId" = p."authorId" AND b."blockedUserId" = p_viewer))
      AND NOT EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId" = p_viewer AND m."mutedUserId" = p."authorId");
    IF v_author IS NULL THEN
      RETURN QUERY SELECT 'not_found'::text, 0, NULL::text, NULL::text;
      RETURN;
    END IF;

    IF v_author <> p_viewer THEN
      PERFORM pg_advisory_xact_lock(4203001, hashtext(
        CASE WHEN p_viewer COLLATE "C" < v_author COLLATE "C"
             THEN p_viewer || '|' || v_author ELSE v_author || '|' || p_viewer END));
      IF EXISTS (
        SELECT 1 FROM "Block" b
        WHERE (b."blockerId" = p_viewer AND b."blockedUserId" = v_author)
           OR (b."blockerId" = v_author AND b."blockedUserId" = p_viewer)) THEN
        RETURN QUERY SELECT 'forbidden'::text, 0, NULL::text, NULL::text;
        RETURN;
      END IF;
    END IF;

    IF p_kind = 'like' THEN
      INSERT INTO "Like" ("userId", "postId") VALUES (p_viewer, p_post) ON CONFLICT DO NOTHING;
    ELSIF p_kind = 'repost' THEN
      INSERT INTO "Repost" (id, "userId", "postId") VALUES (gen_random_uuid()::text, p_viewer, p_post) ON CONFLICT DO NOTHING;
    ELSE
      INSERT INTO "Bookmark" ("userId", "postId") VALUES (p_viewer, p_post) ON CONFLICT DO NOTHING;
    END IF;
    GET DIAGNOSTICS v_changed = ROW_COUNT;

    IF v_changed > 0 AND p_kind <> 'bookmark' AND v_author <> p_viewer
       AND NOT EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId" = v_author AND m."mutedUserId" = p_viewer) THEN
      SELECT u.username INTO v_name FROM "User" u WHERE u.id = p_viewer;
      INSERT INTO "Notification" (id, "userId", type, "relatedUserId", "postId", content)
      VALUES (
        gen_random_uuid()::text, v_author,
        (CASE p_kind WHEN 'like' THEN 'LIKE' ELSE 'REPOST' END)::"NotificationType",
        p_viewer, p_post,
        COALESCE(v_name, 'Someone') || CASE p_kind WHEN 'like' THEN ' liked your post' ELSE ' reposted your post' END)
      ON CONFLICT DO NOTHING
      RETURNING id INTO v_notification;
    END IF;
  ELSE
    PERFORM 1 FROM "Post" p WHERE p.id = p_post;
    IF NOT FOUND THEN
      RETURN QUERY SELECT 'not_found'::text, 0, NULL::text, NULL::text;
      RETURN;
    END IF;
    IF p_kind = 'like' THEN
      DELETE FROM "Like" WHERE "userId" = p_viewer AND "postId" = p_post;
      DELETE FROM "Notification" WHERE type = 'LIKE' AND "relatedUserId" = p_viewer AND "postId" = p_post;
    ELSIF p_kind = 'repost' THEN
      DELETE FROM "Repost" WHERE "userId" = p_viewer AND "postId" = p_post;
      DELETE FROM "Notification" WHERE type = 'REPOST' AND "relatedUserId" = p_viewer AND "postId" = p_post;
    ELSE
      DELETE FROM "Bookmark" WHERE "userId" = p_viewer AND "postId" = p_post;
    END IF;
  END IF;

  RETURN QUERY
    SELECT 'ok'::text,
           CASE p_kind WHEN 'like' THEN p."likeCount" WHEN 'repost' THEN p."repostCount" ELSE p."bookmarkCount" END,
           v_notification,
           CASE WHEN v_notification IS NULL THEN NULL ELSE v_author END
    FROM "Post" p WHERE p.id = p_post;
END;
$$;
