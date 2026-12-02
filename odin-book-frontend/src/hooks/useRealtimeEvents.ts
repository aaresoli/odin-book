import type { RealtimeEventPayloads } from "@shared/types";
import { useRealtimeEvent } from "../features/realtime/hooks";

/** @deprecated listener bag of the old hook; use `useRealtimeEvent(event, handler)`. */
export interface RealtimeListeners {
  onNotification?: (data: RealtimeEventPayloads["notification"]) => void;
  onMessage?: (data: RealtimeEventPayloads["message"]) => void;
  onMessageRead?: (data: RealtimeEventPayloads["message:read"]) => void;
  onMessageTyping?: (data: RealtimeEventPayloads["message:typing"]) => void;
  onPresence?: (data: RealtimeEventPayloads["presence"]) => void;
}

/**
 * @deprecated Compatibility wrapper until wave 3 migrates callers to `useRealtimeEvent`.
 * It no longer opens a connection: the single per-tab `RealtimeProvider` does, and also applies
 * the default cache invalidations. This only forwards events to the given listeners.
 */
const useRealtimeEvents = (listeners: RealtimeListeners = {}): void => {
  useRealtimeEvent("notification", listeners.onNotification);
  useRealtimeEvent("message", listeners.onMessage);
  useRealtimeEvent("message:read", listeners.onMessageRead);
  useRealtimeEvent("message:typing", listeners.onMessageTyping);
  useRealtimeEvent("presence", listeners.onPresence);
};

export default useRealtimeEvents;
