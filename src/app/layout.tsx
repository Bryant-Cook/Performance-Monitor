// src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import Backdrop, { FooterChart } from "@/components/Backdrop";
import SiteNav from "@/components/SiteNav";
import ThemeToggle from "@/components/ThemeToggle";
import "@/styles/main.scss";

export const metadata: Metadata = {
  title: "Performance Monitor",
  description: "Core Web Vitals, Lighthouse scores, and accessibility for your sites, from Google's real-visitor data and daily lab tests.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f8" },
    { media: "(prefers-color-scheme: dark)", color: "#10141a" },
  ],
};

// Runs before the first paint, so the page never flashes the wrong theme.
// Dark is the default. The light theme shows only after you turn dark mode off.
const themeScript = `try{if(localStorage.getItem("theme")!=="light")document.body.classList.add("dark-theme")}catch(e){document.body.classList.add("dark-theme")}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/plex-sans.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Backdrop />
        <header className="site-header">
          <div className="container site-header__inner">
            <p className="site-header__name">
              {/* The favicon's rising grid, drawn inline so it stays sharp. Decorative. */}
              <svg className="site-header__mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
                <rect width="32" height="32" rx="7" fill="#10141a" />
                <g transform="translate(5 5)">
                  <rect width="6" height="6" rx="1.2" fill="#3a2a1a" />
                  <rect x="8" width="6" height="6" rx="1.2" fill="#3a2a1a" />
                  <rect x="16" width="6" height="6" rx="1.2" fill="#ffe0c2" />
                  <rect y="8" width="6" height="6" rx="1.2" fill="#3a2a1a" />
                  <rect x="8" y="8" width="6" height="6" rx="1.2" fill="#ffa04d" />
                  <rect x="16" y="8" width="6" height="6" rx="1.2" fill="#ffa04d" />
                  <rect y="16" width="6" height="6" rx="1.2" fill="#ffa04d" />
                  <rect x="8" y="16" width="6" height="6" rx="1.2" fill="#ffa04d" />
                  <rect x="16" y="16" width="6" height="6" rx="1.2" fill="#ffa04d" />
                </g>
              </svg>
              Performance Monitor
            </p>
            <SiteNav current="speed" />
            <ThemeToggle />
          </div>
        </header>
        <main id="main" className="container main">
          {children}
        </main>
        <footer className="container site-footer">
          <FooterChart />
          <p className="muted">Real-visitor data comes from Google&apos;s Chrome UX Report. Lab tests run on Google&apos;s PageSpeed Insights.</p>
        </footer>
      </body>
    </html>
  );
}
