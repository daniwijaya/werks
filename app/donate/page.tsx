import Image from "next/image";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { isSupportUsEnabled } from "@/lib/support-us";

export function generateMetadata(): Metadata {
  if (!isSupportUsEnabled()) return { robots: { index: false, follow: false } };
  return { title: "Support Us | WERKS", description: "Learn about WERKS voluntary support." };
}

export default function DonatePage() {
  if (!isSupportUsEnabled()) notFound();

  return (
    <section className="donate-page wrap">
      <p className="eyebrow"><span className="eyebrow-line" /> A NOTE FROM THE CREATOR</p>
      <div className="donate-intro">
        <div>
          <h1>Big love for little <em>WERKS.</em></h1>
          <p className="donate-lead">
            WERKS is an independent community for sharing creative and design job information. Support is entirely optional; WERKS access and participation remain free. Supporters do not receive premium features, exclusive access, preferential moderation, or other special treatment.
          </p>
        </div>
        <div className="donate-visual">
          <div className="donate-hero-art" aria-hidden="true">
            <Image src="/images/donate-hero-illustration.png" alt="" fill priority sizes="(max-width: 700px) 90vw, 48vw" />
          </div>
          <a className="button-primary donate-support-cta" href="https://sociabuzz.com/werks/tribe" target="_blank" rel="noopener noreferrer">
            Support Us
          </a>
          <p className="donate-support-note">Support is handled through Sociabuzz, an external platform. Payment details and information you provide there are handled under Sociabuzz&apos;s terms and privacy notice; the information visible to WERKS depends on your choices. WERKS describes this as voluntary support, not as a charitable or tax-deductible donation. Compatibility with WERKS&apos;s registered non-commercial activity and tax treatment remain under review, so this draft does not confirm that the arrangement is cleared for public launch. A reviewed Bahasa Indonesia version is also required before publication.</p>
        </div>
      </div>
    </section>
  );
}
