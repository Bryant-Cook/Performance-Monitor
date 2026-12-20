"use client";
// src/components/EmailForm.tsx
// Sends this browser's sites as a daily or weekly email. The same form as the
// Localization Checker: where it goes, how often, and one button.

import { useId, useState } from "react";
import { saveEmail, stopEmail, type Me } from "@/lib/api";
import type { EmailSettings } from "@/lib/types";

interface Props {
  current: EmailSettings | null;
  disabled: boolean;
  onChange: (me: Me) => void;
}

export default function EmailForm({ current, disabled, onChange }: Props) {
  const ids = { title: useId(), email: useId(), when: useId() };
  const [email, setEmail] = useState(current?.email ?? "");
  const [frequency, setFrequency] = useState<"daily" | "weekly">(current?.frequency ?? "weekly");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await saveEmail(email.trim(), frequency);
    setBusy(false);
    if (result.error) return setMessage(result.error);
    onChange(result);
    const when = frequency === "daily" ? "every morning" : "every Monday morning";
    setMessage(
      result.email?.confirmed === false
        ? `Saved. Cloudflare sent a confirmation email to ${email.trim()}. Click its link, and reports start ${when}.`
        : `Saved. You will get a speed report ${when}.`,
    );
  }

  async function stop() {
    setBusy(true);
    const result = await stopEmail();
    setBusy(false);
    if (result.error) return setMessage(result.error);
    onChange(result);
    setMessage("Stopped. No more speed reports will be sent.");
  }

  return (
    <form className="schedule" onSubmit={submit} aria-labelledby={ids.title}>
      <h2 className="schedule__title" id={ids.title}>
        Email me a speed report
      </h2>
      <div className="schedule__row">
        <div className="schedule__field">
          <label htmlFor={ids.email}>Send to</label>
          <input id={ids.email} type="email" autoComplete="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="schedule__field">
          <label htmlFor={ids.when}>How often</label>
          <span className="select">
            <select id={ids.when} value={frequency} onChange={(e) => setFrequency(e.target.value as "daily" | "weekly")}>
              <option value="daily">Every morning</option>
              <option value="weekly">Every Monday morning</option>
            </select>
          </span>
        </div>
        <div className="schedule__field">
          <span className="schedule__spacer" aria-hidden="true">
            &nbsp;
          </span>
          <button type="submit" className="button button--primary schedule__save" disabled={busy || disabled}>
            {busy ? "Saving…" : current ? "Update email report" : "Save email report"}
          </button>
        </div>
      </div>
      <p className="field__hint">
        {disabled
          ? "Add a site first. The report covers every site in your list."
          : "The report covers every site in your list, with what changed since the last one. A new address gets one confirmation email from Cloudflare first."}
      </p>
      {current && (
        <p className="muted">
          Now sending {current.frequency === "daily" ? "every morning" : "every Monday morning"} to {current.email}
          {current.confirmed === false ? ", once the address confirms Cloudflare's email" : ""}.{" "}
          <button type="button" className="link-button" onClick={stop} disabled={busy}>
            Stop these emails
          </button>
        </p>
      )}
      <p className="status" role="status" aria-live="polite">
        {message}
      </p>
    </form>
  );
}
