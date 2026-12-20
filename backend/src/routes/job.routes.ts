import { Router } from "express";
import { getJob, getJobStatus, retryJobHandler } from "../controllers/job.controller";
import { authenticate } from "../middleware/authenticate";
import { validateRequest } from "../middleware/validateRequest";
import { jobIdParamSchema } from "../validators/video.validator";

const router = Router();

router.use(authenticate);

router.get("/:jobId", validateRequest({ params: jobIdParamSchema }), getJob);
router.get("/:jobId/status", validateRequest({ params: jobIdParamSchema }), getJobStatus);
router.post("/:jobId/retry", validateRequest({ params: jobIdParamSchema }), retryJobHandler);

export default router;
