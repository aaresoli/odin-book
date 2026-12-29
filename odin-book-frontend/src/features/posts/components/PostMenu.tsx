import { useRef, useState } from "react";
import { Ban, Flag, Link2, MoreHorizontal, Pencil, Trash2, VolumeX } from "lucide-react";
import type { Post } from "@shared/types";
import { IconButton } from "../../../components/ui/IconButton";
import { LazyMenu } from "../../../components/ui/LazyMenu";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { useConfirmBlock } from "../../social/context/BlockDialogContext";
import { useMuteMutation } from "../../social/hooks/useSafetyMutation";
import { useDeletePost } from "../hooks/usePostMutations";
import EditPostDialog from "./EditPostDialog";
import ReportPostDialog from "./ReportPostDialog";
import { copyPostLink } from "./shareLink";

export const menuContentClass =
  "z-overlay min-w-[220px] overflow-hidden rounded-xl border border-border bg-bg py-1 shadow-elevated data-[state=open]:animate-fade-in";
export const menuItemClass =
  "flex cursor-pointer select-none items-center gap-3 px-4 py-3 text-[15px] font-semibold text-fg outline-hidden data-highlighted:bg-surface-hover data-disabled:cursor-not-allowed data-disabled:opacity-50";

interface PostMenuProps {
  post: Post;
  isOwn: boolean;
  /** Called after a successful delete (e.g. leave the post's page). */
  onDeleted?: () => void;
}

/**
 * The post's ⋯ menu (UX-23): a real Radix menu (arrow keys, Escape, focus return). Own posts:
 * Edit / Delete (confirmed, UX-16). Others: Mute (undo toast), Block (confirmed) and Report
 * (with a reason). Everyone: Copy link. A post doesn't say whether its author is muted already, so
 * undoing either is left to their profile and Settings.
 * Dialogs are siblings of the menu and portal out; the card ignores clicks from portals (FE-06).
 * The block dialog is the layout's, because blocking removes this card.
 */
const PostMenu = ({ post, isOwn, onDeleted }: PostMenuProps) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<"edit" | "delete" | "report" | null>(null);
  const deleteMutation = useDeletePost();
  const muteMutation = useMuteMutation();
  const confirmBlock = useConfirmBlock();
  const { author } = post;

  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <>
      <LazyMenu
        modal={false}
        contentProps={{ align: "end", sideOffset: 4, className: menuContentClass, loop: true }}
        trigger={
          <IconButton
            ref={triggerRef}
            label="More options"
            icon={<MoreHorizontal size={18} />}
            size="sm"
            className="text-muted hover:bg-accent-soft hover:text-accent-ink data-[state=open]:bg-accent-soft data-[state=open]:text-accent-ink"
          />
        }
      >
        {(DropdownMenu) => (
          <>
            {isOwn ? (
              <>
                <DropdownMenu.Item className={menuItemClass} onSelect={() => setDialog("edit")}>
                  <Pencil size={18} aria-hidden="true" />
                  Edit post
                </DropdownMenu.Item>
                <DropdownMenu.Item className={`${menuItemClass} text-danger`} onSelect={() => setDialog("delete")}>
                  <Trash2 size={18} aria-hidden="true" />
                  Delete post
                </DropdownMenu.Item>
              </>
            ) : (
              <>
                <DropdownMenu.Item
                  className={menuItemClass}
                  onSelect={() => muteMutation.mutate({ userId: author.id, handler: author.handler, muting: true })}
                >
                  <VolumeX size={18} aria-hidden="true" />
                  Mute @{author.handler}
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className={menuItemClass}
                  onSelect={() => confirmBlock({ user: author, triggerRef, triggerGoesAway: true })}
                >
                  <Ban size={18} aria-hidden="true" />
                  Block @{author.handler}
                </DropdownMenu.Item>
                <DropdownMenu.Item className={menuItemClass} onSelect={() => setDialog("report")}>
                  <Flag size={18} aria-hidden="true" />
                  Report post
                </DropdownMenu.Item>
              </>
            )}
            <DropdownMenu.Item className={menuItemClass} onSelect={() => void copyPostLink(post)}>
              <Link2 size={18} aria-hidden="true" />
              Copy link
            </DropdownMenu.Item>
          </>
        )}
      </LazyMenu>

      {dialog === "edit" && <EditPostDialog post={post} open onOpenChange={close} returnFocusRef={triggerRef} />}
      {dialog === "report" && (
        <ReportPostDialog postId={post.id} open onOpenChange={close} returnFocusRef={triggerRef} />
      )}
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={close}
        title="Delete post?"
        description="This can't be undone. It will be removed from your profile, the timelines of anyone following you, and search results."
        confirmLabel="Delete"
        tone="danger"
        loading={deleteMutation.isPending}
        onConfirm={() =>
          deleteMutation.mutate(post, {
            onSuccess: () => {
              setDialog(null);
              onDeleted?.();
            },
            onError: () => setDialog(null),
          })
        }
      />
    </>
  );
};

export default PostMenu;
