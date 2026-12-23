"use client";
// The site's own measurement for the first funnel step — "Used the tool" (owner request orq_r1x7fa4aq7).
// The platform kit (components/SiteEvents.tsx) reports page_view, task_start (on the first run), task_complete,
// export, paywall_shown and cta_click; what it never sees is the step before the run starts: a visitor opening the
// tool page and beginning to use it. This watcher records it, once per page view, only inside the tool's own
// marked area ([data-tool-output] and [data-tool-demo]), never on an example control the visitor did not press.
// Events go through the site's track() and carry kit:true so the kit's own reporting (which looks for non-kit rows)
// does not double-count them.
import { track, mayReport } from "./shipsite-events";

declare global {
  interface Window {
    __shipsiteToolUsage?: boolean;
    __shipsiteToolUsageInstalled?: boolean;
  }
}

const SAMPLE = "[data-shipsite-sample], [data-demo-sample], [data-audio-example], [data-product-demo='public-sample']";
const TOOL_MARK = "[data-tool-output], [data-tool-demo], .ss-tool, [data-capability]";

function rootOf(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  return target.closest(TOOL_MARK);
}

/** Report one "used the tool" step for the current page view, at most once. */
export function recordToolUsage(detail: { kind: string; tool?: string }): void {
  if (typeof window === "undefined" || window.__shipsiteToolUsage) return;
  if (!mayReport()) return;
  window.__shipsiteToolUsage = true;
  track("tool_used", { kind: detail.kind, ...(detail.tool ? { tool: detail.tool } : {}) }, { kit: true });
}

/** Install the passive watcher once per document. */
export function installToolUsage(): void {
  if (typeof window === "undefined" || typeof document === "undefined" || window.__shipsiteToolUsageInstalled) return;
  window.__shipsiteToolUsageInstalled = true;

  // 1. The visitor starts entering their own data into the tool.
  document.addEventListener(
    "input",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(SAMPLE)) return;
      const root = rootOf(target);
      if (!root) return;
      if (target.matches("textarea, input:not([type]), input[type=text], [contenteditable=true]")) {
        recordToolUsage({ kind: "input", tool: root.getAttribute("data-tool-output") ?? root.getAttribute("data-tool-demo") ?? undefined });
      }
    },
    true,
  );

  // 2. The visitor presses the tool's own start/lookup control.
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(SAMPLE)) return;
      const button = target.closest("button, [role=button]");
      if (!button || button.closest("[disabled], [aria-disabled=true]")) return;
      const root = rootOf(button);
      if (!root) return;
      const label = (button.textContent ?? "").trim().toLowerCase();
      if (
        button.matches("[data-tool-start], [type=submit], .btn-primary") ||
        /calculate|find|search|lookup|show (?:the )?result/.test(label)
      ) {
        recordToolUsage({ kind: "action", tool: root.getAttribute("data-tool-output") ?? root.getAttribute("data-tool-demo") ?? undefined });
      }
    },
    true,
  );
}

/** The site's own "used the tool" step: a run of the tool finished and its result is there. */
export function markToolUsedOnce(root: Element): void {
  if (typeof window === "undefined" || window.__shipsiteToolUsage) return;
  const result = root.querySelector("[data-tool-output]");
  const state = result?.getAttribute("data-state") ?? root.getAttribute("data-state");
  if (state !== "ready" && state !== "success" && state !== "result") return;
  recordToolUsage({ kind: "result", tool: result?.getAttribute("data-tool-output") ?? root.getAttribute("data-capability") ?? undefined });
}


