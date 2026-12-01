import pino from "pino";

const nodeEnv = process.env.NODE_ENV;
const usePretty = nodeEnv !== "production" && nodeEnv !== "test";

/**
 * Paths that must never reach log storage. Request serialization in `app.ts` already drops
 * headers entirely; this is defence in depth for anything that logs request-like objects.
 */
export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers['set-cookie']",
  "headers.authorization",
  "headers.cookie",
  "*.password",
  "*.currentPassword",
  "*.newPassword",
  "*.token",
  "*.ticket",
];

/** Removes credentials carried in query strings (`token=`, `ticket=`) from a URL. */
export const redactUrl = (url: string | undefined): string | undefined =>
  url?.replace(/([?&](?:token|ticket|access_token)=)[^&#]*/gi, "$1[redacted]");

export const logger = pino({
  level: process.env.LOG_LEVEL || (nodeEnv === "test" ? "silent" : usePretty ? "debug" : "info"),
  redact: { paths: REDACT_PATHS, censor: "[redacted]" },
  ...(usePretty
    ? {
        transport: {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:HH:MM:ss",
            ignore: "pid,hostname",
          },
        },
      }
    : {}),
});

export default logger;
