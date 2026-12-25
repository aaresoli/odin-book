import { useContext, useEffect, useRef } from "react";
import RealtimeContext, {
  type RealtimeListeners,
} from "../features/realtime/context/RealtimeContext";

const useRealtimeEvents = (listeners: RealtimeListeners = {}): void => {
  const context = useContext(RealtimeContext);
  const listenersRef = useRef(listeners);

  useEffect(() => {
    listenersRef.current = listeners;
  }, [listeners]);

  if (!context) {
    throw new Error("useRealtimeEvents must be used inside RealtimeProvider");
  }

  useEffect(
    () =>
      context.subscribe({
        onNotification: () => listenersRef.current.onNotification?.(),
        onMessage: (data) => listenersRef.current.onMessage?.(data),
        onMessageRead: (data) => listenersRef.current.onMessageRead?.(data),
        onMessageTyping: (data) =>
          listenersRef.current.onMessageTyping?.(data),
        onPresence: (data) => listenersRef.current.onPresence?.(data),
      }),
    [context],
  );
};

export default useRealtimeEvents;
