import { Mail } from "lucide-react";

export default function ContactPage() {
  return (
    <article className="info-page policy-page contact-page wrap">
      <header className="policy-intro">
        <p className="eyebrow">WERKS · GET IN TOUCH</p>
        <h1>Contact<span className="accent-dot">.</span></h1>
        <p>For questions, concerns, or requests, contact WERKS Indonesia by email.</p>
      </header>
      <a className="button-secondary contact-email-link" href="mailto:werks.indonesia@gmail.com">
        <Mail size={16} aria-hidden="true" />
        werks.indonesia@gmail.com
      </a>
      <div className="policy-sections contact-privacy-requests">
        <section>
          <h2>Privacy Requests</h2>
          <p>You can contact us about personal data access, correction, export, deletion, or any other privacy-related request. You do not need to sign in, so this channel is available even if your account is suspended or banned.</p>
          <p>We may ask you to verify your identity before responding, especially for requests concerning a WERKS account.</p>
          <p>To request deletion of a WERKS account, email us with the subject “Account deletion request.” Account deletion is handled manually after identity and data-integrity review; sending a request does not delete an account automatically.</p>
          <p><a className="privacy-contact-link" href="mailto:werks.indonesia@gmail.com">werks.indonesia@gmail.com</a></p>
        </section>
      </div>
    </article>
  );
}
