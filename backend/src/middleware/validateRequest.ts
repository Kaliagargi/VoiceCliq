import type { NextFunction, Request, Response } from "express";
import { type ZodType, ZodError } from "zod";
import { BadRequestError } from "../utils/errors";

interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.params) {
        const parsedParams = schemas.params.parse(req.params);
        Object.assign(req.params, parsedParams);
      }
      if (schemas.query) {
        const parsedQuery = schemas.query.parse(req.query);
        // Express 5 exposes req.query as a getter; attach validated query on locals
        _res.locals.validatedQuery = parsedQuery;
      }
      if (schemas.body) {
        req.body = schemas.body.parse(req.body);
      }
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        }));
        next(new BadRequestError("Request validation failed", details, "VALIDATION_ERROR"));
        return;
      }
      next(error);
    }
  };
}
