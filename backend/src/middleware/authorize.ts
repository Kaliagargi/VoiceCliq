import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedUser } from "../types/domain";
import { ForbiddenError, UnauthorizedError } from "../utils/errors";

export function authorize(...allowedRoles: AuthenticatedUser["role"][]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (allowedRoles.length > 0 && !allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError("Insufficient role permissions"));
      return;
    }
    next();
  };
}

export function assertOwnership(ownerUserId: string, actor: AuthenticatedUser): void {
  if (actor.role === "admin") return;
  if (ownerUserId !== actor.userId) {
    throw new ForbiddenError("You do not have permission to access this resource");
  }
}
