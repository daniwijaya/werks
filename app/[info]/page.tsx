import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

const content: Record<string, { title: string; body: string }> = {
  sources: {
    title: "Data sources",
    body: "WERKS is a community-driven platform where people share design job opportunities in Indonesia. Opportunities are shared by users; WERKS does not automatically collect listings from external job sources or act as a recruitment intermediary.",
  },
};

const policyPages: Record<string, { title: string; intro: string; introParagraphs?: string[]; subtitle?: string; signoff?: string; sections: { heading: string; paragraphs: string[]; bullets?: string[]; closingParagraphs?: string[]; emailLink?: string; referenceLinks?: { label: string; href: string }[]; groups?: { heading: string; paragraphs?: string[]; bullets?: string[] }[] }[] }> = {
  privacy: {
    title: "Privacy Policy",
    subtitle: "Your privacy matters to us.",
    intro: "",
    introParagraphs: ["WERKS is an independent community platform for sharing and discovering creative and design job opportunities in Indonesia. This policy explains what information we handle, why we use it, and how to contact us about your privacy.", "This is a pre-launch draft. Before publication, WERKS must confirm the legally responsible party, the legal basis for each use of information, and the requirements for international processing."],
    sections: [
      { heading: "1. Information We Collect", paragraphs: ["When you use WERKS, we may handle the information you provide and the information needed to run your account and community activity."], groups: [
        { heading: "Your account", bullets: ["Your name, email address, and profile image supplied through Google Sign-In.", "A Google account identifier and sign-in records used to connect to your WERKS account. WERKS does not ask for your Google password."] },
        { heading: "Your community activity", bullets: ["Opportunity posts, categories, links, and link labels you submit, plus drafts saved in WERKS or in your browser.", "Bookmarks, appreciations, and reports. A report may include the reason you choose and an explanation you provide.", "Moderation decisions, account restrictions, privacy requests, and limited records needed to handle them."] },
      ] },
      { heading: "2. How We Use Information", paragraphs: ["We use information to provide Google Sign-In and manage accounts; publish, save, and appreciate community posts; screen posts for safety; review reports and appeals; administer account restrictions; respond to privacy requests; and protect the service.", "WERKS is still confirming the legal basis for each of these purposes. This draft does not assign or claim a particular legal basis."] },
      { heading: "3. Posts, Reports, and Moderation", paragraphs: ["Posts you publish and the author information shown with them may be visible to the public. Bookmarks and appreciations are account activity. Drafts are not public unless you publish them. Please avoid putting sensitive personal information in posts or reports.", "WERKS uses automated screening to check post text and link information. The relevant content is sent to OpenAI's Moderation API. A check may allow a post to appear, ask for changes, reject it, or leave it pending. These checks can be wrong and do not verify that a job or recruiter is genuine. Administrators also review reports and may remove posts or issue account warnings, suspensions, or bans.", "You can report a post without signing in. An anonymous report uses a short-lived cookie to help limit repeat reports. You can ask WERKS by email to review a moderation decision; appeals are handled manually."] },
      { heading: "4. Providers and Contributions", paragraphs: ["WERKS uses Google for sign-in, Vercel for hosting, Neon for its database, and OpenAI for automated post screening. Sociabuzz hosts the external page for voluntary contributions. These providers may handle information as needed to provide their services, under their own terms and privacy notices.", "For contributions, Sociabuzz may ask for an amount, message, name, email, and optional audio. The form offers an anonymous-name choice and an option to hide your email from Werks Indonesia. Information available to WERKS depends on your choices. The payment methods, checkout details, and other payment processors have not yet been confirmed.", "We are still confirming how long these services retain information in WERKS's production setup. This notice will be updated before launch if those details change what information is handled."] },
      { heading: "5. Cookies and Sessions", paragraphs: ["Essential cookies help keep you signed in and support core features. If you report a post anonymously, a short-lived cookie may help limit repeat reports. Blocking cookies in your browser may affect sign-in or report continuity."] },
      { heading: "6. Retention and Deletion", paragraphs: ["A draft is assigned a 30-day expiry. A published post is intended to stop appearing publicly after 30 days. Expiry changes whether a post is shown; it does not by itself permanently delete the database record. Removed posts can also remain stored until separately deleted.", "WERKS does not automatically delete every type of record when a period ends. Manual cleanup is currently limited to expired sessions and certain database-only drafts; availability of this process after public launch has not been confirmed. Other records may need separate review and deletion. An active restriction, privacy request, appeal, or legal hold may delay cleanup, and limited records may be kept to document a case or security action.", "Production backup and recovery arrangements have not been confirmed. Restoring an older backup can bring back information deleted later, so recovered data must be reviewed before it is used."] },
      { heading: "7. Privacy Requests and Your Rights", paragraphs: ["Email WERKS to ask for access to or correction, export, or deletion of your personal information, or to raise another privacy concern. You do not need to sign in, even if your account is suspended or banned. We may verify your identity before sharing account information or acting on a request.", "Requests are handled manually. Exports are prepared by an administrator and, when available, delivered in an encrypted file through separately verified channels. Self-service account deletion is not available. Account deletion requests are handled through a controlled manual process, but its availability after public launch has not been confirmed. A request does not automatically delete an account.", "Depending on applicable law and your circumstances, you may also ask about how your information is used, request a copy or restriction of processing, withdraw consent where consent is the basis, object to certain solely automated decisions, or submit a complaint. WERKS may need to protect other people’s information or retain limited records for a justified purpose, so not every request results in every record being deleted or exported. These requests are considered under applicable law, including Indonesia's Personal Data Protection Law, Law No. 27 of 2022."], referenceLinks: [{ label: "Official text of Law No. 27 of 2022 (JDIH Kemkomdigi)", href: "https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/undangundang%20nomor%2027%20tahun%202022" }] },
      { heading: "8. International Processing and Security", paragraphs: ["Some providers may handle information outside Indonesia. We are confirming which locations apply to WERKS after public launch and what legal protections are required. This draft does not claim those details are settled.", "WERKS uses controls to limit access to accounts and sensitive administrative functions, but no online service can guarantee security. If an incident occurs, WERKS will assess it and provide notices required by applicable law."] },
      { heading: "9. External Links, Children, and Contact", paragraphs: ["WERKS posts may link to employers and other websites. Those services have their own privacy practices; check them before sharing your CV or other personal information. WERKS is intended for people exploring creative and design careers and is not designed primarily for children. If you believe a child's information has been submitted, contact us for review.", "For questions, complaints, moderation appeals, or privacy requests, email WERKS at the address below. This policy may change as the service and its verified practices change."], emailLink: "werks.indonesia@gmail.com" },
    ],
    signoff: "Stay creative. Stay safe. Don't Stop Designing.",
  },
  disclaimer: {
    title: "Disclaimer",
    subtitle: "Share openly. Stay informed. Stay safe.",
    intro: "WERKS is an independent, community-driven platform for people to share design job opportunities in Indonesia. WERKS is not a recruitment agency, employment agency, or intermediary between job seekers and employers.",
    sections: [
      { heading: "Information Accuracy", paragraphs: ["Job listings, posts, external links, and other information shared on WERKS are provided by its users. WERKS does not guarantee the accuracy, authenticity, completeness, legitimacy, or availability of any information published on the platform.", "Users are strongly encouraged to independently verify job opportunities, company profiles, and recruiter identities before applying or engaging in any recruitment process."] },
      { heading: "Limitation of Liability", paragraphs: ["To the extent permitted by applicable law, WERKS is not responsible for any fraud, scams, misinformation, financial losses, misuse of personal information, disputes, or other damages arising from user-generated content, external links, or interactions between users and third parties.", "Any decision or action taken based on information found on WERKS is at the user's own discretion, risk, and responsibility."] },
      { heading: "User Responsibility and Safety", paragraphs: ["By using WERKS, users are expected to act responsibly, exercise caution, and respect other members of the community.", "We strongly encourage all users to:"], bullets: ["Verify the legitimacy of companies, recruiters, and job opportunities.", "Avoid sharing sensitive personal or financial information with unverified parties.", "Be cautious of recruitment processes that require upfront payments.", "Share accurate, relevant, and legitimate information.", "Refrain from posting misleading, fraudulent, harmful, or unlawful content.", "Report suspicious activities or potentially fraudulent job listings."] },
      { heading: "Third-Party Links", paragraphs: ["WERKS may contain links to external websites and third-party services. WERKS does not control and is not responsible for the content, security, privacy practices, or activities of these external platforms.", "Users are encouraged to review the applicable terms and privacy policies before interacting with any third-party service."] },
      { heading: "Content Moderation", paragraphs: ["WERKS uses available reporting and moderation controls to review and remove content where appropriate. Automated checks can miss or misclassify content and do not verify the accuracy, legitimacy, or safety of every post.", "Content moderation does not guarantee that information published on WERKS has been verified or is free from risk."] },
      { heading: "A Shared Responsibility", paragraphs: ["WERKS is built on the spirit of openness, trust, and collaboration. Maintaining a safe and supportive community is a shared responsibility.", "Use WERKS wisely, share responsibly, and always stay cautious when exploring new opportunities."] },
    ],
    signoff: "Stay curious. Stay safe. Don't Stop Designing.",
  },
  "terms-of-service": {
    title: "Terms of Service",
    intro: "",
    introParagraphs: ["Welcome to WERKS!", "WERKS is an independent, community-driven platform for sharing design job opportunities in Indonesia. It is not a recruitment agency, employment agency, or intermediary. These Terms govern your access to and use of WERKS.", "These Terms apply when you access or use WERKS. If you do not agree, please discontinue your use of the platform."],
    sections: [
      { heading: "1. About WERKS", paragraphs: ["WERKS provides a community-driven space for sharing design-related job opportunities.", "WERKS is not a recruitment agency, employment agency, job placement service, or intermediary between employers and job seekers. We do not participate in recruitment decisions or guarantee employment opportunities."] },
      { heading: "2. Eligibility", paragraphs: ["You may use WERKS provided that you are legally permitted to do so under applicable laws and regulations.", "You are responsible for ensuring that your use of the platform complies with these Terms of Service and applicable laws."] },
      { heading: "3. User Accounts", paragraphs: ["When creating an account on WERKS, you agree to:"], bullets: ["Provide accurate and truthful information.", "Maintain the confidentiality of your account credentials.", "Take reasonable steps to prevent unauthorized access to your account.", "Avoid impersonating other individuals or organizations.", "Notify WERKS of any suspected unauthorized access."] },
      { heading: "4. User-Generated Content", paragraphs: ["Users are responsible for the information, job opportunity posts, links, and other content they publish on WERKS.", "By submitting content, you confirm that you have the necessary rights or permission to share it and that it does not violate applicable laws or third-party rights.", "You retain ownership of your original content but grant WERKS a non-exclusive, royalty-free license to display and store that content as necessary to operate the platform.", "WERKS does not endorse or guarantee the accuracy or legitimacy of user-generated content."] },
      { heading: "5. Prohibited Activities", paragraphs: ["Users must not use WERKS to:"], bullets: ["Publish fraudulent, misleading, or deceptive job opportunities.", "Engage in scams, phishing, or identity theft.", "Request fraudulent recruitment fees or unauthorized payments.", "Publish spam, irrelevant advertisements, or malicious links.", "Harass, threaten, discriminate against, or harm other users.", "Distribute unlawful or unauthorized copyrighted content.", "Collect or misuse personal information without authorization.", "Attempt to disrupt, exploit, or compromise the platform."] },
      { heading: "6. Shared Opportunities", paragraphs: ["WERKS provides a space for users to share design job opportunities. WERKS does not collect listings automatically, participate in recruitment decisions, or guarantee the legitimacy, availability, accuracy, or outcome of an opportunity.", "Users should independently verify information before applying, sharing personal information, or entering into any agreement."] },
      { heading: "7. Content Moderation", paragraphs: ["WERKS uses available reporting and moderation controls to review or remove content where appropriate. Automated screening may miss or misclassify content and does not mean that a post has been independently verified."] },
      { heading: "8. External Support Platform", paragraphs: ["The Support Us link directs users to Sociabuzz, an external service. Any contribution, payment details, and information submitted there are handled under that provider's terms and privacy policy. WERKS does not directly process payments through the WERKS platform."] },
      { heading: "9. Intellectual Property", paragraphs: ["The WERKS name, branding, logo, original visual assets, and platform design are protected under applicable intellectual property laws.", "Users may not reproduce, distribute, or commercially exploit these materials without authorization, except as permitted by law.", "Third-party trademarks and user-generated content remain the property of their respective owners."] },
      { heading: "10. Third-Party Services", paragraphs: ["WERKS may contain links to external websites or integrate with third-party services.", "WERKS does not control these external services and is not responsible for their content, availability, security, or privacy practices.", "Users should review the applicable terms and policies of any third-party service they choose to use."] },
      { heading: "11. Platform Availability", paragraphs: ["WERKS is provided on an \"as is\" and \"as available\" basis.", "We do not guarantee uninterrupted access, error-free functionality, or the permanent availability of any feature.", "WERKS may modify, suspend, or discontinue features as necessary to maintain or improve the platform."] },
      { heading: "12. Limitation of Liability", paragraphs: ["To the extent permitted by applicable law, WERKS shall not be liable for losses, damages, fraud, misinformation, disputes, or other consequences arising from user-generated content, third-party services, or interactions between users and external parties.", "Nothing in these terms excludes or limits liability that cannot lawfully be excluded or limited."] },
      { heading: "13. Changes to These Terms", paragraphs: ["WERKS may update these Terms of Service to reflect changes in the platform, its operations, or applicable legal requirements.", "Material changes will be communicated through appropriate channels where required."] },
      { heading: "14. Governing Law", paragraphs: ["These Terms of Service are governed by the applicable laws and regulations of the Republic of Indonesia."] },
      { heading: "15. Contact", paragraphs: ["For questions, concerns, or reports regarding these Terms of Service, please contact us through the official contact channels provided on WERKS."] },
    ],
    signoff: "Share responsibly. Stay safe. Don't Stop Designing.",
  },
  "community-guidelines": {
    title: "Community Guidelines",
    subtitle: "Good opportunities. Good people. Good vibes.",
    intro: "",
    introParagraphs: ["WERKS is an independent space for designers and creative minds to share job opportunities, exchange information, and support one another.", "We're here to build an open, welcoming, and trustworthy design community in Indonesia. To make that happen, we need everyone to play their part."],
    sections: [
      { heading: "01. Keep It Relevant.", paragraphs: ["WERKS is a space dedicated to design and creative career opportunities in Indonesia.", "Share content that brings value to the community, such as:"], bullets: ["Full-time and part-time design opportunities.", "Freelance and contract opportunities.", "Design internships.", "Remote and hybrid design opportunities.", "Relevant hiring information."], },
      { heading: "02. Keep It Real.", paragraphs: ["Share genuine and accurate information.", "Before posting an opportunity, make a reasonable effort to check its source and application details. WERKS does not independently verify every post.", "Do not publish:"], bullets: ["Fake or misleading job opportunities.", "Fraudulent opportunities.", "Suspicious links or phishing attempts.", "False company or contact identities.", "Intentionally misleading information."], },
      { heading: "03. No Gatekeeping.", paragraphs: ["Good opportunities are worth sharing.", "If you know of a design team that's hiring or come across an interesting opportunity, feel free to share it with the community.", "Whenever possible, include the original source and provide credit where it's due.", "Respect intellectual property, confidential information, and third-party publishing restrictions."] },
      { heading: "04. Don't Be a Jerk.", paragraphs: ["Respect everyone, regardless of their background, experience, identity, or skill level.", "Personal attacks, harassment, discrimination, bullying, and hate speech are not acceptable.", "Treat other members with respect."] },
      { heading: "05. No Scams. No Spam. No BS.", paragraphs: ["WERKS is not a place for exploiting other people's career aspirations.", "The following activities are strictly prohibited:"], bullets: ["Recruitment scams.", "Fraudulent or deceptive payment requests.", "Pyramid schemes and misleading business opportunities.", "Repetitive or unsolicited promotional content.", "Impersonation and identity theft.", "Malicious links and harmful content."], },
      { heading: "06. Protect Your Privacy.", paragraphs: ["Think before you share.", "Never publish sensitive personal information, identification documents, passwords, bank account details, or private information belonging to someone else without authorization.", "Verify employers and opportunity sources before sharing your CV, portfolio, or personal information.", "Be especially cautious of processes that require upfront payments."] },
      { heading: "07. Share Responsibly.", paragraphs: ["Every post you publish is your responsibility.", "Make sure your content is accurate, relevant, lawful, and respectful of other people's rights.", "If information becomes outdated, incorrect, or no longer relevant, update or remove your post where possible."] },
      { heading: "08. See Something? Say Something.", paragraphs: ["Help us keep WERKS safe.", "Signed-in users can report a post using its report control. You can also use the Contact page to reach WERKS.", "Reports help identify content for review; submitting a report does not guarantee a particular outcome."] },
      { heading: "09. Play by the Rules.", paragraphs: ["WERKS uses available moderation controls to review and, where appropriate, remove content that violates these guidelines. Automated screening is limited and may miss or misclassify content; a post being visible does not mean it has been verified."] },
      { heading: "10. Keep the Good Vibes Going.", paragraphs: ["WERKS is built for the creative community, and the community is what makes it meaningful.", "Share opportunities. Support fellow designers. Treat one another with respect.", "Together, we can make the Indonesian design community more open, connected, and supportive."] },
    ],
    signoff: "Be kind. Share responsibly. Don't Stop Designing.",
  },
};

function AboutPage() {
  return (
    <article className="info-page policy-page about-policy-page wrap">
      <header className="policy-intro">
        <p className="eyebrow">WERKS · OUR STORY</p>
        <h1>For designers, <span className="accent-dot">by designers.</span></h1>
        <p>WERKS is an independent, community-driven platform for sharing design job opportunities in Indonesia. Built with a passion for design and the creative community, WERKS is here to make sharing opportunities <span className="about-accent">easier, more accessible, and more fun.</span></p>
      </header>

      <div className="policy-sections privacy-accordions about-accordions">
        <details>
          <summary>Good gigs. No gatekeeping.</summary>
          <div className="privacy-detail-body">
            <p>We believe everyone deserves access to opportunities. Whether you&apos;ve stumbled across a job opening, know a team that&apos;s hiring, or are looking for your next creative adventure, WERKS gives you a space to share and discover what&apos;s out there.</p>
            <p>It&apos;s all about keeping <span className="about-accent">opportunities circulating</span> within the design community.</p>
          </div>
        </details>
        <details>
          <summary>Independent by choice.</summary>
          <div className="privacy-detail-body">
            <p>WERKS is built independently, driven by curiosity, passion, and a genuine love for the creative industry. We do things our own way, keeping the experience simple, open, and community-driven.</p>
            <p>No unnecessary complexity. Just good opportunities, good people, and good vibes.</p>
          </div>
        </details>
        <details>
          <summary>Let&apos;s make good things happen.</summary>
          <div className="privacy-detail-body">
            <p>Our mission is to build a more <span className="about-accent">open, connected, and supportive design community</span> in Indonesia. Every opportunity shared could be the beginning of someone&apos;s next creative chapter.</p>
            <p>Whether you&apos;re a designer, part of a team that&apos;s hiring, or simply someone who wants to support the creative community, you&apos;re welcome here.</p>
            <p><span className="about-accent">Keep sharing. Keep exploring. Keep creating.</span></p>
          </div>
        </details>
      </div>

      <footer className="policy-signoff"><strong>Don&apos;t Stop Designing.</strong></footer>
    </article>
  );
}

export default async function InfoPage({ params }: { params: Promise<{ info: string }> }) {
  const { info } = await params;
  if (info === "about") return <AboutPage />;

  const policyPage = policyPages[info];
  if (policyPage) return (
    <article className="info-page policy-page wrap">
      <header className="policy-intro">
        <p className="eyebrow">WERKS · THE DETAILS</p>
        <h1>{policyPage.title}<span className="accent-dot">.</span></h1>
        {policyPage.subtitle && <p className="policy-tagline">{policyPage.subtitle}</p>}
        {policyPage.introParagraphs ? <div className="policy-intro-copy">{policyPage.introParagraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</div> : <p>{policyPage.intro}</p>}
      </header>
      <div className={`policy-sections${info === "privacy" || info === "disclaimer" || info === "terms-of-service" || info === "community-guidelines" ? " privacy-accordions" : ""}`}>
        {policyPage.sections.map((section) => info === "privacy" || info === "disclaimer" || info === "terms-of-service" || info === "community-guidelines" ? <details key={section.heading}>
          <summary>{section.heading}</summary>
          <div className="privacy-detail-body">
            {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            {section.bullets && <ul>{section.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul>}
            {section.groups?.map((group) => <div className="privacy-detail-group" key={group.heading}>
              <p><strong>{group.heading}</strong></p>
              {group.paragraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              {group.bullets && <ul>{group.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul>}
            </div>)}
            {section.closingParagraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            {section.emailLink && <p><a className="privacy-contact-link" href={`mailto:${section.emailLink}`}>{section.emailLink}</a></p>}
            {section.referenceLinks?.map((link) => <p key={link.href}><a className="privacy-contact-link" href={link.href} target="_blank" rel="noreferrer">{link.label}<ArrowUpRight aria-hidden="true" size={14} /></a></p>)}
          </div>
        </details> : <section key={section.heading}>
          <h2>{section.heading}</h2>
          {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          {section.bullets && <ul>{section.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul>}
        </section>)}
      </div>
      {policyPage.signoff && <footer className="policy-signoff"><strong>{policyPage.signoff}</strong></footer>}
    </article>
  );

  const page = content[info];
  if (!page) {
    return <section className="empty-state wrap"><h1>Page not found</h1><Link href="/">Back home</Link></section>;
  }

  return (
    <section className="info-page wrap">
      <p className="eyebrow">WERKS · THE DETAILS</p>
      <h1>{page.title}<span className="accent-dot">.</span></h1>
      <p>{page.body}</p>
      <Link href="/" className="text-link">Back home <ArrowUpRight size={14} aria-hidden="true" /></Link>
    </section>
  );
}
