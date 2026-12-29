import { Prisma } from "@prisma/client";
import { AppError } from "./AppError.js";

/** What the `pg` adapter reports about a database error, in `error.meta.driverAdapterError.cause`. */
interface DriverErrorCause {
  /** Postgres SQLSTATE, e.g. `23505`. */
  originalCode?: string;
  constraint?: { index?: string; fields?: string[] };
}

const driverErrorCause = (error: unknown): DriverErrorCause | undefined =>
  error instanceof Prisma.PrismaClientKnownRequestError
    ? (error.meta as { driverAdapterError?: { cause?: DriverErrorCause } } | undefined)?.driverAdapterError?.cause
    : undefined;

/** The Postgres SQLSTATE behind an error from Prisma (raw or generated query) or directly from `pg`. */
export const postgresErrorCode = (error: unknown): string | undefined =>
  error instanceof Prisma.PrismaClientKnownRequestError
    ? driverErrorCause(error)?.originalCode
    : (error as { code?: string } | null | undefined)?.code;

/** Prisma unique-constraint violation (P2002), optionally on a specific field. */
export const isUniqueViolation = (error: unknown, field?: string): boolean => {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  if (!field) return true;
  const constraint = driverErrorCause(error)?.constraint;
  // Postgres names the index, and Prisma names indexes `<Table>_<field>_<field>_key`.
  const fields = constraint?.fields ?? constraint?.index?.split("_").slice(1, -1) ?? [];
  return fields.includes(field);
};

/** "Record to update/delete not found" (P2025). */
export const isRecordNotFound = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";

/** Postgres `character_not_in_repertoire` (22021): text it can't store, such as a NUL. */
const isUnstorableText = (error: unknown): boolean => postgresErrorCode(error) === "22021";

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
