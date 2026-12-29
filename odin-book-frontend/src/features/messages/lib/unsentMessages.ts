import { currentSessionEpoch } from "../../../shared/api/session";

/**
 * Text of messages that failed to send after their thread was closed, per partner. The thread's
 * composer picks it up: at once when it is open again, otherwise the next time it opens. In
 * memory, and dropped when the session ends.
 */
const kept = new Map<string, string>();
const claims = new Map<string, (text: string) => void>();
let epoch = currentSessionEpoch();

const dropOldSession = () => {
  if (epoch === currentSessionEpoch()) return;
  epoch = currentSessionEpoch();
  kept.clear();
};

export const keepUnsentMessage = (partnerId: string, text: string): void => {
  dropOldSession();
  const claim = claims.get(partnerId);
  if (claim) {
    claim(text);
    return;
  }
  const earlier = kept.get(partnerId);
  kept.set(partnerId, earlier ? `${earlier}\n${text}` : text);
};

/** Hands kept text (now and while subscribed) to the open thread's composer. */
export const claimUnsentMessages = (partnerId: string, claim: (text: string) => void): (() => void) => {
  dropOldSession();
  claims.set(partnerId, claim);
  const text = kept.get(partnerId);
  if (text) {
    kept.delete(partnerId);
    claim(text);
  }
  return () => {
    if (claims.get(partnerId) === claim) claims.delete(partnerId);
  };
};
