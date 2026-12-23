"use client";
// The feedback invitation. mode="tool" opens after a successful run (owner request orq_r1vth9nfin: invite
// feedback after success); mode="plan" sits in the pricing page's FAQ, below the plans. Neither states a rating,
// a user count or a testimonial — the site does not invent any — and the funnel's own review_prompt event is
// counted by lib/shipsite-funnel.js when this element is visible (data-shipsite-review-prompt).
import { useEffect, useRef, useState } from "react";
import { track, mayReport } from "@/lib/shipsite-events";

type Mode = "plan" | "tool";

const TOOL_REASONS = ["easy", "useful", "missing", "unclear"] as const;
const PLAN_REASONS = ["right", "not-needed", "too-expensive", "missing"] as const;

const PLAN_LABELS: Record<(typeof PLAN_REASONS)[number], string> = {
  right: "The plan mix is right for me",
  "not-needed": "The free tier is enough for now",
  "too-expensive": "The paid price is too high",
  missing: "Something is missing",
};

const TOOL_LABELS: Record<(typeof TOOL_REASONS)[number], string> = {
  easy: "Yes, easy to use",
  useful: "Yes, useful",
  missing: "Something is missing",
  unclear: "Not clear",
};

export function ReviewInvite({
  mode = "tool",
  tool = "duty-estimate",
  id,
  title,
  note,
}: {
  mode?: Mode;
  tool?: "duty-estimate" | "hts-lookup";
  id?: string;
  title?: string;
  note?: string;
}) {
  const [sent, setSent] = useState(false);
  const [choice, setChoice] = useState("");
  const asked = useRef(false);
  const reasons = mode === "plan" ? PLAN_REASONS : TOOL_REASONS;
  const labels = mode === "plan" ? PLAN_LABELS : TOOL_LABELS;

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    if (mayReport()) {
      track(mode === "plan" ? "plan_feedback_shown" : "review_invite_shown", mode === "plan" ? {} : { tool }, { kit: true });
    }
  }, [mode, tool]);

  function send() {
    if (sent || !choice) return;
    setSent(true);
    if (mayReport()) {
      track(
        mode === "plan" ? "plan_feedback_submitted" : "review_submitted",
        mode === "plan" ? { reason: choice } : { tool, reason: choice },
        { kit: true },
      );
    }
  }

  if (sent) {
    return (
      <p className="review-invite review-invite-done" role="status">
        {mode === "plan"
          ? "Thank you — your answer is recorded and is read before the next pricing decision."
          : "Thank you — your answer is recorded and helps decide what the paid plans should add next."}
      </p>
    );
  }

  return (
    <div className="review-invite" id={id} data-shipsite-review-prompt data-tool={tool}>
      {title ? (
        <h3 className="review-invite-q">{title}</h3>
      ) : (
        <p className="review-invite-q">{note ?? "Was this estimate useful? Your answer shapes what the paid plans add next."}</p>
      )}
      <div className="review-invite-row" role="group" aria-label={title ?? note ?? "Was this estimate useful?"}>
        {reasons.map((reason) => (
          <button
            key={reason}
            type="button"
            className={choice === reason ? "review-chip is-on" : "review-chip"}
            aria-pressed={choice === reason}
            onClick={() => setChoice(reason)}
          >
            {labels[reason]}
          </button>
        ))}
        <button type="button" className="review-send" onClick={send} disabled={!choice}>
          Send
        </button>
      </div>
    </div>
  );
}
