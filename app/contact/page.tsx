import { Mail } from "lucide-react";

export default function ContactPage() {
  return (
    <article className="info-page policy-page contact-page wrap">
      <header className="policy-intro">
        <p className="eyebrow">WERKS · GET IN TOUCH</p>
        <h1>Contact<span className="accent-dot">.</span></h1>
        <p>For questions, concerns, or requests, contact WERKS by email. Operator: [FULL LEGAL NAME AS REGISTERED IN OSS — OWNER TO CONFIRM], an individual business operator. The owner reports that an individual micro-business NIB has been issued under KBLI 2025 code 63900 for a non-commercial web portal and/or digital platform. PSE registration is not complete and TDPSE has not been issued.</p>
        <p>This is pre-launch draft information. The operator identity and legally required Indonesian-language service information must be confirmed before publication. Do not send passwords, sign-in codes, recovery codes, or identity documents by email.</p>
      </header>
      <a className="button-secondary contact-email-link" href="mailto:werks.indonesia@gmail.com">
        <Mail size={16} aria-hidden="true" />
        werks.indonesia@gmail.com
      </a>
      <div className="policy-sections contact-privacy-requests">
        <section>
          <h2>Privacy Requests</h2>
          <p>You can contact us about access, correction, export, processing restriction, consent withdrawal where consent applies, account deletion, appeals, or another privacy concern. You do not need to sign in, including if your account is suspended or banned.</p>
          <p>Requests are handled manually. We may ask you to verify account ownership before sharing information or acting on a request. Some privacy duties have short statutory deadlines; identity checks do not automatically pause them. Production request handling has not been verified.</p>
          <p>To request deletion of a WERKS account, email us with the subject “Account deletion request.” A request does not delete an account automatically. The controlled deletion workflow passed development testing only and is not authorized or verified for production.</p>
          <p><a className="privacy-contact-link" href="mailto:werks.indonesia@gmail.com">werks.indonesia@gmail.com</a></p>
        </section>
      </div>
    </article>
  );
}
