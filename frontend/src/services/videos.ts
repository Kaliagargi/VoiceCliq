import api from "./api";

export async function getUploadUrl(file: File) {
    const response = await api.post("/videos/upload-url", {
        filename: file.name,
        contentType: file.type,
        fileSize: file.size
    });

    return response.data;
}

export async function uploadVideoToS3(
    uploadUrl: string,
    file: File
) {
    return fetch(uploadUrl, {
        method: "PUT",
        headers: {
            "Content-Type": file.type
        },
        body: file
    });
}