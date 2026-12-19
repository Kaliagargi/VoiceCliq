import {
    PutObjectCommand
} from "@aws-sdk/client-s3";

import {
    getSignedUrl
} from "@aws-sdk/s3-request-presigner";

import s3 from "../config/s3";

const bucket = process.env.AWS_S3_BUCKET!;

const allowedTypes = [
    "video/mp4",
    "video/webm",
    "video/quicktime"
];

export async function generateUploadUrl(
    filename: string,
    contentType: string,
    fileSize: number
) {
    if (!allowedTypes.includes(contentType)) {
        throw new Error("Unsupported video format");
    }

    const maxSize = 500 * 1024 * 1024;

    if (fileSize <= 0 || fileSize > maxSize) {
        throw new Error("Video must be between 1 byte and 500 MB");
    }

    const { v4: uuidv4 } = await import("uuid");
    const videoId = uuidv4();

    const extension = filename.split(".").pop()?.toLowerCase() || "mp4";

    const key = `uploads/development/${videoId}.${extension}`;

    const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType
    });

    const uploadUrl = await getSignedUrl(
        s3,
        command,
        { expiresIn: 300 }
    );

    return {
        videoId,
        key,
        uploadUrl
    };
}