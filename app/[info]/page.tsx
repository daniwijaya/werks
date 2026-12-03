import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { getVisibleSupportPolicySections, isSupportUsEnabled } from "@/lib/support-us";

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
    introParagraphs: ["WERKS is an independent community platform for sharing and discovering creative and design job information in Indonesia. This policy explains what information we handle, why we use it, and how to contact us about your privacy.", "WERKS is owned and operated by an individual business operator. Controller: [FULL LEGAL NAME AS REGISTERED IN OSS — OWNER TO CONFIRM]. The owner reports that an individual micro-business NIB was issued under KBLI 2025 code 63900 for a non-commercial web portal and/or digital platform. PSE registration is not complete and TDPSE has not been issued.", "PRE-LAUNCH DRAFT. The operator identity, legal bases, Indonesian-language version, applicable privacy requirements, international processing, and production practices require confirmation before publication. This draft is not a compliance statement."],
    sections: [
      { heading: "1. Information We Collect", paragraphs: ["When you use WERKS, we may handle the information you provide and the information needed to run your account and community activity."], groups: [
        { heading: "Your account", bullets: ["Your name, email address, and profile image supplied through Google Sign-In, plus the Google account identifier used to connect your WERKS account.", "Authentication and session records. WERKS does not ask for your Google password or request Google access beyond sign-in."] },
        { heading: "Your community activity", bullets: ["Posts, categories, links and labels you submit. Drafts may be stored in your browser and may not be available to WERKS for an account export.", "Bookmarks, appreciations, and reports. A report can include its category and any explanation you choose to provide.", "Moderation outcomes, restrictions, appeals, privacy requests, and limited security records needed to handle them."] },
      ] },
      { heading: "2. How We Use Information", paragraphs: ["We use information to provide Google Sign-In and accounts; operate community posts, bookmarks, and appreciations; screen content for safety; review reports and appeals; administer restrictions; answer privacy requests; and protect the service. We do not sell users' personal data and aim to collect only what is needed for these purposes.", "The legal basis for each purpose is still under review. This draft does not assign or confirm a lawful basis."] },
      { heading: "3. Posts, Reports, and Moderation", paragraphs: ["Published posts and the author information displayed with them may be public. Bookmarks and appreciations are account activity. Drafts are private unless published. Do not include sensitive personal information in a post or report.", "Automated screening sends relevant post text and link information to OpenAI's Moderation API. Checks may allow, reject, or leave a post pending and can be wrong; they do not verify employers, vacancies, or destination links. Administrators review submitted reports and may remove content or issue warnings, suspensions, or bans. There is no administrator queue for every post that remains pending an automated check.", "Posts can be reported without signing in; a short-lived cookie helps limit repeat anonymous reports. Reporting does not guarantee removal or an individual response. Appeals are handled manually by email. Moderation decisions can be reviewed by an administrator."] },
      { heading: "4. Service Providers and Voluntary Support", paragraphs: ["WERKS uses Google for sign-in, Vercel for hosting, Neon for its database, and OpenAI for automated post screening. Sociabuzz hosts WERKS's external voluntary-support page. Provider roles, exact production processing locations, retention, and contractual safeguards are still being verified; this draft makes no provider guarantee.", "Support is optional. WERKS access and community participation remain free, and supporters receive no premium features, exclusive access, preferential moderation, or other special treatment. Payments and information submitted on Sociabuzz are handled through that external service under its terms and privacy notice. The compatibility of support with WERKS's registered non-commercial activity and its tax treatment remain unresolved. WERKS does not describe support as charitable or tax-deductible donations."] },
      { heading: "5. Cookies and Sessions", paragraphs: ["Essential cookies support sign-in and core features. Authentication sessions are configured for up to 30 days. A short-lived cookie may help limit repeat anonymous reports. Blocking cookies may affect sign-in or report continuity. No unnecessary tracking is intended; production cookie behavior still requires verification."] },
      { heading: "6. Retention and Deletion", paragraphs: ["Our internal targets are: account information while an account is active or retention remains necessary and lawful; sessions and drafts for 30 days; public post visibility for 30 days; expired posts eligible for deletion after a further 30 days; removed posts eligible for deletion 30 days after removal; saved posts until removed or account closure; report and moderation records for 365 days after case closure; privacy-request and security-incident records for 365 days after completion or closure; and temporary exports and manual encrypted backups for no more than 7 days. These are WERKS targets, not statutory periods.", "Public-post expiry changes visibility; it does not permanently delete the database record. The current generic cleanup only supports expired sessions and certain dependency-free, database-only drafts in development. It does not automatically enforce every target, and production cleanup is not verified. Active investigations, restrictions, appeals, privacy requests, legal holds, and justified legal retention can affect deletion.", "Production backup and recovery have not been verified. A restore can reintroduce information deleted later, so recovered data must be reconciled before use."] },
      { heading: "7. Privacy Requests and Your Rights", paragraphs: ["Email WERKS to request access to or correction, a copy or export, processing restriction, consent withdrawal where consent applies, account deletion, or to raise another privacy concern. You do not need to sign in, even if your account is suspended or banned. We may verify identity and account ownership before disclosing data or acting.", "Requests are handled manually. The request dashboard tracks cases; it does not itself fulfill them. Export and account-deletion tools passed development testing only and are not authorized or verified for production. No self-service deletion is available. We will explain material limits, such as browser-only drafts or information that must be retained lawfully. A request does not automatically delete an account.", "Indonesian law provides rights concerning access, correction, deletion, processing restrictions, consent withdrawal, portability, and certain automated decisions. Some duties have short statutory deadlines; WERKS is completing legal review and operational verification before publication. Requests are assessed under applicable law, including Indonesia's Personal Data Protection Law, Law No. 27 of 2022."], referenceLinks: [{ label: "Official text of Law No. 27 of 2022 (JDIH Kemkomdigi)", href: "https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/undangundang%20nomor%2027%20tahun%202022" }] },
      { heading: "8. International Processing and Security", paragraphs: ["Some providers may process information outside Indonesia. The exact production locations, provider arrangements, and any required transfer safeguards have not been confirmed. This draft does not claim those questions are settled.", "WERKS uses access controls for accounts and administrative functions, but no online service can guarantee security. If a personal-data incident occurs, WERKS will assess the facts and applicable notice requirements."] },
      { heading: "9. External Links, Age, and Contact", paragraphs: ["Posts may link to employers and other websites. Those services have their own practices; check them before sharing a CV or other information. WERKS is intended for people aged 18 and over, but age is not currently verified. This age statement does not resolve child-protection obligations. If you believe a child's information was submitted, contact WERKS for review.", "For questions, complaints, moderation appeals, or privacy requests, contact the individual operator at the address below. The operator's legal name must be confirmed from OSS before publication."], emailLink: "werks.indonesia@gmail.com" },
    ],
    signoff: "Stay creative. Stay safe. Don't Stop Designing.",
  },
  disclaimer: {
    title: "Disclaimer",
    subtitle: "Share openly. Stay informed. Stay safe.",
    intro: "PRE-LAUNCH DRAFT — WERKS is an independent, community-driven platform for sharing creative and design job information in Indonesia. WERKS is not a recruitment agency, employment agency, or intermediary between job seekers and employers. This draft requires Indonesian-language and legal review before publication.",
    sections: [
      { heading: "Information Accuracy", paragraphs: ["Job listings, posts, external links, and other information shared on WERKS are provided by its users. WERKS does not guarantee the accuracy, authenticity, completeness, legitimacy, or availability of any information published on the platform.", "Users are strongly encouraged to independently verify job opportunities, company profiles, and recruiter identities before applying or engaging in any recruitment process."] },
      { heading: "Limitations and User Safety", paragraphs: ["WERKS does not independently verify every vacancy, employer, recruiter, external link, or user claim. Automated screening and reports can miss or misclassify harmful content. Use independent judgment before applying, sharing personal information, or paying anyone.", "Nothing in this draft is intended to exclude a responsibility or user right that cannot lawfully be excluded. Any limitation of liability remains subject to Indonesian legal review."] },
      { heading: "User Responsibility and Safety", paragraphs: ["By using WERKS, users are expected to act responsibly, exercise caution, and respect other members of the community.", "We strongly encourage all users to:"], bullets: ["Verify the legitimacy of companies, recruiters, and job opportunities.", "Avoid sharing sensitive personal or financial information with unverified parties.", "Be cautious of recruitment processes that require upfront payments.", "Share accurate, relevant, and legitimate information.", "Refrain from posting misleading, fraudulent, harmful, or unlawful content.", "Report suspicious activities or potentially fraudulent job listings."] },
      { heading: "Third-Party Links", paragraphs: ["WERKS may contain links to external websites and third-party services. WERKS does not control and is not responsible for the content, security, privacy practices, or activities of these external platforms.", "Users are encouraged to review the applicable terms and privacy policies before interacting with any third-party service."] },
      { heading: "Content Moderation", paragraphs: ["WERKS uses available reporting and moderation controls to review and remove content where appropriate. Automated checks can miss or misclassify content and do not verify the accuracy, legitimacy, or safety of every post.", "Content moderation does not guarantee that information published on WERKS has been verified or is free from risk."] },
      { heading: "Copyright and Contact", paragraphs: ["Share only material you have the right to post. Respect copyright, confidentiality, attribution, and platform terms. Contact WERKS with a clear report if you believe a post infringes your rights; do not include unnecessary personal documents or sensitive information.", "This page is a pre-launch draft. The identity of the individual operator and the applicable legal language require confirmation before publication."] },
    ],
    signoff: "Stay curious. Stay safe. Don't Stop Designing.",
  },
  "terms-of-service": {
    title: "Terms of Service",
    intro: "",
    introParagraphs: ["PRE-LAUNCH DRAFT — These Terms govern access to WERKS, an independent, community-driven platform for sharing creative and design job information in Indonesia. WERKS is not a recruitment agency, employment agency, job-placement service, or intermediary.", "Operator: [FULL LEGAL NAME AS REGISTERED IN OSS — OWNER TO CONFIRM], an individual business operator. The owner reports an issued individual micro-business NIB under KBLI 2025 code 63900 for a non-commercial web portal and/or digital platform. PSE registration is not complete and TDPSE has not been issued.", "This English draft requires qualified legal review and a Bahasa Indonesia version before publication. Do not rely on it as final terms. If you do not agree with the final terms, do not use the service."],
    sections: [
      { heading: "1. About WERKS", paragraphs: ["WERKS is individually operated and provides a free community space to share and discover creative and design job information in Indonesia. The owner reports that its NIB has been issued under the individual micro-business, non-commercial portal activity described above. The operator's legal name is a placeholder pending owner confirmation.", "WERKS does not recruit, place candidates, process job applications, charge for job posts, or guarantee employment or vacancy authenticity. PSE/TDPSE registration is not complete; no registration or legal exemption is claimed."] },
      { heading: "2. Eligibility", paragraphs: ["WERKS is intended for people aged 18 and over. WERKS does not currently verify age, and this age statement does not resolve applicable child-protection requirements. Do not use the service if you are under 18. These terms remain subject to legal review.", "You are responsible for using the platform in accordance with applicable laws and these Terms."] },
      { heading: "3. User Accounts", paragraphs: ["When creating an account on WERKS, you agree to:"], bullets: ["Provide accurate and truthful information.", "Maintain the confidentiality of your account credentials.", "Take reasonable steps to prevent unauthorized access to your account.", "Avoid impersonating other individuals or organizations.", "Notify WERKS of any suspected unauthorized access."] },
      { heading: "4. User-Generated Content", paragraphs: ["You are responsible for the accuracy and rights associated with the posts, links, and other material you submit. Share only content you have permission to use and respect copyright, confidentiality, attribution, and third-party terms.", "You retain your rights in original content. By posting, you allow WERKS to host, display, and process it only as reasonably necessary to operate, moderate, and protect the community, subject to applicable law. The precise license wording is pending legal review.", "WERKS does not endorse or guarantee user posts. Remove or update information that you know is inaccurate or outdated where the service allows."] },
      { heading: "5. Prohibited Activities", paragraphs: ["Users must not use WERKS to:"], bullets: ["Publish fraudulent, misleading, or deceptive job opportunities.", "Engage in scams, phishing, or identity theft.", "Request fraudulent recruitment fees or unauthorized payments.", "Publish spam, irrelevant advertisements, or malicious links.", "Harass, threaten, discriminate against, or harm other users.", "Distribute unlawful or unauthorized copyrighted content.", "Collect or misuse personal information without authorization.", "Attempt to disrupt, exploit, or compromise the platform."] },
      { heading: "6. Shared Opportunities", paragraphs: ["WERKS provides a space for users to share design job opportunities. WERKS does not collect listings automatically, participate in recruitment decisions, or guarantee the legitimacy, availability, accuracy, or outcome of an opportunity.", "Users should independently verify information before applying, sharing personal information, or entering into any agreement."] },
      { heading: "7. Content Moderation and Appeals", paragraphs: ["Automated screening checks some post text and link information but may miss or misclassify content and does not verify employers, vacancies, or links. There is an administrator queue for user reports, but not for every post pending an automated check. A provider failure may leave a post pending. Reports do not guarantee removal or a response.", "WERKS may remove content and issue warnings, temporary suspensions, or bans where appropriate. Appeals are submitted by email and handled manually. These controls are operated by an individual and do not provide continuous monitoring or a response-time guarantee."] },
      { heading: "8. Voluntary External Support", paragraphs: ["The Support Us link directs users to Sociabuzz, an external service. Support is entirely optional; access and participation remain free. Supporters receive no premium features, exclusive access, preferential moderation, or other special treatment. Any payment and information submitted on Sociabuzz are handled through that service under its terms and privacy notice.", "WERKS describes this as voluntary support, not as charitable or tax-deductible donations. Compatibility with the registered non-commercial activity and applicable tax treatment remain unresolved; this draft does not authorize public-launch contributions."] },
      { heading: "9. Intellectual Property", paragraphs: ["The WERKS name, branding, logo, original visual assets, and platform design are protected under applicable intellectual property laws.", "Users may not reproduce, distribute, or commercially exploit these materials without authorization, except as permitted by law.", "Third-party trademarks and user-generated content remain the property of their respective owners."] },
      { heading: "10. Third-Party Services", paragraphs: ["WERKS may contain links to external websites or integrate with third-party services.", "WERKS does not control these external services and is not responsible for their content, availability, security, or privacy practices.", "Users should review the applicable terms and policies of any third-party service they choose to use."] },
      { heading: "11. Platform Availability", paragraphs: ["WERKS is provided on an \"as is\" and \"as available\" basis.", "We do not guarantee uninterrupted access, error-free functionality, or the permanent availability of any feature.", "WERKS may modify, suspend, or discontinue features as necessary to maintain or improve the platform."] },
      { heading: "12. Limitation of Liability", paragraphs: ["To the extent permitted by applicable law, WERKS shall not be liable for losses, damages, fraud, misinformation, disputes, or other consequences arising from user-generated content, third-party services, or interactions between users and external parties.", "Nothing in these terms excludes or limits liability that cannot lawfully be excluded or limited."] },
      { heading: "13. Changes to These Terms", paragraphs: ["WERKS may update these Terms of Service to reflect changes in the platform, its operations, or applicable legal requirements.", "Material changes will be communicated through appropriate channels where required."] },
      { heading: "14. Governing Law", paragraphs: ["These Terms of Service are governed by the applicable laws and regulations of the Republic of Indonesia."] },
      { heading: "15. Contact and Draft Status", paragraphs: ["For questions, concerns, reports, privacy requests, or appeals, contact the individual operator at werks.indonesia@gmail.com. Operator legal name: [FULL LEGAL NAME AS REGISTERED IN OSS — OWNER TO CONFIRM]. Do not send passwords, sign-in codes, recovery codes, or identity documents by email.", "These Terms are an English pre-launch draft. A reviewed Bahasa Indonesia version and qualified confirmation of the applicable agreement-language requirements are required before publication. No statement here claims PSE registration or legal compliance."] },
    ],
    signoff: "Share responsibly. Stay safe. Don't Stop Designing.",
  },
  "community-guidelines": {
    title: "Community Guidelines",
    subtitle: "Good opportunities. Good people. Good vibes.",
    intro: "",
    introParagraphs: ["WERKS is an independent community for sharing creative and design job information in Indonesia. These guidelines explain how members can help keep opportunity-sharing useful and respectful.", "WERKS is intended for people aged 18 and over, but does not currently verify age. This page is a pre-launch draft pending legal review and a Bahasa Indonesia version. An 18+ statement alone does not settle child-protection requirements."],
    sections: [
      { heading: "01. Keep It Relevant.", paragraphs: ["WERKS is a space dedicated to design and creative career opportunities in Indonesia.", "Share content that brings value to the community, such as:"], bullets: ["Full-time and part-time design opportunities.", "Freelance and contract opportunities.", "Design internships.", "Remote and hybrid design opportunities.", "Relevant hiring information."], },
      { heading: "02. Keep It Real.", paragraphs: ["Share genuine and accurate information.", "Before posting an opportunity, make a reasonable effort to check its source and application details. WERKS does not independently verify every post.", "Do not publish:"], bullets: ["Fake or misleading job opportunities.", "Fraudulent opportunities.", "Suspicious links or phishing attempts.", "False company or contact identities.", "Intentionally misleading information."], },
      { heading: "03. No Gatekeeping.", paragraphs: ["Good opportunities are worth sharing.", "If you know of a design team that's hiring or come across an interesting opportunity, feel free to share it with the community.", "Whenever possible, include the original source and provide credit where it's due.", "Respect intellectual property, confidential information, and third-party publishing restrictions."] },
      { heading: "04. Don't Be a Jerk.", paragraphs: ["Respect everyone, regardless of their background, experience, identity, or skill level.", "Personal attacks, harassment, discrimination, bullying, and hate speech are not acceptable.", "Treat other members with respect."] },
      { heading: "05. No Scams. No Spam. No BS.", paragraphs: ["WERKS is not a place for exploiting other people's career aspirations.", "The following activities are strictly prohibited:"], bullets: ["Recruitment scams.", "Fraudulent or deceptive payment requests.", "Pyramid schemes and misleading business opportunities.", "Repetitive or unsolicited promotional content.", "Impersonation and identity theft.", "Malicious links and harmful content."], },
      { heading: "06. Protect Your Privacy.", paragraphs: ["Think before you share.", "Never publish sensitive personal information, identification documents, passwords, bank account details, or private information belonging to someone else without authorization.", "Verify employers and opportunity sources before sharing your CV, portfolio, or personal information.", "Be especially cautious of processes that require upfront payments."] },
      { heading: "07. Share Responsibly.", paragraphs: ["Every post you publish is your responsibility.", "Make sure your content is accurate, relevant, lawful, and respectful of other people's rights.", "If information becomes outdated, incorrect, or no longer relevant, update or remove your post where possible."] },
      { heading: "08. See Something? Say Something.", paragraphs: ["Use the report control or contact WERKS at werks.indonesia@gmail.com. You do not need to sign in to contact us, and reports may be submitted anonymously where the report control permits.", "Reports help the operator identify content for review; they do not guarantee removal, a particular outcome, or a personal response. Do not include passwords, sign-in codes, or unnecessary personal information in a report."] },
      { heading: "09. Moderation Has Limits.", paragraphs: ["Automated screening may miss or misclassify content and does not verify the employer, vacancy, or safety of an external link. A visible post has not necessarily been independently verified. An administrator reviews submitted reports, but there is no administrator queue for every post pending automated checks; provider failures may leave a post pending.", "The operator may remove posts and issue warnings, suspensions, or bans where appropriate. Appeals are reviewed manually by email. Reporting and moderation do not provide continuous monitoring or guaranteed response times."] },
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
        <p>WERKS is an independent, community-driven platform for sharing creative and design job information in Indonesia. Built with a passion for design and the creative community, WERKS is here to make sharing opportunities <span className="about-accent">easier, more accessible, and more fun.</span></p>
        <p>WERKS is owned and operated by an individual business operator. The owner reports an issued individual micro-business NIB under KBLI 2025 code 63900 for a non-commercial web portal and/or digital platform. Operator name: [FULL LEGAL NAME AS REGISTERED IN OSS — OWNER TO CONFIRM]. PSE registration is not complete and TDPSE has not been issued. This information remains a pre-launch draft pending legal review and an Indonesian-language version.</p>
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
            <p>Whether you&apos;re a designer, part of a team that&apos;s hiring, or simply someone who cares about the creative community, you&apos;re welcome here.</p>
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
  const supportUsEnabled = isSupportUsEnabled();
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
        {getVisibleSupportPolicySections(info, policyPage.sections, supportUsEnabled).map((section) => info === "privacy" || info === "disclaimer" || info === "terms-of-service" || info === "community-guidelines" ? <details key={section.heading}>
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
