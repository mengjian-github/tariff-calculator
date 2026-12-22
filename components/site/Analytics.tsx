// The owner's analytics tags (GA4, Clarity, GTM, the Cloudflare Web
// Analytics beacon, Plausible), read from lib/site-config.json's
// analyticsTags and kept current by Shipsite. Renders nothing on the server:
// every tag is appended in the browser, in the production build only, with
// plain DOM calls — the vendor bootstraps are ordinary code here, never
// script text injected into the document.
"use client";

import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

type Tags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

const siteTags = (siteConfig as { analyticsTags?: Tags }).analyticsTags;

export function Analytics() {
  useEffect(() => {
    // Preview builds measure nothing: only the production build loads tags.
    if (!siteTags || process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = siteTags;

    // One <script> per vendor address, attributes set individually.
    const load = (src: string, attrs: Record<string, string> = {}) => {
      const el = document.createElement("script");
      el.async = true;
      el.src = src;
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
      document.head.appendChild(el);
    };

    // GA4: dataLayer/gtag bootstrap first, then the gtag.js loader.
    if (tags.ga4) {
      const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
      w.dataLayer = w.dataLayer ?? [];
      w.gtag = function gtag(...args: unknown[]) {
        w.dataLayer?.push(args);
      };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4);
      load(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`);
    }

    // Microsoft Clarity: queue first, then the tag loader.
    if (tags.clarity) {
      const w = window as unknown as { clarity?: (...args: unknown[]) => void };
      w.clarity = function clarity(...args: unknown[]) {
        const queue = ((w.clarity as unknown as { q?: unknown[] }).q ?? []);
        queue.push(args);
        (w.clarity as unknown as { q?: unknown[] }).q = queue;
      };
      load(`https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`);
    }

    // Google Tag Manager: dataLayer start event first, then the container.
    if (tags.gtm) {
      const w = window as unknown as { dataLayer?: unknown[] };
      w.dataLayer = w.dataLayer ?? [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      load(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`);
    }

    // Cloudflare Web Analytics: the beacon script, carrying its token.
    if (tags.cloudflare) {
      load("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }

    // Plausible: the configured script address (never written here), tagged
    // with the configured domain. An address that is not plain https is
    // skipped rather than loaded.
    const plausibleSrc = tags.plausible?.src;
    if (plausibleSrc) {
      let usable = false;
      try {
        usable = new URL(plausibleSrc).protocol === "https:";
      } catch {
        usable = false;
      }
      if (usable) {
        load(plausibleSrc, { defer: "defer", "data-domain": tags.plausible?.domain ?? "" });
      }
    }
  }, []);

  return null;
}
