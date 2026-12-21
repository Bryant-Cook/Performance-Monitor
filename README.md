# Performance Monitor

[![Checks](https://github.com/Bryant-Cook/Performance-Monitor/actions/workflows/checks.yml/badge.svg)](https://github.com/Bryant-Cook/Performance-Monitor/actions/workflows/checks.yml)

![Performance Monitor showing speed, Core Web Vitals, and accessibility scores for three sites](docs/screenshot.png)

A dashboard for Core Web Vitals, Lighthouse scores, and accessibility at https://speed.morningreadout.com. Anyone can add sites. Each browser keeps its own list, and nobody signs in.

## What it shows

- Real-visitor data from Google's Chrome UX Report (CrUX): the 75th percentile of LCP, INP, CLS, FCP, and TTFB over 28 days, with the spread of good, needs-improvement, and poor visits.
- Weekly trends for the last 25 weeks from the CrUX History API.
- Lab tests from PageSpeed Insights (Lighthouse): speed score, accessibility score, and the failing audits with the files or elements behind them. If a site has no real-visitor data, TBT (Total Blocking Time) stands in for INP.
- Daily lab history, which the Mac morning job collects.

## How it works

- The page is a static Next.js export. The browser calls Google's APIs directly with a key that only works from speed.morningreadout.com and local dev (`NEXT_PUBLIC_GOOGLE_KEY` in `.env.local`).
- A Cloudflare Worker (`worker/index.ts`) serves the page and stores each browser's sites, email settings, and the lab history in KV. A random cookie (`pm_browser`) identifies the browser.
- The address bar holds the view (`src/lib/share.ts`): `?sites=a.com,b.com&site=a.com&device=desktop`. A bookmark of it opens the same sites in any browser and adds any that browser does not list yet. The email button goes to `/open`, which sets the cookie and opens the same kind of link. Older `?add=` links still work.
- The Worker never calls Google: the free plan's 10 ms CPU limit is too short for Lighthouse.
- `scripts/collect.ts` runs on the Mac at 6:00 AM through launchd. It tests every site on phone and desktop, stores the results, and sends the email reports that are due. Daily reports go every morning, and weekly reports go on Mondays.
- Emails go through Cloudflare Email Routing, so each new address gets one confirmation email from Cloudflare first. Every email has a stop link.

## Commands

```sh
npm run preview          # build and serve on http://127.0.0.1:8800
npm test                 # unit tests
npm run typecheck
npm run lint
npm run collect -- --dry-run   # test every site, print the emails, store and send nothing
npm run deploy
```

## Configuration

- `.env.local`: `NEXT_PUBLIC_GOOGLE_KEY` (browser key, referrer-locked).
- `.dev.vars` for local Worker secrets: `RUNNER_TOKEN`, `CF_EMAIL_TOKEN`.
- Worker secrets: `RUNNER_TOKEN` (the morning job's key) and `CF_EMAIL_TOKEN` (adds Email Routing addresses).
- The morning job reads `speedRunnerToken` and `pagespeedApiKey` from the credentials file, or `PM_TOKEN` and `PSI_KEY` from the environment.

To install the morning job:

```sh
cp scripts/com.morningreadout.speed.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.morningreadout.speed.plist
```

The log is at `~/Library/Logs/morning-readout-speed.log`.
