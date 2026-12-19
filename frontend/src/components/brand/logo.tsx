import Link from "next/link";
import { Eye } from "lucide-react";
import { cn } from "@/lib/utils";

export function BrandLogo({
  href = "/",
  className,
  showTagline = false,
}: {
  href?: string;
  className?: string;
  showTagline?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn("group inline-flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg", className)}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 text-white shadow-md shadow-indigo-500/25 transition-transform group-hover:scale-105">
        <Eye className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-display text-lg font-bold tracking-tight text-foreground">
          Drishti<span className="text-primary">AI</span>
        </span>
        {showTagline && (
          <span className="mt-0.5 text-[11px] font-medium text-muted-foreground">
            Learn without limitations.
          </span>
        )}
      </span>
    </Link>
  );
}
