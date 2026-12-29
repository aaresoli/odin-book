import { Prisma } from "@prisma/client";
import { AppError } from "./AppError.js";

/** Prisma unique-constraint violation (P2002), optionally on a specific field. */
export const isUniqueViolation = (error: unknown, field?: string): boolean => {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  if (!field) return true;
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  if (Array.isArray(target)) return target.includes(field);
  return typeof target === "string" && target.includes(field);
};

/** "Record to update/delete not found" (P2025). */
export const isRecordNotFound = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";

/** Foreign-key violation (P2003): the referenced row does not exist (any more). */
export const isForeignKeyViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";

/**
 * Postgres `character_not_in_repertoire` (22021): text it can't store, such as a NUL. The code is
 * on the error itself from `pg`, in `meta` from a raw Prisma query, and only in the message from
 * any other Prisma query.
 */
const isUnstorableText = (error: unknown): boolean => {
  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    return error.message.includes('PostgresError { code: "22021"');
  }
  const { code, meta } = (error ?? {}) as { code?: unknown; meta?: { code?: unknown } };
  return code === "22021" || (code === "P2010" && meta?.code === "22021");
};

/**
 * Maps Prisma errors (and the one `pg` error above) to client-safe AppErrors. Never exposes Prisma's message (it contains
 * source paths and query excerpts). Returns null for anything that is a genuine server error.
 */
export const mapPrismaError = (error: unknown): AppError | null => {
  if (isUnstorableText(error)) return AppError.badRequest("Text contains invalid characters");
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        return AppError.conflict("Resource already exists");
      case "P2003":
      case "P2025":
      case "P2015":
      case "P2018":
        return AppError.notFound();
      case "P2023": // malformed id (e.g. not a UUID)
        return AppError.notFound();
      case "P2000":
        return AppError.badRequest("Value too long");
      case "P2006":
      case "P2007":
      case "P2009":
      case "P2012":
      case "P2013":
      case "P2019":
      case "P2020":
        return AppError.badRequest();
      default:
        return null;
    }
  }
  if (error instanceof Prisma.PrismaClientValidationError) {
    return AppError.badRequest();
  }
  return null;
};
