import Image from "next/image";

export default function DonatePage() {
  return (
    <section className="donate-page wrap">
      <p className="eyebrow"><span className="eyebrow-line" /> A NOTE FROM THE CREATOR</p>
      <div className="donate-intro">
        <div>
          <h1>Big love for little <em>WERKS.</em></h1>
          <p className="donate-lead">
            WERKS is an independent space for designers to share job opportunities and connect with fellow creatives. If you love what we&apos;re building, your support helps us keep going and make WERKS even better.
          </p>
        </div>
        <div className="donate-visual">
          <div className="donate-hero-art" aria-hidden="true">
            <Image src="/images/donate-hero-illustration.png" alt="" fill priority sizes="(max-width: 700px) 90vw, 48vw" />
          </div>
          <a className="button-primary donate-support-cta" href="https://sociabuzz.com/werks/tribe" target="_blank" rel="noopener noreferrer">
            Support Us
          </a>
          <p className="donate-support-note">Support is handled by Sociabuzz, an external platform. WERKS does not directly process payments. Any information you provide there is subject to Sociabuzz&apos;s terms and privacy policy.</p>
        </div>
      </div>
    </section>
  );
}
