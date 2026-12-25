import { createHash, randomBytes } from "node:crypto";
import logger from "../../lib/logger.js";
import { getReadyCommandClient } from "../../lib/redis.js";

/**
 * Short-lived, single-use SSE tickets (SEC-02): EventSource can't send headers, so the client
 * exchanges its bearer token for a ticket (`POST /api/realtime/ticket`) and opens
 * `/api/realtime/stream?ticket=…`. Only a SHA-256 of the ticket is stored.
 */

export const TICKET_TTL_SECONDS = 60;
const keyFor = (ticket: string) => `rt:ticket:${createHash("sha256").update(ticket).digest("hex")}`;

/** What a ticket proves: the user and the token version it was issued under (R1-01). */
export interface TicketIdentity {
  userId: string;
  tokenVersion: number;
}

const memoryTickets = new Map<string, TicketIdentity & { expiresAt: number }>();

const encode = ({ userId, tokenVersion }: TicketIdentity) => `${userId}:${tokenVersion}`;
const decode = (value: string | null): TicketIdentity | null => {
  if (!value) return null;
  const separator = value.lastIndexOf(":");
  if (separator <= 0) return null;
  const tokenVersion = Number(value.slice(separator + 1));
  return Number.isInteger(tokenVersion) ? { userId: value.slice(0, separator), tokenVersion } : null;
};

const pruneMemory = (now: number) => {
  for (const [key, value] of memoryTickets) {
    if (value.expiresAt <= now) memoryTickets.delete(key);
  }
};

export const issueTicket = async (identity: TicketIdentity): Promise<string> => {
  const ticket = randomBytes(32).toString("base64url");
  const key = keyFor(ticket);
  const client = getReadyCommandClient();
  if (client) {
    try {
      await client.set(key, encode(identity), { EX: TICKET_TTL_SECONDS });
      return ticket;
    } catch (error) {
      logger.debug({ err: error }, "Ticket store failed; using memory");
    }
  }
  const now = Date.now();
  pruneMemory(now);
  memoryTickets.set(key, { ...identity, expiresAt: now + TICKET_TTL_SECONDS * 1000 });
  return ticket;
};

/** Returns the identity for a valid, unexpired ticket and invalidates it; otherwise null. */
export const consumeTicket = async (ticket: string): Promise<TicketIdentity | null> => {
  if (!ticket || ticket.length > 128) return null;
  const key = keyFor(ticket);

  const local = memoryTickets.get(key);
  if (local) {
    memoryTickets.delete(key);
    return local.expiresAt > Date.now() ? { userId: local.userId, tokenVersion: local.tokenVersion } : null;
  }

  const client = getReadyCommandClient();
  if (!client) return null;
  try {
    return decode(await client.getDel(key));
  } catch (error) {
    logger.debug({ err: error }, "Ticket lookup failed");
    return null;
  }
};
