"use client";

import Link from "next/link";
import { UploadCloud } from "lucide-react";
import { Button } from "@/components/ui";

/**
 * Legacy wrapper component kept for backwards compatibility.
 * Full drag-and-drop + multipart upload experience lives at /dashboard/upload.
 */
export default function VideoUpload() {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-card p-6">
      <h2 className="text-lg font-semibold">Upload Learning Video</h2>
      <p className="text-sm text-muted-foreground">
        Sign in to upload educational videos privately with multipart support, progress tracking,
        and live processing updates.
      </p>
      <Link href="/dashboard/upload">
        <Button variant="gradient">
          <UploadCloud className="h-4 w-4" aria-hidden="true" />
          Open Uploader
        </Button>
      </Link>
    </div>
  );
}
