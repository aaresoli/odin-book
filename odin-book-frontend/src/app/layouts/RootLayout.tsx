import { Outlet, ScrollRestoration } from "react-router-dom";

/** Root layout: restores scroll on back/forward, starts new pages at the top (FE-21). */
const RootLayout = () => (
  <>
    <ScrollRestoration />
    <Outlet />
  </>
);

export default RootLayout;
