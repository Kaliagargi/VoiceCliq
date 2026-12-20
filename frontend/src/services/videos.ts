import api from "./api";
import type {
  AudioDescription,
  ProcessingJob,
  TranscriptDocument,
  VideoAnalytics,
  VideoItem,
  VideoStatus,
} from "@/types/api";

export interface UploadMetadata {
  title?: string;
  description?: string;
  topic?: string;
  language?: string;
}

export interface UploadUrlResult {
  videoId: string;
  objectKey: string;
  uploadUrl: string;
  expiresIn: number;
  video: VideoItem;
}

export async function getUploadUrl(
  file: File,
  metadata: UploadMetadata = {}
): Promise<UploadUrlResult> {
  const response = await api.post("/videos/upload-url", {
    filename: file.name,
    contentType: file.type,
    fileSize: file.size,
    ...metadata,
  });
  return response.data.data;
}

export function uploadVideoToS3WithProgress(
  uploadUrl: string,
  file: File | Blob,
  contentType: string,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): Promise<{ ok: boolean; status: number; etag?: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl, true);
    xhr.setRequestHeader("Content-Type", contentType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      const etag = xhr.getResponseHeader("ETag") ?? undefined;
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, etag });
    };
    xhr.onerror = () => reject(new Error("Network error while uploading to storage"));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));

    if (signal) {
      if (signal.aborted) {
        xhr.abort();
        return;
      }
      signal.addEventListener("abort", () => xhr.abort(), { once: true });
    }

    xhr.send(file);
  });
}

// Preserved helper signature for backwards compatibility
export async function uploadVideoToS3(uploadUrl: string, file: File) {
  return fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });
}

export async function completeVideoUpload(
  videoId: string,
  metadata: UploadMetadata = {}
): Promise<{ video: VideoItem; job: ProcessingJob }> {
  const response = await api.post(`/videos/${videoId}/complete-upload`, metadata);
  return response.data.data;
}

export async function initiateMultipartUpload(
  file: File,
  metadata: UploadMetadata = {}
): Promise<{ videoId: string; objectKey: string; uploadId: string; partSize: number }> {
  const response = await api.post("/videos/multipart/initiate", {
    filename: file.name,
    contentType: file.type,
    fileSize: file.size,
    ...metadata,
  });
  return response.data.data;
}

export async function getMultipartPartUrl(
  videoId: string,
  uploadId: string,
  partNumber: number
): Promise<{ uploadUrl: string; partNumber: number }> {
  const response = await api.post(`/videos/${videoId}/multipart/part-url`, {
    uploadId,
    partNumber,
  });
  return response.data.data;
}

export async function completeMultipartUpload(
  videoId: string,
  payload: {
    uploadId: string;
    parts: Array<{ partNumber: number; etag: string }>;
  } & UploadMetadata
): Promise<{ video: VideoItem; job: ProcessingJob }> {
  const response = await api.post(`/videos/${videoId}/multipart/complete`, payload);
  return response.data.data;
}

export async function abortMultipartUpload(videoId: string, uploadId: string): Promise<void> {
  await api.post(`/videos/${videoId}/multipart/abort`, { uploadId });
}

export async function fetchVideos(params: {
  search?: string;
  status?: VideoStatus | "all";
  sortBy?: "createdAt" | "title" | "duration";
  sortOrder?: "asc" | "desc";
  limit?: number;
} = {}): Promise<{ videos: VideoItem[]; nextCursor?: string; analytics: VideoAnalytics }> {
  const response = await api.get("/videos", { params });
  return response.data.data;
}

export async function fetchVideoById(videoId: string): Promise<VideoItem> {
  const response = await api.get(`/videos/${videoId}`);
  return response.data.data.video;
}

export async function fetchVideoStatus(
  videoId: string
): Promise<{ videoId: string; status: VideoStatus; job: ProcessingJob | null; updatedAt: string }> {
  const response = await api.get(`/videos/${videoId}/status`);
  return response.data.data;
}

export async function fetchVideoDescriptions(
  videoId: string
): Promise<{ videoId: string; descriptions: AudioDescription[]; count: number }> {
  const response = await api.get(`/videos/${videoId}/descriptions`);
  return response.data.data;
}

export async function fetchVideoTranscript(
  videoId: string
): Promise<{ videoId: string; available: boolean; transcript: TranscriptDocument | null }> {
  const response = await api.get(`/videos/${videoId}/transcript`);
  return response.data.data;
}

export async function deleteVideoById(videoId: string): Promise<void> {
  await api.delete(`/videos/${videoId}`);
}

export async function retryProcessingJob(jobId: string): Promise<ProcessingJob> {
  const response = await api.post(`/jobs/${jobId}/retry`);
  return response.data.data.job;
}
