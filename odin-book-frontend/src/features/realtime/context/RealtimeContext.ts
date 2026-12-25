import { createContext } from "react";

export interface RealtimeListeners {
  onNotification?: () => void;
  onMessage?: (data: { fromUserId: string; messageId: string }) => void;
  onMessageRead?: (data: { fromUserId: string }) => void;
  onMessageTyping?: (data: { fromUserId: string }) => void;
  onPresence?: (data: { userId: string; online: boolean }) => void;
}

export interface RealtimeContextValue {
  subscribe: (listeners: RealtimeListeners) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export default RealtimeContext;
