"use client";

import { useState } from "react";
import { getUploadUrl, uploadVideoToS3 } from "../services/videos";

export default function VideoUpload() {
    const [file, setFile] = useState<File | null>(null);
    const [status, setStatus] = useState("");
    const [loading, setLoading] = useState(false);

    async function handleUpload() {
        if (!file) {
            setStatus("Please select a video");
            return;
        }

        try {
            setLoading(true);
            setStatus("Generating upload URL...");

            const data = await getUploadUrl(file);

            setStatus("Uploading video to S3...");

            const response = await uploadVideoToS3(
                data.uploadUrl,
                file
            );

            if (!response.ok) {
                throw new Error("S3 upload failed");
            }

            setStatus(
                `Upload successful! Video ID: ${data.videoId}`
            );

        } catch (error) {
            setStatus(
                error instanceof Error
                    ? error.message
                    : "Upload failed"
            );
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="space-y-4 rounded-xl border p-6">

            <h2 className="text-xl font-semibold">
                Upload Learning Video
            </h2>

            <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={(e) =>
                    setFile(e.target.files?.[0] || null)
                }
            />

            {file && (
                <p className="text-sm text-gray-500">
                    {file.name} — {(file.size / (1024 * 1024)).toFixed(2)} MB
                </p>
            )}

            <button
                onClick={handleUpload}
                disabled={!file || loading}
                className="rounded-lg bg-blue-600 px-5 py-3 text-white disabled:opacity-50"
            >
                {loading ? "Uploading..." : "Upload Video"}
            </button>

            {status && (
                <p className="text-sm break-all">
                    {status}
                </p>
            )}

        </div>
    );
}