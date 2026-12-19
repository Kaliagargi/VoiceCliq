import { Router } from "express";
import { createUploadUrl } from "../controllers/video.controller";

const router = Router();

router.post("/upload-url", createUploadUrl);

export default router;