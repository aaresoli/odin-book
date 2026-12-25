import { createContext } from "react";
import type { RealtimeEventName } from "@shared/types";
import type { RealtimeHandler, RealtimeStatus } from "./realtimeClient";

export interface RealtimeContextValue {
  status: RealtimeStatus;
  /** Adds a listener for one server event; returns the unsubscribe function. */
  subscribe: <E extends RealtimeEventName>(event: E, handler: RealtimeHandler<E>) => () => void;
}

export const RealtimeContext = createContext<RealtimeContextValue | null>(null);
