"use client";
// Mounts the site's own "used the tool" watcher (lib/tool-usage.ts). Header mounts it site-wide, so every page with
// the tool reports the first funnel step; it renders nothing. The install is idempotent, so mounting it twice is safe.
import { useEffect } from "react";
import { installToolUsage } from "@/lib/tool-usage";

export function ToolUsage() {
  useEffect(() => {
    installToolUsage();
  }, []);
  return null;
}
