export const parseJsonResponse = async <T = unknown>(
  response: Response,
): Promise<T | null> => {
  const text = await response.text();
  if (!text) return null;

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Received an invalid response from the server.");
  }
};
