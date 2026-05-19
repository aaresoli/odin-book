import type { Express } from "express";

let app: Express | undefined;

export function getTestApp(): Express {
  if (!app) throw new Error("Test app not initialized");
  return app;
}

export function setTestApp(next: Express): void {
  app = next;
}
