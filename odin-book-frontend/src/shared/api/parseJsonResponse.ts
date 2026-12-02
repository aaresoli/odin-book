import { ApiError } from "./ApiError";

/**
 * Reads a response body as JSON. Empty bodies (204) resolve to `null`; a
 * non-JSON body (e.g. a proxy's HTML error page) throws `invalid_response`.
 */
export const parseJsonResponse = async <T = unknown>(response: Response): Promise<T | null> => {
  const text = await response.text();
  if (!text) return null;

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError({
      status: response.status,
      code: "invalid_response",
      message: "Received an invalid response from the server.",
      requestId: response.headers.get("X-Request-Id") ?? undefined,
    });
  }
};
