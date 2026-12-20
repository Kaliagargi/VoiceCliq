import { Router } from "express";
import {
  abortMultipart,
  completeMultipart,
  completeUpload,
  createUploadUrl,
  createVideo,
  deleteVideo,
  getDescriptions,
  getPartUrl,
  getStatus,
  getTranscript,
  getVideo,
  initiateMultipart,
  listVideos,
} from "../controllers/video.controller";
import { authenticate } from "../middleware/authenticate";
import { validateRequest } from "../middleware/validateRequest";
import {
  completeUploadSchema,
  createVideoSchema,
  listVideosQuerySchema,
  multipartAbortSchema,
  multipartCompleteSchema,
  multipartInitiateSchema,
  multipartPartUrlSchema,
  uploadUrlSchema,
  videoIdParamSchema,
} from "../validators/video.validator";

const router = Router();

router.use(authenticate);

// Presigned single-part upload
router.post("/upload-url", validateRequest({ body: uploadUrlSchema }), createUploadUrl);

// Multipart upload for large videos
router.post("/multipart/initiate", validateRequest({ body: multipartInitiateSchema }), initiateMultipart);
router.post(
  "/:videoId/multipart/part-url",
  validateRequest({ params: videoIdParamSchema, body: multipartPartUrlSchema }),
  getPartUrl
);
router.post(
  "/:videoId/multipart/complete",
  validateRequest({ params: videoIdParamSchema, body: multipartCompleteSchema }),
  completeMultipart
);
router.post(
  "/:videoId/multipart/abort",
  validateRequest({ params: videoIdParamSchema, body: multipartAbortSchema }),
  abortMultipart
);

// Upload verification & registration
router.post(
  "/:videoId/complete-upload",
  validateRequest({ params: videoIdParamSchema, body: completeUploadSchema }),
  completeUpload
);

// Core video CRUD & derived assets
router.post("/", validateRequest({ body: createVideoSchema }), createVideo);
router.get("/", validateRequest({ query: listVideosQuerySchema }), listVideos);
router.get("/:videoId", validateRequest({ params: videoIdParamSchema }), getVideo);
router.delete("/:videoId", validateRequest({ params: videoIdParamSchema }), deleteVideo);
router.get("/:videoId/status", validateRequest({ params: videoIdParamSchema }), getStatus);
router.get("/:videoId/descriptions", validateRequest({ params: videoIdParamSchema }), getDescriptions);
router.get("/:videoId/transcript", validateRequest({ params: videoIdParamSchema }), getTranscript);

export default router;
