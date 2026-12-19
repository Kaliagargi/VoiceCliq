import type { Request, Response } from "express";
import { getOwnedJob, retryJob } from "../services/job.service";
import { UnauthorizedError } from "../utils/errors";
import { sendSuccess } from "../utils/response";

function requireUser(req: Request) {
  if (!req.user) throw new UnauthorizedError();
  return req.user;
}

export async function getJob(req: Request, res: Response): Promise<void> {
  const job = await getOwnedJob(requireUser(req), String(req.params.jobId));
  sendSuccess(res, { job }, "Job retrieved successfully");
}

export async function getJobStatus(req: Request, res: Response): Promise<void> {
  const job = await getOwnedJob(requireUser(req), String(req.params.jobId));
  sendSuccess(
    res,
    {
      jobId: job.jobId,
      videoId: job.videoId,
      status: job.status,
      currentStage: job.currentStage,
      progressPercent: job.progressPercent,
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
      updatedAt: job.updatedAt,
    },
    "Job status retrieved"
  );
}

export async function retryJobHandler(req: Request, res: Response): Promise<void> {
  const job = await retryJob(requireUser(req), String(req.params.jobId));
  sendSuccess(res, { job }, "Processing job re-queued for retry");
}
