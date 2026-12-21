// The owner's analytics tags (Clarity, GTM, Plausible), loaded from
// lib/site-config.json's analyticsTags. Renders nothing on the server: the
// tags are appended in the browser on the production build only, with plain
// DOM calls — no raw-HTML injection in authored code.
"use client";

import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

type Tags = {
  clarity?: string;
  gtm?: string;
  plausible?: { src?: string; domain?: string };
};

const tags = (siteConfig as { analyticsTags?: Tags }).analyticsTags;

export function Analytics() {
  useEffect(() => {
    // Preview builds measure nothing.
    if (!tags || process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;

    const load = (attrs: Record<string, string>) => {
      const el = document.createElement("script");
      el.async = true;
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
      document.head.appendChild(el);
    };

    if (tags.plausible?.src) {
      load({ defer: "defer", "data-domain": tags.plausible.domain ?? "", src: tags.plausible.src });
    }
    if (tags.clarity) {
      load({ src: `https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}` });
    }
    if (tags.gtm) {
      const w = window as unknown as { dataLayer?: unknown[] };
      w.dataLayer = w.dataLayer ?? [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      load({ src: `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}` });
    }
  }, []);

  return null;
}
