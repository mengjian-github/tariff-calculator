// The owner's production measurement (GA4, Clarity, GTM, the Cloudflare
// beacon, Plausible), loaded exactly once, from the production build only.
//
// Why this shape:
//   - "use client" + a component that renders null: the tags go in through a
//     useEffect, as the repair asks, and the root layout is the one place
//     that runs on every route — PageRenderer and the pinned not-found shell
//     both render their own <html>/<body>, but both mount app/layout.tsx
//     inside their trees, so one <Analytics /> there covers every document
//     (and no route can miss it or double it).
//   - The effect reads its values from lib/site-config.json (analyticsTags,
//     which Shipsite keeps current) and writes the vendor bootstrap as
//     ordinary code — never as script text, so nothing here has to be hashed
//     into the CSP and nothing can execute markup.
//   - NEXT_PUBLIC_BUILD_ENV is inlined by Next's compiler (static export,
//     next.config.ts has no env map), so "production only" is decided at
//     build time: the preview bundle never appends a vendor script.
//   - Each script element carries data-shipsite-measurement and a src guard,
//     so a double mount (or a re-run in one tab) never loads a tag twice.
//
// One file, five addresses — all of them are the vendors' own: GA4,
// Clarity, Google Tag Manager, the Cloudflare Web Analytics beacon and the
// site's own Plausible proxy. Nothing else may be appended from here.
"use client";

import { useEffect } from "react";
import config from "@/lib/site-config.json";

type AnalyticsMarker = typeof window;
type Tags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

/** True when this file already put `src` in <head> (this mount or an earlier one). */
function alreadyLoading(src: string): boolean {
  const nodes = document.head.querySelectorAll("script[src]");
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].getAttribute("src") === src) return true;
  }
  return false;
}

/** Append one vendor script, skipped when it is already on the page. */
function load(src: string, attrs: Record<string, string> = {}): void {
  if (!src || alreadyLoading(src)) return;
  const el = document.createElement("script");
  el.src = src;
  el.async = true;
  for (const name in attrs) {
    if (Object.prototype.hasOwnProperty.call(attrs, name)) el.setAttribute(name, attrs[name]);
  }
  el.setAttribute("data-shipsite-measurement", "owner");
  document.head.appendChild(el);
}

/** Append every configured tag — the vendor bootstrap first, then its loader. */
function loadTags(): void {
  // One guard keyed by `window`: an effect re-run inside the same tab
  // appends nothing twice; a fresh tab appends once, as it should.
  const bag = window as unknown as { __shipsiteAnalytics?: WeakMap<AnalyticsMarker, true> };
  const seen = bag.__shipsiteAnalytics ?? (bag.__shipsiteAnalytics = new WeakMap<AnalyticsMarker, true>());
  const marker: AnalyticsMarker = window;
  if (seen.get(marker)) return;
  seen.set(marker, true);

  const tags = ((config as Record<string, unknown>).analyticsTags ?? {}) as Tags;

  // GA4 — ordinary code first (dataLayer + gtag queue), then the gtag.js loader.
  if (tags.ga4) {
    const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
    w.dataLayer = w.dataLayer || [];
    w.gtag = function () {
      w.dataLayer!.push(arguments);
    };
    w.gtag("js", new Date());
    w.gtag("config", tags.ga4);
    load(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`);
  }

  // Microsoft Clarity — its queue, then the tag loader.
  if (tags.clarity) {
    const w = window as unknown as {
      clarity?: ((...args: unknown[]) => void) & { q?: unknown[] };
    };
    w.clarity = w.clarity || function (...args: unknown[]) {
      const queue = (w.clarity as { q?: unknown[] }).q ?? ((w.clarity as { q: unknown[] }).q = []);
      queue.push(args);
    };
    load(`https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`);
  }

  // Google Tag Manager — dataLayer boot, then gtm.js?id=…
  if (tags.gtm) {
    const w = window as unknown as { dataLayer?: unknown[] };
    w.dataLayer = w.dataLayer || [];
    w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
    load(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`);
  }

  // Cloudflare Web Analytics — the beacon token travels as data-cf-beacon.
  if (tags.cloudflare) {
    load("https://static.cloudflareinsights.com/beacon.min.js", {
      "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
    });
  }

  // Plausible — the src comes from the config (never written here) and only
  // an https URL is ever loaded.
  const plausibleSrc = tags.plausible?.src;
  if (plausibleSrc) {
    let ok = false;
    try {
      ok = new URL(plausibleSrc).protocol === "https:";
    } catch {
      ok = false;
    }
    if (ok) load(plausibleSrc, { "data-domain": tags.plausible?.domain ?? "" });
  }
}

export function Analytics() {
  // Production build only: the preview and the local dev server never report.
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    loadTags();
  }, []);

  return null;
}

export default Analytics;
