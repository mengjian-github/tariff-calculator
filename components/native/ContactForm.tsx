"use client";

// The contact form: posts the message to the site's own Worker, which stores
// it in D1 and answers with a status the page shows next to the form.
import { useState } from "react";

import type { UiStrings } from "@/lib/ui-strings";

export function ContactForm({ t }: { t: UiStrings }) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setStatus(t.contactSending);
    setOk(false);
    try {
      const response = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
          path: window.location.pathname,
        }),
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (response.ok && body?.ok) {
        setStatus(t.contactStored);
        setOk(true);
        form.reset();
      } else {
        setStatus(body?.error ? `${t.contactFailed} (${body.error})` : t.contactFailed);
      }
    } catch {
      setStatus(t.contactFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="contact-form" data-shipsite-contact onSubmit={(e) => void submit(e)}>
      <div className="contact-field">
        <label htmlFor="contact-email">{t.contactEmailLabel}</label>
        <input
          id="contact-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder={t.contactEmailPlaceholder}
        />
      </div>
      <div className="contact-field">
        <label htmlFor="contact-message">{t.contactMessageLabel}</label>
        <textarea
          id="contact-message"
          name="message"
          rows={6}
          required
          placeholder={t.contactMessagePlaceholder}
        />
      </div>
      <button className="ss-primary contact-submit" type="submit" disabled={busy} aria-busy={busy}>
        {busy ? t.contactSending : t.contactSend}
      </button>
      <p
        className={ok ? "contact-status contact-status-ok" : "contact-status"}
        data-shipsite-status
        role="status"
        aria-live="polite"
      >
        {status ?? ""}
      </p>
    </form>
  );
}
