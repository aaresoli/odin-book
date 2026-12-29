import { http, HttpResponse } from "msw";

/** jsdom checks CORS on the mocked upload host, as a browser would. */
export const uploadCors = { headers: { "Access-Control-Allow-Origin": "*" } };

/** It also sends a preflight first, because the upload reports progress; MSW 3 intercepts that request too. */
export const uploadPreflight = (url: string) =>
  http.options(url, () => new HttpResponse(null, { status: 204, ...uploadCors }));
