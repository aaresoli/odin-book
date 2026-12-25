import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useUserSearchQuery } from "../features/social/hooks/useUsersQuery";
import useDebouncedValue from "../hooks/useDebouncedValue";
import { formatHandle } from "../utils/formatJoinDate";

const SearchBar = () => {
  const [filter, setFilter] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const debouncedFilter = useDebouncedValue(filter.trim(), 250);
  const navigate = useNavigate();
  const searchRef = useRef<HTMLDivElement>(null);
  const { data } = useUserSearchQuery(debouncedFilter);
  const filteredUsers = data?.users ?? [];

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = filter.trim();
    if (trimmed.length === 0) return;
    navigate(`/explore?search=${encodeURIComponent(trimmed)}`);
    setShowDropdown(false);
    setFilter("");
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchRef.current &&
        !searchRef.current.contains(event.target as Node)
      ) {
        setShowDropdown(false);
        setFilter("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className="relative mx-4 mt-3" ref={searchRef}>
      <form onSubmit={handleSubmit}>
        <label htmlFor="users" className="sr-only">
          Search
        </label>
        <Search
          size={17}
          className="absolute left-3 top-4"
          color={showDropdown ? "#1d9bf0" : "#71767B"}
        />
        <input
          id="users"
          name="users"
          type="search"
          autoComplete="off"
          aria-expanded={showDropdown}
          aria-controls="search-suggestions"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          onFocus={() => setShowDropdown(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setShowDropdown(false);
          }}
          placeholder="Search"
          className="h-12 w-full rounded-full border border-[#202327] bg-[#202327] px-9 text-base text-white outline-none placeholder:text-gray-secondary focus:border-btn-blue focus:bg-black"
        />
      </form>

      {showDropdown && (
        <div className="absolute z-10 mt-2 max-h-[80vh] w-full overflow-hidden rounded-2xl border border-white/10 bg-black shadow-xl">
          <ul id="search-suggestions">
            {filter.trim().length >= 2 ? (
              <>
                <li>
                  <button
                    type="button"
                    className="w-full border-b border-white/10 px-4 py-3 text-left text-sm font-medium text-white hover:bg-white/5"
                    onClick={() => {
                      navigate(`/explore?search=${encodeURIComponent(filter.trim())}`);
                      setShowDropdown(false);
                      setFilter("");
                    }}
                  >
                    Search for &quot;{filter}&quot;
                  </button>
                </li>
                {filteredUsers.map((u) => (
                  <li key={u.id}>
                    <Link
                      to={`/${u.handler}`}
                      onClick={() => {
                        setShowDropdown(false);
                        setFilter("");
                      }}
                      className="flex items-center justify-between px-4 py-3 transition-colors hover:bg-white/5"
                    >
                      <div className="flex items-center gap-3">
                        <div className="shrink-0">
                          {u.avatar ? (
                            <img
                              src={u.avatar}
                              alt={u.username}
                              loading="lazy"
                              decoding="async"
                              className="h-10 w-10 rounded-full object-cover"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-base text-gray-secondary">
                              {u.username[0]}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col">
                          <span className="text-sm font-bold text-white hover:underline">
                            {u.username}
                          </span>
                          <span className="text-sm text-gray-secondary">
                            {formatHandle(u.handler)}
                          </span>
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
                {filteredUsers.length === 0 && (
                  <li className="px-4 py-4 text-sm text-gray-secondary">
                    No people matched. Try the full search for posts and hashtags.
                  </li>
                )}
              </>
            ) : (
              <li className="flex h-24 p-5 text-sm text-gray-secondary">
                Type at least 2 characters to search for people, posts, or keywords
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
};

export default SearchBar;
