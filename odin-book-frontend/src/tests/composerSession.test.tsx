import { describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import AuthContext, { type AuthContextValue } from "../features/auth/context/AuthContext";
import { ComposerProvider, useComposer } from "../features/posts/context/ComposerContext";
import { demoUser, regularUser } from "./mocks/fixtures";
import { makePost } from "./mocks/posts";

const Probe = () => {
  const { isOpen, quotedPost, open } = useComposer();
  return (
    <button type="button" onClick={() => open({ quotedPost: makePost({ content: "quoted" }) })}>
      {isOpen ? `open: ${quotedPost?.content}` : "closed"}
    </button>
  );
};

const app = (user: AuthContextValue["user"]) => (
  <AuthContext.Provider value={{ user } as AuthContextValue}>
    <ComposerProvider>
      <Probe />
    </ComposerProvider>
  </AuthContext.Provider>
);

describe("ComposerProvider", () => {
  it.each([
    ["the session ends", null],
    ["another user signs in", demoUser],
  ])("closes the composer when %s", (_name, next) => {
    const { rerender } = render(app(regularUser));
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("button")).toHaveTextContent("open: quoted");
    // A refreshed copy of the same user is not a new session.
    rerender(app({ ...regularUser }));
    expect(screen.getByRole("button")).toHaveTextContent("open: quoted");
    rerender(app(next));
    expect(screen.getByRole("button")).toHaveTextContent("closed");
  });
});
