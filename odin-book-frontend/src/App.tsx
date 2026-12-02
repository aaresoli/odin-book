import { RouterProvider } from "react-router-dom";
import { Toaster } from "sonner";
import router from "./app/router";
import { ROUTER_PROVIDER_FUTURE } from "./app/routerFuture";

function App() {
  return (
    <>
      <RouterProvider router={router} future={ROUTER_PROVIDER_FUTURE} />
      <Toaster
        position="bottom-center"
        theme="dark"
        offset={24}
        mobileOffset={{ bottom: "calc(4.5rem + env(safe-area-inset-bottom))" }}
        toastOptions={{
          classNames: {
            toast:
              "!rounded-2xl !border !border-border !bg-surface-raised !text-fg !shadow-elevated !font-sans",
            description: "!text-muted",
            actionButton: "!bg-accent !text-accent-fg !font-semibold !rounded-full",
            cancelButton: "!bg-white/10 !text-fg !rounded-full",
          },
        }}
      />
    </>
  );
}

export default App;
