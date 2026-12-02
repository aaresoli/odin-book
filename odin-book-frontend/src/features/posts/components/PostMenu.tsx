import { useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Flag, Link2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { Post } from "@shared/types";
import { IconButton } from "../../../components/ui/IconButton";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { useDeletePost } from "../hooks/usePostMutations";
import EditPostDialog from "./EditPostDialog";
import ReportPostDialog from "./ReportPostDialog";
import { copyPostLink } from "./shareLink";

export const menuContentClass =
  "z-overlay min-w-[220px] overflow-hidden rounded-xl border border-border bg-black py-1 shadow-elevated data-[state=open]:animate-fade-in";
export const menuItemClass =
  "flex cursor-pointer select-none items-center gap-3 px-4 py-3 text-[15px] font-semibold text-fg outline-none data-[highlighted]:bg-surface-hover data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

interface PostMenuProps {
  post: Post;
  isOwn: boolean;
  /** Called after a successful delete (e.g. leave the post's page). */
  onDeleted?: () => void;
}

/**
 * The post's ⋯ menu (UX-23): a real Radix menu (arrow keys, Escape, focus return). Own posts:
 * Edit / Delete (confirmed, UX-16). Others: Report (with a reason). Everyone: Copy link.
 * Dialogs are siblings of the menu and portal out; the card ignores clicks from portals (FE-06).
 */
const PostMenu = ({ post, isOwn, onDeleted }: PostMenuProps) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<"edit" | "delete" | "report" | null>(null);
  const deleteMutation = useDeletePost();

  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <IconButton
            ref={triggerRef}
            label="More options"
            icon={<MoreHorizontal size={18} />}
            size="sm"
            className="text-muted hover:bg-accent-soft hover:text-accent data-[state=open]:bg-accent-soft data-[state=open]:text-accent"
          />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass} loop>
            {isOwn ? (
              <>
                <DropdownMenu.Item className={menuItemClass} onSelect={() => setDialog("edit")}>
                  <Pencil size={18} aria-hidden="true" />
                  Edit post
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className={`${menuItemClass} text-danger`}
                  onSelect={() => setDialog("delete")}
                >
                  <Trash2 size={18} aria-hidden="true" />
                  Delete post
                </DropdownMenu.Item>
              </>
            ) : (
              <DropdownMenu.Item className={menuItemClass} onSelect={() => setDialog("report")}>
                <Flag size={18} aria-hidden="true" />
                Report post
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item className={menuItemClass} onSelect={() => void copyPostLink(post)}>
              <Link2 size={18} aria-hidden="true" />
              Copy link
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {dialog === "edit" && (
        <EditPostDialog post={post} open onOpenChange={close} returnFocusRef={triggerRef} />
      )}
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
