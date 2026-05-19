import { useEffect, useRef, useState } from "react";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import usePostDelete from "../hooks/usePostDelete";
import usePostEdit from "../hooks/usePostEdit";
import { Modal } from "./ui/Modal";

const MAX_POST_LENGTH = 300;

interface DeleteBtnProps {
  postId: string;
  userId: string;
  content?: string | null;
  parentPostId?: string;
  isParentPost?: boolean;
  handler?: string;
}

export default function DeleteBtn({
  postId,
  userId,
  content,
  parentPostId,
  isParentPost,
  handler,
}: DeleteBtnProps) {
  const [showDropdown, setShowDropdown] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [draft, setDraft] = useState(content ?? "");
  const deleteMutation = usePostDelete();
  const editMutation = usePostEdit();
  const navigate = useNavigate();
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showDropdown) return undefined;
    const onClickOutside = (event: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [showDropdown]);

  useEffect(() => {
    if (editOpen) setDraft(content ?? "");
  }, [editOpen, content]);

  const handleDelete = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setShowDropdown(false);
    deleteMutation.mutate({
      postId,
      authorId: userId,
      parentPostId,
      handler,
    });
    if (isParentPost) navigate("/home");
  };

  const openEdit = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setShowDropdown(false);
    setEditOpen(true);
  };

  const handleSaveEdit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;

    editMutation.mutate(
      { postId, content: trimmed, parentPostId, handler },
      { onSuccess: () => setEditOpen(false) },
    );
  };

  return (
    <>
      <div className="relative ml-auto" ref={wrapperRef}>
        <button
          type="button"
          aria-label="Post options"
          className="rounded-full p-1 hover:bg-white/10"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setShowDropdown((prev) => !prev);
          }}
        >
          <MoreHorizontal className="text-gray-secondary" size={18} />
        </button>

        {showDropdown && (
          <div className="absolute right-0 z-30 mt-2 w-44 overflow-hidden rounded-xl border border-white/10 bg-black shadow-lg">
            <button
              type="button"
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold hover:bg-white/5"
              onClick={openEdit}
            >
              <Pencil size={16} />
              <span>Edit</span>
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-red-500 hover:bg-white/5"
              onClick={handleDelete}
            >
              <Trash2 size={16} />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>

      <Modal
        open={editOpen}
        onOpenChange={setEditOpen}
        title="Edit post"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4 p-1">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={MAX_POST_LENGTH}
            rows={5}
            className="w-full resize-none rounded-2xl border border-white/10 bg-zinc-900 p-4 text-[15px] text-white outline-none focus:border-btn-blue"
            aria-label="Edit post content"
          />
          <div className="flex items-center justify-between text-sm text-gray-secondary">
            <span>{MAX_POST_LENGTH - draft.length} characters left</span>
            <button
              type="submit"
              disabled={!draft.trim() || editMutation.isPending}
              className="rounded-full bg-white px-5 py-2 font-bold text-black disabled:opacity-50"
            >
              {editMutation.isPending ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}