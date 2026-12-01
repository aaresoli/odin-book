import type { NextFunction, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { AppError } from "../lib/AppError.js";

export type ValidationTarget = "body" | "query" | "params";

export type ValidationSchemas = Partial<Record<ValidationTarget, z.ZodType>>;

/** Parsed values, stored on `res.locals.validated` by {@link validate}. */
export type ValidatedLocals = Partial<Record<ValidationTarget, unknown>>;

const TARGETS: readonly ValidationTarget[] = ["params", "query", "body"];

const isZodSchema = (value: unknown): value is z.ZodType => value instanceof z.ZodType;

/**
 * Validates `req.body` / `req.query` / `req.params` with zod schemas.
 *
 * - Parsed (coerced, defaulted, transformed) values are stored in
 *   `res.locals.validated.{body,query,params}`; read them with
 *   {@link getValidated}. `req.body` is also replaced by the parsed body.
 * - `req.query` and `req.params` are never written (Express 5 makes
 *   `req.query` a getter).
 * - Failure → 400 `validation_error` with zod's flattened errors as `details`
 *   (the first issue's message is the error message).
 *
 * Usage:
 *   router.patch("/:postId", validate({ params: postIdParamsSchema, body: editPostSchema }), handler)
 *   router.get("/", validate(feedQuerySchema, "query"), handler)
 *   router.post("/", validate(createPostSchema), handler) // body
 */
export function validate(schema: z.ZodType, target?: ValidationTarget): RequestHandler;
export function validate(schemas: ValidationSchemas): RequestHandler;
export function validate(
  schemaOrSchemas: z.ZodType | ValidationSchemas,
  target: ValidationTarget = "body",
): RequestHandler {
  const schemas: ValidationSchemas = isZodSchema(schemaOrSchemas)
    ? { [target]: schemaOrSchemas }
    : schemaOrSchemas;

  return (req: Request, res: Response, next: NextFunction): void => {
    const validated: ValidatedLocals = { ...(res.locals.validated as ValidatedLocals | undefined) };

    for (const key of TARGETS) {
      const schema = schemas[key];
      if (!schema) continue;

      const result = schema.safeParse(req[key] ?? {});
      if (!result.success) {
        const message = result.error.issues[0]?.message || "Validation failed";
        next(new AppError(message, 400, "validation_error", z.flattenError(result.error)));
        return;
      }
      validated[key] = result.data;
    }

    res.locals.validated = validated;
    if ("body" in validated) req.body = validated.body;
    next();
  };
}

/**
 * Returns the parsed value stored by {@link validate}. Pass the same schema
 * used in the route to get its output type (the schema is not re-run).
 * Throws if the route did not validate that target (a programming error).
 *
 *   const { cursor, limit, feedType } = getValidated(res, "query", feedQuerySchema);
 */
export const getValidated = <S extends z.ZodType>(
  res: Response,
  target: ValidationTarget,
  _schema?: S,
): z.output<S> => {
  const validated = res.locals.validated as ValidatedLocals | undefined;
  if (!validated || !(target in validated)) {
    throw new Error(`No validated ${target} on this route; add validate(…, "${target}")`);
  }
  return validated[target] as z.output<S>;
};

export default validate;
