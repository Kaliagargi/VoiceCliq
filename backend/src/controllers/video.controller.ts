import { Request, Response } from "express";
import { generateUploadUrl } from "../services/s3.service";

export async function createUploadUrl(
    req: Request,
    res: Response
) {
    try {
        const { filename, contentType, fileSize } = req.body;

        if (
            typeof filename !== "string" ||
            typeof contentType !== "string" ||
            typeof fileSize !== "number"
        ) {
            res.status(400).json({
                success: false,
                message: "Invalid upload request"
            });
            return;
        }

        const result = await generateUploadUrl(
            filename,
            contentType,
            fileSize
        );

        res.status(200).json({
            success: true,
            ...result
        });

    } catch (error) {
        const message = error instanceof Error
            ? error.message
            : "Upload URL generation failed";

        res.status(400).json({
            success: false,
            message
        });
    }
}