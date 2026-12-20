// worker/index.ts
// Cloudflare Worker for the Performance Monitor (speed.morningreadout.com).
// It serves the static Next.js export from ./out and keeps three kinds of data
// in KV:
//   browser:<id>  each browser's site list and email settings (id = random cookie)
//   lab:<url>     the daily Lighthouse history the Mac runner records
//   audits:<url>  the problems from the newest test, phone and desktop
// Google's APIs are called from the browser and the Mac, never from here,
// because Lighthouse results are too big to parse inside the free plan's CPU limit.

interface Env {
  ASSETS: Fetcher;
  DATA: KVNamespace;
  /** Sends the report emails. It can send only to confirmed Email Routing addresses. */
  EMAIL?: SendEmail;
  /** The token the Mac runner sends as "Authorization: Bearer <token>". */
  RUNNER_TOKEN?: string;
  REPORT_FROM?: string;
  /** Cloudflare API token that can only read and add Email Routing addresses. */
  CF_EMAIL_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

interface Site {
  url: string;
  addedAt: string;
}

interface BrowserRecord {
  sites: Site[];
  email?: { email: string; frequency: "daily" | "weekly"; stopToken: string };
  updatedAt: string;
}

interface LabPoint {
  at: string;
  formFactor: "phone" | "desktop";
  [metric: string]: number | null | string;
}

const MAX_SITES = 15;
const MAX_POINTS = 240; // 120 days of phone + desktop
const BROWSER_COOKIE = "pm_browser";
const APP_HEADER = "performance-monitor";
const EMAIL_RE = /^[^\s@<>",;]{1,64}@[^\s@<>",;]{1,255}\.[a-z]{2,}$/i;
const METRIC_KEYS = ["score", "a11y", "lcp", "tbt", "cls", "fcp", "ttfb"];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

function noIndex(response: Response): Response {
  const out = new Response(response.body, response);
  out.headers.set("X-Robots-Tag", "noindex, nofollow");
  return out;
}

/** Only public http(s) URLs on standard ports. Blocks localhost and private IP ranges. */
export function safeTarget(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".") || host === "localhost" || /\.(localhost|local|internal)$/.test(host)) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) return null;
  }
  if (host.includes(":")) return null;
  url.hash = "";
  return url;
}

function cookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

/** Same-origin requests from the app only. */
function fromApp(request: Request): boolean {
  if (request.headers.get("X-Requested-With") !== APP_HEADER) return false;
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  return new URL(origin).host === new URL(request.url).host;
}

function fromRunner(request: Request, env: Env): boolean {
  return !!env.RUNNER_TOKEN && request.headers.get("Authorization") === `Bearer ${env.RUNNER_TOKEN}`;
}

async function limited(request: Request, env: Env, bucket: string): Promise<boolean> {
  if (!env.LIMITER) return false;
  const { success } = await env.LIMITER.limit({ key: `${bucket}:${request.headers.get("CF-Connecting-IP") ?? "unknown"}` });
  return !success;
}

/** Email Routing addresses on the account, lower-cased, with whether each confirmed. */
async function recipients(env: Env): Promise<Map<string, boolean> | null> {
  if (!env.CF_EMAIL_TOKEN || !env.CF_ACCOUNT_ID) return null;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/routing/addresses?per_page=50`, {
    headers: { Authorization: `Bearer ${env.CF_EMAIL_TOKEN}` },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { result?: Array<{ email: string; verified?: string | null }> };
  return new Map((body.result ?? []).map((a) => [a.email.toLowerCase(), !!a.verified]));
}

/** Adds an address to Email Routing. Cloudflare then emails it a confirmation link. */
async function addRecipient(env: Env, email: string): Promise<boolean> {
  if (!env.CF_EMAIL_TOKEN || !env.CF_ACCOUNT_ID) return false;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/routing/addresses`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CF_EMAIL_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return res.ok;
}

const emptyRecord = (): BrowserRecord => ({ sites: [], updatedAt: new Date().toISOString() });

async function readBrowser(env: Env, id: string): Promise<BrowserRecord> {
  return (await env.DATA.get<BrowserRecord>(`browser:${id}`, "json")) ?? emptyRecord();
}

async function writeBrowser(env: Env, id: string, record: BrowserRecord) {
  record.updatedAt = new Date().toISOString();
  await env.DATA.put(`browser:${id}`, JSON.stringify(record));
}

/** What a browser sees of its own record: no stop token. */
async function view(env: Env, record: BrowserRecord) {
  let email = null;
  if (record.email) {
    const known = await recipients(env);
    email = { email: record.email.email, frequency: record.email.frequency, confirmed: known?.get(record.email.email.toLowerCase()) ?? null };
  }
  return { sites: record.sites, email };
}

/** The app's API for one browser: its sites and its email settings. */
async function browserApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (!fromApp(request)) return json({ error: "This API only answers the Performance Monitor app." }, 403);
  const existing = cookie(request, BROWSER_COOKIE);
  const id = existing && /^[0-9a-f-]{36}$/.test(existing) ? existing : crypto.randomUUID();
  const reply = (body: unknown, status = 200) => {
    const res = json(body, status);
    if (id !== existing) res.headers.append("Set-Cookie", `${BROWSER_COOKIE}=${id}; Max-Age=63072000; Path=/; HttpOnly; Secure; SameSite=Lax`);
    return res;
  };
  if (request.method !== "GET" && (await limited(request, env, "write"))) return reply({ error: "Too many changes. Wait a minute and try again." }, 429);
  const record = await readBrowser(env, id);

  if (url.pathname === "/api/me" && request.method === "GET") return reply(await view(env, record));

  if (url.pathname === "/api/sites") {
    if (request.method === "POST") {
      let body: { url?: unknown };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return reply({ error: "Send JSON." }, 400);
      }
      const target = safeTarget(body.url);
      if (!target) return reply({ error: "Enter a public web address, like example.com." }, 400);
      if (record.sites.some((s) => s.url === target.href)) return reply(await view(env, record));
      if (record.sites.length >= MAX_SITES) return reply({ error: `You can track up to ${MAX_SITES} sites. Remove one first.` }, 400);
      record.sites.push({ url: target.href, addedAt: new Date().toISOString() });
      await writeBrowser(env, id, record);
      return reply(await view(env, record));
    }
    if (request.method === "DELETE") {
      const target = url.searchParams.get("url");
      record.sites = record.sites.filter((s) => s.url !== target);
      await writeBrowser(env, id, record);
      return reply(await view(env, record));
    }
  }

  if (url.pathname === "/api/email") {
    if (request.method === "POST") {
      let body: { email?: unknown; frequency?: unknown };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return reply({ error: "Send JSON." }, 400);
      }
      const email = String(body.email ?? "").trim();
      if (!EMAIL_RE.test(email)) return reply({ error: "Enter the email address to send the report to." }, 400);
      const known = await recipients(env);
      if (!known) return reply({ error: "Email is not set up on this server." }, 501);
      let confirmed = known.get(email.toLowerCase());
      if (confirmed === undefined) {
        if (!(await addRecipient(env, email))) return reply({ error: "Cloudflare would not add that address. Check it and try again." }, 502);
        confirmed = false;
      }
      record.email = { email, frequency: body.frequency === "weekly" ? "weekly" : "daily", stopToken: record.email?.stopToken ?? crypto.randomUUID() };
      await writeBrowser(env, id, record);
      return reply({ ...(await view(env, record)), email: { email, frequency: record.email.frequency, confirmed } });
    }
    if (request.method === "DELETE") {
      delete record.email;
      await writeBrowser(env, id, record);
      return reply(await view(env, record));
    }
  }
  return reply({ error: "Unknown request." }, 404);
}

/** GET /api/lab?url= : the daily lab history for one page. It is public test data. */
async function labHistory(request: Request, env: Env, url: URL): Promise<Response> {
  if (!fromApp(request)) return json({ error: "This API only answers the Performance Monitor app." }, 403);
  const target = safeTarget(url.searchParams.get("url"));
  if (!target) return json({ error: "Unknown page." }, 400);
  const [points, audits] = await Promise.all([
    env.DATA.get<LabPoint[]>(`lab:${target.href}`, "json"),
    env.DATA.get<Record<string, unknown>>(`audits:${target.href}`, "json"),
  ]);
  return json({ points: points ?? [], audits: audits ?? {} });
}

/** The Mac runner's API: read every browser's sites, store lab results, and send email. */
async function runnerApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (!fromRunner(request, env)) return json({ error: "Not allowed." }, 403);

  if (url.pathname === "/api/runner/state" && request.method === "GET") {
    const browsers: Array<{ id: string } & BrowserRecord> = [];
    let cursor: string | undefined;
    do {
      const page = await env.DATA.list({ prefix: "browser:", cursor });
      for (const key of page.keys) {
        const record = await env.DATA.get<BrowserRecord>(key.name, "json");
        if (record) browsers.push({ id: key.name.slice("browser:".length), ...record });
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return json({ browsers });
  }

  if (url.pathname === "/api/runner/lab" && request.method === "GET") {
    const target = safeTarget(url.searchParams.get("url"));
    if (!target) return json({ error: "Unknown page." }, 400);
    return json({ points: (await env.DATA.get<LabPoint[]>(`lab:${target.href}`, "json")) ?? [] });
  }

  if (url.pathname === "/api/runner/lab" && request.method === "POST") {
    const body = (await request.json()) as { url?: unknown; points?: LabPoint[]; audits?: Record<string, unknown> };
    const target = safeTarget(body.url);
    if (!target || !Array.isArray(body.points)) return json({ error: "Send url and points." }, 400);
    const clean = body.points
      .filter((p) => typeof p.at === "string" && (p.formFactor === "phone" || p.formFactor === "desktop"))
      .map((p) => {
        const point: LabPoint = { at: p.at, formFactor: p.formFactor };
        for (const k of METRIC_KEYS) point[k] = typeof p[k] === "number" && Number.isFinite(p[k]) ? (p[k] as number) : null;
        return point;
      });
    const key = `lab:${target.href}`;
    const old = (await env.DATA.get<LabPoint[]>(key, "json")) ?? [];
    await env.DATA.put(key, JSON.stringify([...old, ...clean].slice(-MAX_POINTS)));
    // The newest problems for each form factor: { phone: { at, failing }, desktop: ... }.
    if (body.audits && typeof body.audits === "object") {
      const text = JSON.stringify(body.audits);
      if (text.length < 60_000) await env.DATA.put(`audits:${target.href}`, text);
    }
    return json({ ok: true, stored: clean.length });
  }

  if (url.pathname === "/api/runner/send" && request.method === "POST") {
    if (!env.EMAIL) return json({ error: "Email is not set up on this server." }, 501);
    const body = (await request.json()) as { browser?: string; subject?: string; html?: string; text?: string };
    if (!body.browser || !body.subject || !body.html || !body.text) return json({ error: "Send browser, subject, html, and text." }, 400);
    // Mail goes only to the address that browser saved.
    const record = await env.DATA.get<BrowserRecord>(`browser:${body.browser}`, "json");
    if (!record?.email) return json({ error: "That browser has no email report." }, 400);
    try {
      const result = await env.EMAIL.send({
        from: { name: "Morning Readout", email: env.REPORT_FROM ?? "reports@morningreadout.com" },
        to: record.email.email,
        subject: body.subject.slice(0, 200),
        html: body.html,
        text: body.text,
      });
      return json({ ok: true, id: result.messageId });
    } catch (error) {
      return json({ error: `Cloudflare did not send the email: ${(error as Error).message}` }, 502);
    }
  }
  return json({ error: "Unknown request." }, 404);
}

/** The "Stop these emails" link in each report. */
async function stopLink(env: Env, url: URL): Promise<Response> {
  const page = (message: string, status = 200) =>
    new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Performance Monitor</title><link rel="stylesheet" href="/notice.css"></head><body><main><h1>Performance Monitor</h1><p>${message}</p><p><a href="/">Open the Performance Monitor</a></p></main></body></html>`,
      { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
    );
  const id = url.searchParams.get("b") ?? "";
  const token = url.searchParams.get("t") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return page("This link is not complete.", 400);
  const record = await env.DATA.get<BrowserRecord>(`browser:${id}`, "json");
  if (!record?.email || record.email.stopToken !== token) return page("These emails were already stopped, or the link is not complete.", 404);
  delete record.email;
  await writeBrowser(env, id, record);
  return page("Stopped. You will not get more speed reports.");
}

/**
 * The "Open your report" link in each email. It opens the emailed site list in
 * the browser that clicks it, on any device, by setting that browser's cookie.
 */
async function openLink(env: Env, url: URL): Promise<Response> {
  const id = url.searchParams.get("b") ?? "";
  const token = url.searchParams.get("t") ?? "";
  const record = /^[0-9a-f-]{36}$/.test(id) ? await env.DATA.get<BrowserRecord>(`browser:${id}`, "json") : null;
  // A stopped or wrong link still opens the app, with the browser's own list.
  if (!record?.email || record.email.stopToken !== token) return Response.redirect(new URL("/", url).toString(), 302);
  // Open the dashboard with this browser's sites in the address, so the email
  // button shows them in any browser, and a bookmark of that page keeps them.
  const sites = record.sites.map((s) => s.url.replace(/^https:\/\//, "").replace(/\/$/, ""));
  const query = sites.length ? `?${new URLSearchParams({ sites: sites.join(",") })}` : "";
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/${query}`,
      "Cache-Control": "no-store",
      "Set-Cookie": `${BROWSER_COOKIE}=${id}; Max-Age=63072000; Path=/; HttpOnly; Secure; SameSite=Lax`,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/stop" || url.pathname === "/stop/") return noIndex(await stopLink(env, url));
    if (url.pathname === "/open" || url.pathname === "/open/") return noIndex(await openLink(env, url));
    // Pages are open to search engines; the email links and the API are not.
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (url.pathname.startsWith("/api/runner/")) return noIndex(await runnerApi(request, env, url));
    if (url.pathname === "/api/lab" && request.method === "GET") return noIndex(await labHistory(request, env, url));
    return noIndex(await browserApi(request, env, url));
  },
} satisfies ExportedHandler<Env>;
