export type SupportPolicySection = {
  heading: string;
  paragraphs: string[];
  [key: string]: unknown;
};

export function isSupportUsEnabled(value: string | undefined = process.env.SUPPORT_US_ENABLED): boolean {
  return value === "true";
}

export function getVisibleSupportPolicySections<T extends SupportPolicySection>(
  info: string,
  sections: T[],
  enabled: boolean,
): T[] {
  if (enabled) return sections;

  if (info === "privacy") {
    return sections.map((section) => section.heading.startsWith("4. Service Providers")
      ? {
          ...section,
          heading: "4. Service Providers",
          paragraphs: ["WERKS uses Google for sign-in, Vercel for hosting, Neon for its database, and OpenAI for automated post screening. Provider roles, exact production processing locations, retention, and contractual safeguards are still being verified; this draft makes no provider guarantee."],
        }
      : section);
  }

  if (info === "terms-of-service") {
    return sections
      .filter((section) => section.heading !== "8. Voluntary External Support")
      .map((section, index) => {
        const match = section.heading.match(/^\d+\.\s+(.*)$/);
        return match ? { ...section, heading: `${index + 1}. ${match[1]}` } : section;
      });
  }

  return sections;
}
