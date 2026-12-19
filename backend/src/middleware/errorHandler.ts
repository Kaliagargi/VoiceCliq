import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/errors";
import { logger } from "../utils/logger";
import { sendError } from "../utils/response";

export function notFoundHandler(req: Request, res: Response): void {
  sendError(res, 404, "ROUTE_NOT_FOUND", `Route ${req.method} ${req.path} not found`);
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error(err.message, { requestId: req.requestId, code: err.code, path: req.path });
    } else {
      logger.warn(err.message, { requestId: req.requestId, code: err.code, path: req.path });
    }
    sendError(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    sendError(res, 400, "VALIDATION_ERROR", "Request validation failed", details);
    return;
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    (err as { type?: string }).type === "entity.parse.failed"
  ) {
    sendError(res, 400, "INVALID_JSON", "Malformed JSON request body");
    return;
  }

  const message = err instanceof Error ? err.message : "Unknown internal error";
  logger.error("Unhandled server error", {
    requestId: req.requestId,
    path: req.path,
    method: req.method,
    error: message,
  });

  // Never leak stack traces or internal secret details to clients
  sendError(res, 500, "INTERNAL_SERVER_ERROR", "An unexpected error occurred");
}
