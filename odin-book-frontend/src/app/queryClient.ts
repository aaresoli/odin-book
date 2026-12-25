import type { QueryClient } from "@tanstack/react-query";
import { createQueryClient } from "../shared/api/queryClient";

let client: QueryClient | null = null;

/** The app's query client, shared by the provider and the route loaders (created on first use). */
export const appQueryClient = (): QueryClient => (client ??= createQueryClient());
