import { useId, useRef, useState, type FocusEvent, type FormEvent } from "react";
import { Search, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { MAX_SEARCH_QUERY_LENGTH, MIN_SEARCH_QUERY_LENGTH } from "@shared/schemas/common";
import { useUserSearchQuery } from "../features/social/hooks/useUsersQuery";
import UserAvatar from "../features/social/components/UserAvatar";
import useDebouncedValue from "../hooks/useDebouncedValue";
import { formatHandle } from "../utils/formatJoinDate";
import { IconButton } from "./ui/IconButton";

/**
 * Sidebar search: suggests people while typing; Enter opens Explore with `?q=` (FE-20).
 * The suggestions are plain links in a labelled region that closes on Escape or when focus
 * leaves the widget.
 */
const SearchBar = () => {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const debounced = useDebouncedValue(text.trim(), 250);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsId = useId();
  const { data, isFetching } = useUserSearchQuery(debounced, 6);
  const users = debounced.length >= MIN_SEARCH_QUERY_LENGTH ? (data?.users ?? []) : [];
  const showResults = open && text.trim().length >= MIN_SEARCH_QUERY_LENGTH;

  const reset = () => {
    setOpen(false);
    setText("");
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    navigate(`/explore?q=${encodeURIComponent(value)}`);
    reset();
    inputRef.current?.blur();
  };

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  };

  return (
    <div className="relative mx-4 mt-2" onBlur={onBlur}>
      <form role="search" aria-label="Search Odin Book" onSubmit={onSubmit} className="relative">
        <Search
          size={17}
          aria-hidden="true"
          className={`absolute left-4 top-1/2 -translate-y-1/2 ${open ? "text-accent" : "text-muted"}`}
        />
        <input
          ref={inputRef}
          type="search"
          aria-label="Search"
          aria-controls={showResults ? resultsId : undefined}
          aria-expanded={showResults}
          autoComplete="off"
          enterKeyHint="search"
          maxLength={MAX_SEARCH_QUERY_LENGTH}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              if (text) setText("");
              else inputRef.current?.blur();
              setOpen(false);
            }
          }}
          placeholder="Search"
          className="h-11 w-full rounded-full border border-transparent bg-surface-raised pl-11 pr-10 text-[15px] text-fg outline-none placeholder:text-muted focus:border-accent focus:bg-black [&::-webkit-search-cancel-button]:hidden"
        />
        {text && (
          <IconButton
            label="Clear search"
            icon={<X size={14} />}
            size="sm"
            className="absolute right-1.5 top-1/2 -translate-y-1/2"
            onClick={() => {
              setText("");
              inputRef.current?.focus();
            }}
          />
        )}
      </form>

      {showResults && (
        <div
          id={resultsId}
          role="region"
          aria-label="Search suggestions"
          className="absolute z-20 mt-2 max-h-[70vh] w-full overflow-y-auto rounded-2xl border border-border bg-black py-1 shadow-elevated"
        >
          <Link
            to={`/explore?q=${encodeURIComponent(text.trim())}`}
            onClick={reset}
            className="flex items-center gap-3 border-b border-border px-4 py-3 text-[15px] text-fg hover:bg-surface"
          >
            <Search size={18} aria-hidden="true" className="text-muted" />
            <span className="truncate">
              Search for &quot;<span className="font-semibold">{text.trim()}</span>&quot;
            </span>
          </Link>
          {users.length > 0 ? (
            <ul aria-label="People">
              {users.map((u) => (
                <li key={u.id}>
                  <Link
                    to={`/${u.handler}`}
                    onClick={reset}
                    className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface"
                  >
                    <UserAvatar user={u} size={40} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[15px] font-bold text-fg">{u.username}</span>
                      <span className="truncate text-[15px] text-muted">{formatHandle(u.handler)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p aria-live="polite" className="px-4 py-3 text-sm text-muted">
              {isFetching || debounced !== text.trim() ? "Searching…" : "No people match. Press Enter to search posts."}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default SearchBar;
