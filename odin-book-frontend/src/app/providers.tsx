import { useState, type ReactNode } from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { AuthProvider } from "../features/auth/context/AuthProvider";
import { ComposerProvider } from "../features/posts/context/ComposerContext";
import { createQueryClient } from "../shared/api/queryClient";

interface AppProvidersProps {
  children: ReactNode;
  /** Test seam; the app creates its own client. */
  queryClient?: QueryClient;
}

const AppProviders = ({ children, queryClient: injected }: AppProvidersProps) => {
  const [queryClient] = useState(() => injected ?? createQueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ComposerProvider>{children}</ComposerProvider>
      </AuthProvider>
      {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} />}
    </QueryClientProvider>
  );
};

export default AppProviders;
