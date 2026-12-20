// scripts/collect.ts
// The morning run. launchd starts it every day at 6:00 AM (see
// scripts/com.morningreadout.speed.plist). It tests every site in every
// browser's list with Lighthouse on phone and desktop, stores the results as
// that day's lab history, and sends the email reports that are due.
//
// Usage:
//   npx tsx scripts/collect.ts            test, store, and send what is due
//   npx tsx scripts/collect.ts --send-all send every email report, daily or weekly
//   npx tsx scripts/collect.ts --dry-run  test and print the emails; store and send nothing

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fieldSummary } from "../src/lib/crux";
import { buildEmail, type SiteReport } from "../src/lib/email";
import { runLighthouse } from "../src/lib/lighthouse";
import type { FormFactor } from "../src/lib/metrics";
import type { LabPoint, LabResult } from "../src/lib/types";

const API = process.env.PM_API ?? "https://speed.morningreadout.com";
const CREDENTIALS = process.env.PM_CREDENTIALS ?? join(homedir(), "Documents/GitHub/Personal-Scripts/credentials.md");
const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry-run");
const FORMS: FormFactor[] = ["phone", "desktop"];

function secret(name: string, envName: string): string {
  if (process.env[envName]) return process.env[envName]!;
  const text = existsSync(CREDENTIALS) ? readFileSync(CREDENTIALS, "utf8") : "";
  // Anchored to the start of the line, so "speedKey" never matches "pagespeedKey".
  const match = text.match(new RegExp(`^- \\*\\*${name}:\\*\\*\\s*(\\S+)`, "m"));
  if (!match) throw new Error(`${name} is missing. Add it to ${CREDENTIALS} or set ${envName}.`);
  return match[1];
}

const TOKEN = secret("speedRunnerToken", "PM_TOKEN");
const GOOGLE_KEY = secret("pagespeedApiKey", "PSI_KEY");
const HEADERS = { Authorization: `Bearer ${TOKEN}` };

interface Browser {
  id: string;
  sites: Array<{ url: string }>;
  email?: { email: string; frequency: "daily" | "weekly"; stopToken: string };
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...HEADERS, ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(`${path} answered HTTP ${res.status}: ${body.error ?? "no message"}`);
  return body;
}

async function pool<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await task(items[i]);
      }
    }),
  );
  return out;
}

/** Lighthouse sometimes times out on Google's side, so each test gets a second try. */
async function test(url: string, form: FormFactor): Promise<LabResult> {
  const first = await runLighthouse(url, GOOGLE_KEY, form);
  if (!first.error) return first;
  await new Promise((r) => setTimeout(r, 10_000));
  return runLighthouse(url, GOOGLE_KEY, form);
}

function notify(title: string, message: string) {
  try {
    execFileSync(join(homedir(), "bin/notify"), [title, message, `${API}/`]);
  } catch {
    // No notifier on this machine: the log has the message.
  }
}

const toPoint = (r: LabResult): LabPoint => ({ at: r.at, formFactor: r.formFactor, score: r.score, a11y: r.a11y, lcp: r.lcp, tbt: r.tbt, cls: r.cls, fcp: r.fcp, ttfb: r.ttfb });

async function main() {
  const started = Date.now();
  const { browsers } = await api<{ browsers: Browser[] }>("/api/runner/state");
  const urls = [...new Set(browsers.flatMap((b) => b.sites.map((s) => s.url)))];
  console.log(`${new Date().toISOString()} ${urls.length} sites in ${browsers.length} lists.`);
  if (!urls.length) return;

  // 1. Test every site on both devices, four at a time.
  const jobs = urls.flatMap((url) => FORMS.map((form) => ({ url, form })));
  const results = await pool(jobs, 4, async (job) => ({ ...job, result: await test(job.url, job.form) }));
  const failures = results.filter((r) => r.result.error);

  // 2. Remember yesterday's numbers for the email, then store today's.
  const previous = new Map<string, LabPoint[]>();
  for (const url of urls) {
    previous.set(url, (await api<{ points: LabPoint[] }>(`/api/runner/lab?${new URLSearchParams({ url })}`)).points);
    const mine = results.filter((r) => r.url === url && !r.result.error).map((r) => r.result);
    if (!mine.length || DRY) continue;
    const audits = Object.fromEntries(mine.map((r) => [r.formFactor, { at: r.at, failing: r.failing }]));
    await api("/api/runner/lab", { method: "POST", body: JSON.stringify({ url, points: mine.map(toPoint), audits }) });
  }
  console.log(`Tested ${jobs.length - failures.length} of ${jobs.length} in ${Math.round((Date.now() - started) / 1000)} s.`);

  // 3. Email the lists whose report is due. Weekly reports go out on Mondays.
  const monday = new Date().getDay() === 1;
  const due = browsers.filter((b) => b.email && b.sites.length && (args.has("--send-all") || b.email.frequency === "daily" || monday));
  const sendFailures: string[] = [];
  for (const browser of due) {
    const days = browser.email!.frequency === "daily" ? 1 : 7;
    const sites: SiteReport[] = [];
    for (const { url } of browser.sites) {
      const today = results.find((r) => r.url === url && r.form === "phone")?.result;
      const before = (previous.get(url) ?? []).filter((p) => p.formFactor === "phone" && Date.now() - Date.parse(p.at) > (days - 0.5) * 86_400_000).at(-1) ?? null;
      const field = await fieldSummary(url, "phone", GOOGLE_KEY).catch(() => null);
      sites.push({
        url,
        field,
        lab: today && !today.error ? today : null,
        previousLab: before,
        topProblems: (today?.failing ?? []).slice(0, 3).map((a) => (a.displayValue ? `${a.title} (${a.displayValue})` : a.title)),
        error: today?.error,
      });
    }
    const stopUrl = `${API}/stop?${new URLSearchParams({ b: browser.id, t: browser.email!.stopToken })}`;
    const openUrl = `${API}/open?${new URLSearchParams({ b: browser.id, t: browser.email!.stopToken })}`;
    const email = buildEmail(sites, browser.email!.frequency, stopUrl, new Date(), openUrl);
    if (DRY) {
      console.log(`\nTo: ${browser.email!.email}\nSubject: ${email.subject}\n\n${email.text}`);
      continue;
    }
    let sent = false;
    for (let attempt = 1; attempt <= 3 && !sent; attempt++) {
      try {
        const r = await api<{ ok?: boolean; id?: string }>("/api/runner/send", { method: "POST", body: JSON.stringify({ browser: browser.id, ...email }) });
        sent = !!r.ok;
        if (sent) console.log(`Sent "${email.subject}" to ${browser.email!.email} (${r.id}).`);
      } catch (error) {
        if (attempt === 3) sendFailures.push(`${browser.email!.email}: ${(error as Error).message}`);
        await new Promise((r) => setTimeout(r, attempt * 5000));
      }
    }
  }

  if (failures.length) console.error(`Lighthouse failed: ${failures.map((f) => `${f.url} (${f.form}): ${f.result.error}`).join("; ")}`);
  if (failures.length === jobs.length) notify("Speed monitor: every test failed", "Lighthouse did not test any site this morning. Check ~/Library/Logs/morning-readout-speed.log.");
  if (sendFailures.length) notify("Speed monitor: an email did not send", sendFailures.join(" "));
}

main().catch((error) => {
  console.error(`${new Date().toISOString()} ${(error as Error).message}`);
  notify("Speed monitor did not run", (error as Error).message);
  process.exit(1);
});
