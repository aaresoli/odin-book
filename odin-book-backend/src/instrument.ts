/**
 * Sentry bootstrap. Loaded before the app with `node --import ./dist/odin-book-backend/src/instrument.js …`
 * so auto-instrumentation can patch http/express/prisma (ESM requires init before import).
 * A no-op unless SENTRY_DSN is set.
 */
import "dotenv/config";
import * as Sentry from "@sentry/node";

const SENSITIVE_HEADERS = ["authorization", "cookie", "x-api-key"];
const stripCredentials = (url: string | undefined) =>
  url?.replace(/([?&](?:token|ticket|access_token)=)[^&#]*/gi, "$1[redacted]");

const dsn = process.env.SENTRY_DSN?.trim();

if (dsn) {
  const sampleRate = Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? "0.1");
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || "development",
    release: process.env.SENTRY_RELEASE || process.env.FLY_IMAGE_REF || undefined,
    tracesSampleRate: Number.isFinite(sampleRate) ? Math.min(Math.max(sampleRate, 0), 1) : 0.1,
    // Replaces `sendDefaultPii: false` (gone in Sentry 11): everything left out here would be collected.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: { allow: ["host", "user-agent", "accept", "content-type", "content-length"] },
        response: false,
      },
      httpBodies: [],
      urlQueryParams: { deny: ["token", "ticket", "access_token"] },
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    beforeSend(event) {
      const request = event.request;
      if (request) {
        if (request.headers) {
          for (const header of Object.keys(request.headers)) {
            if (SENSITIVE_HEADERS.includes(header.toLowerCase())) request.headers[header] = "[redacted]";
          }
        }
        request.url = stripCredentials(request.url);
        if (typeof request.query_string === "string") {
          request.query_string = stripCredentials(`?${request.query_string}`)?.slice(1);
        }
        delete request.cookies;
        delete request.data;
      }
      return event;
    },
    beforeBreadcrumb(breadcrumb) {
      if (breadcrumb.data && typeof breadcrumb.data.url === "string") {
        breadcrumb.data.url = stripCredentials(breadcrumb.data.url);
      }
      return breadcrumb;
    },
  });
}

export {};
