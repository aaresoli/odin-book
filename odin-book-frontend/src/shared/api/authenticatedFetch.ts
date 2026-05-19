import { parseJsonResponse } from "./parseJsonResponse";

const API_URL = import.meta.env.VITE_API_URL;
const TOKEN_NAME = import.meta.env.VITE_TOKEN;

export interface FetchOptions extends Omit<RequestInit, "body"> {
  body?: BodyInit | unknown;
}

export const getToken = (): string | null => localStorage.getItem(TOKEN_NAME);

export const authenticatedFetch = async <T = unknown>(
  endpoint: string,
  options: FetchOptions = {},
): Promise<T> => {
  const token = getToken();
  if (!token) {
    throw new Error("No authentication token found");
  }

  const isFormData = options.body instanceof FormData;
  const isStringBody = typeof options.body === "string";
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };

  if (!isFormData) {
    headers["Content-Type"] = "application/json";
  }

  const requestBody = isFormData || isStringBody
    ? (options.body as BodyInit)
    : options.body !== undefined
      ? JSON.stringify(options.body)
      : undefined;

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers: { ...headers, ...(options.headers as Record<string, string> | undefined) },
    body: requestBody,
  });

  const payload = await parseJsonResponse<T & { message?: string }>(response);

  if (!response.ok) {
    throw new Error(payload?.message || "An error occurred while fetching the data.");
  }

  return payload as T;
};

export const apiUrl = (path: string): string => `${API_URL}${path}`;
