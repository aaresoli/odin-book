import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import type { UserListItem } from "@shared/types";
import { Modal } from "../../../components/ui/Modal";
import Spinner from "../../../components/Spinner";
import useDebouncedValue from "../../../hooks/useDebouncedValue";
import useAuth from "../../auth/context/useAuth";
import { useSuggestedUsersQuery, useUserSearchQuery } from "../../social/hooks/useUsersQuery";
import UserAvatar from "../../social/components/UserAvatar";
import { formatHandle } from "../../../utils/formatJoinDate";

interface NewMessageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Pick someone to message: search people, or choose a suggestion. */
const NewMessageDialog = ({ open, onOpenChange }: NewMessageDialogProps) => {
  const navigate = useNavigate();
  const { user: me } = useAuth();
  const [query, setQuery] = useState("");
  const debounced = useDebouncedValue(query.trim(), 250);
  const searching = debounced.length >= 2;
  const search = useUserSearchQuery(debounced, 12);
  const suggested = useSuggestedUsersQuery(8);
  const users: UserListItem[] = ((searching ? search.data?.users : suggested.data?.users) ?? []).filter(
    (u) => u.id !== me?.id,
  );
  const loading = searching ? search.isFetching && !search.data : suggested.isPending;

  const choose = (user: UserListItem) => {
    onOpenChange(false);
    setQuery("");
    void navigate(`/messages/${user.handler}`);
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="New message" mobile="fullscreen" maxWidth="sm:max-w-lg">
      <div className="relative mt-3">
        <Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Search people"
          placeholder="Search people"
          autoComplete="off"
          className="field rounded-full pl-9"
        />
      </div>
      <h2 className="mt-4 px-1 text-sm font-semibold text-muted">{searching ? "People" : "Suggested"}</h2>
      <div aria-live="polite" className="mt-1 min-h-[120px]">
        {loading ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : users.length === 0 ? (
          <p className="px-1 py-6 text-center text-sm text-muted">
            {searching ? `No people match "${debounced}".` : "Search for someone by name or @handle."}
          </p>
        ) : (
          <ul className="-mx-1">
            {users.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => choose(u)}
                  className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-surface"
                >
                  <UserAvatar user={u} size={40} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-bold text-fg">{u.username}</span>
                    <span className="truncate text-sm text-muted">{formatHandle(u.handler)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
};

export default NewMessageDialog;
