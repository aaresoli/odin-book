import { useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Ban, Flag, Link2, MoreHorizontal, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import type { ProfileUser } from "@shared/types";
import { IconButton } from "../../../components/ui/IconButton";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { useBlockMutation, useMuteMutation } from "../hooks/useSafetyMutation";
import ReportUserDialog from "./ReportUserDialog";

const itemClass =
  "flex cursor-pointer select-none items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-semibold text-fg outline-none data-[highlighted]:bg-white/[0.08]";

/**
 * ⋯ menu on another user's profile (UX-08): copy link, mute/unmute (undo toast), block/unblock
 * (block asks first) and report (asks for a reason).
 */
const ProfileActionsMenu = ({ profile }: { profile: ProfileUser }) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const muteMutation = useMuteMutation();
  const blockMutation = useBlockMutation();
  const { muting, blocking } = profile.relationship;
  const target = { userId: profile.id, handler: profile.handler };

  const copyLink = async () => {
    const url = `${window.location.origin}/${profile.handler}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link", { description: url });
    }
  };

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <IconButton
            ref={triggerRef}
            label={`More actions for @${profile.handler}`}
            icon={<MoreHorizontal size={18} />}
            size="md"
            className="border border-border-strong"
          />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            className="z-overlay min-w-[240px] rounded-2xl border border-border bg-black p-1.5 shadow-elevated data-[state=open]:animate-fade-in"
          >
            <DropdownMenu.Item className={itemClass} onSelect={() => void copyLink()}>
              <Link2 size={18} aria-hidden="true" /> Copy link to profile
            </DropdownMenu.Item>
            {!blocking && (
              <DropdownMenu.Item
                className={itemClass}
                onSelect={() => muteMutation.mutate({ ...target, muting: !muting })}
              >
                {muting ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
                {muting ? "Unmute" : "Mute"} @{profile.handler}
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item
              className={itemClass}
              onSelect={() => (blocking ? blockMutation.mutate({ ...target, blocking: false }) : setConfirmBlock(true))}
            >
              <Ban size={18} aria-hidden="true" /> {blocking ? "Unblock" : "Block"} @{profile.handler}
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-border" />
            <DropdownMenu.Item className={`${itemClass} text-danger`} onSelect={() => setReportOpen(true)}>
              <Flag size={18} aria-hidden="true" /> Report @{profile.handler}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <ConfirmDialog
        open={confirmBlock}
        onOpenChange={(open) => {
          if (!blockMutation.isPending) setConfirmBlock(open);
        }}
        title={`Block @${profile.handler}?`}
        description="They won't be able to follow you, message you or see your posts, and you won't see theirs. Any follows between you are removed."
        confirmLabel="Block"
        tone="danger"
        loading={blockMutation.isPending}
        onConfirm={() =>
          blockMutation.mutate({ ...target, blocking: true }, { onSettled: () => setConfirmBlock(false) })
        }
      />
      <ReportUserDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        user={{ id: profile.id, handler: profile.handler }}
        returnFocusRef={triggerRef}
      />
    </>
  );
};

export default ProfileActionsMenu;
