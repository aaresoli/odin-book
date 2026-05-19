import type { Request } from "express";

export const param = (req: Request, key: string): string => {
  const value = req.params[key];
  return typeof value === "string" ? value : "";
};

export const optionalQuery = (req: Request, key: string): string | undefined => {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
};
