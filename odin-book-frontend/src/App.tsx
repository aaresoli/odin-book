import { RouterProvider } from "react-router-dom";
import { Toaster } from "sonner";
import router from "./app/router";

function App() {
  return (
    <>
      <RouterProvider router={router} />
      <Toaster
        position="bottom-center"
        theme="dark"
        toastOptions={{
          classNames: {
            toast:
              "bg-zinc-900 border border-white/10 text-white shadow-xl rounded-2xl",
          },
        }}
      />
    </>
  );
}

export default App;
