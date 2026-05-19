import type { NextFunction, Request, Response } from "express";
import type { ZodSchema } from "zod";
import { AppError } from "../lib/AppError.js";

type ValidationTarget = "body" | "query" | "params";

export const validate =
  <T>(schema: ZodSchema<T>, target: ValidationTarget = "body") =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[target]);

    if (!result.success) {
      const issue = result.error.issues[0];
      const message = issue?.message || "Validation failed";
      next(AppError.badRequest(message, result.error.flatten()));
      return;
    }

    (req as unknown as Record<ValidationTarget, T>)[target] = result.data;
    next();
  };

export default validate;
