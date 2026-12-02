/**
 * React Router v7 behaviour opted into ahead of the upgrade (D12): keeps the app warning-free on
 * 6.30 and makes the eventual `react-router` 7 swap a no-op. Tests use the same flags.
 */
export const DATA_ROUTER_FUTURE = {
  v7_fetcherPersist: true,
  v7_normalizeFormMethod: true,
  v7_partialHydration: true,
  v7_relativeSplatPath: true,
  v7_skipActionErrorRevalidation: true,
} as const;

/** For `<RouterProvider future>`. */
export const ROUTER_PROVIDER_FUTURE = { v7_startTransition: true } as const;

/** For component routers (`<MemoryRouter>`/`<BrowserRouter>`) used in tests. */
export const COMPONENT_ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true } as const;
