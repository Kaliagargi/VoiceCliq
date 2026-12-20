import { Router } from "express";
import { getMe, getPreferences, updateMe, updatePreferences } from "../controllers/user.controller";
import { authenticate } from "../middleware/authenticate";
import { validateRequest } from "../middleware/validateRequest";
import { updatePreferencesSchema, updateUserSchema } from "../validators/user.validator";

const router = Router();

router.use(authenticate);

router.get("/me", getMe);
router.patch("/me", validateRequest({ body: updateUserSchema }), updateMe);
router.get("/me/preferences", getPreferences);
router.patch("/me/preferences", validateRequest({ body: updatePreferencesSchema }), updatePreferences);

export default router;
