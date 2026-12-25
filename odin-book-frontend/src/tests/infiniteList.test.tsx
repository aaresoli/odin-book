import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import InfiniteList from "../components/InfiniteList";

type Callback = (entries: Array<{ isIntersecting: boolean }>) => void;
const observers: Callback[] = [];

class FakeIntersectionObserver {
  constructor(callback: Callback) {
    observers.push(callback);
  }
  observe() {}
  disconnect() {}
  unobserve() {}
  takeRecords() {
    return [];
  }
}

const items = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}` }));
const renderList = (props: Partial<Parameters<typeof InfiniteList<{ id: string }>>[0]> = {}) =>
  render(
    <MemoryRouter>
      <InfiniteList
        items={items}
        renderItem={(item) => <article>{item.id}</article>}
        fetchNextPage={vi.fn()}
        {...props}
      />
    </MemoryRouter>,
  );

describe("InfiniteList", () => {
  afterEach(() => {
    observers.length = 0;
    vi.unstubAllGlobals();
  });

  it("renders every loaded row (a screenful first, the rest right after)", async () => {
    renderList();
    expect(await screen.findAllByRole("article")).toHaveLength(20);
  });

  it("loads the next page when the end comes into range, and again if it stays in range", async () => {
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
    const fetchNextPage = vi.fn();
    const { rerender } = renderList({ hasNextPage: true, fetchNextPage });
    await screen.findAllByRole("article");
    expect(observers).toHaveLength(1);

    act(() => observers[0]([{ isIntersecting: true }]));
    expect(fetchNextPage).toHaveBeenCalledTimes(1);

    // While a page is loading nothing else is requested; once it lands with the end still in
    // range, the next one is.
    const list = (more: { id: string }[], fetching: boolean) => (
      <MemoryRouter>
        <InfiniteList
          items={more}
          renderItem={(item) => <article>{item.id}</article>}
          hasNextPage
          isFetchingNextPage={fetching}
          fetchNextPage={fetchNextPage}
        />
      </MemoryRouter>
    );
    rerender(list(items, true));
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
    rerender(list([...items, { id: "p20" }], false));
    expect(fetchNextPage).toHaveBeenCalledTimes(2);
  });

  it("shows the end text only when there is nothing more", async () => {
    renderList({ hasNextPage: false, endText: "You're all caught up" });
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
  });
});
