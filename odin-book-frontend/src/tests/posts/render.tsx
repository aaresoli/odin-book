import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ComposerProvider } from "../../features/posts/context/ComposerContext";
import GlobalComposer from "../../features/posts/components/GlobalComposer";
import { BlockDialogProvider } from "../../features/social/context/BlockDialogContext";
import { createTestQueryClient } from "../utils";

export const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
};

/** Renders `ui` at `path` with query client, router, composer provider and the global composer. */
export const renderPosts = (
  ui: ReactElement,
  {
    path = "/",
    route = "*",
    queryClient = createTestQueryClient(),
  }: { path?: string; route?: string; queryClient?: QueryClient } = {},
) => {
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <ComposerProvider>
          <BlockDialogProvider>
            <Routes>
              <Route path={route} element={ui} />
            </Routes>
            <GlobalComposer />
            <LocationProbe />
          </BlockDialogProvider>
        </ComposerProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, queryClient };
};
