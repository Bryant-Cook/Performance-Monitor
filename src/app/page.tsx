// src/app/page.tsx
import IntroArt from "@/components/IntroArt";
import Monitor from "@/components/Monitor";

export default function Home() {
  return (
    <>
      <section className="intro" aria-labelledby="page-title">
        <div className="intro__text">
          <h1 id="page-title">How fast are your sites for real people?</h1>
          <p className="intro__lede">
            Add your sites to see Core Web Vitals from Google&apos;s real-visitor data, Lighthouse speed and accessibility scores, and how each one
            changed over time. Every site in your list also gets a lab test each morning.
          </p>
        </div>
        <IntroArt />
      </section>
      <Monitor />
    </>
  );
}
