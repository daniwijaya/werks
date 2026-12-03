import type { Metadata } from "next";
import "./globals.css";
import { Header, Footer, BottomNavigation } from "@/components/site-shell";
import { AuthSessionProvider } from "@/components/auth-session-provider";
import { isAuthenticationConfigured } from "@/lib/auth-configuration";
import { CommunityAccountWarning } from "@/components/community-account-warning";
import { isSupportUsEnabled } from "@/lib/support-us";
export const metadata: Metadata = {
  metadataBase: new URL("https://werks.id"),
  title: "WERKS — For Designers, by Designers.",
  description: "An independent platform for sharing design job opportunities in Indonesia.",
  openGraph: {
    title: "WERKS — For Designers, by Designers.",
    description: "An independent platform for sharing design job opportunities in Indonesia.",
    siteName: "WERKS",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "WERKS — For Designers, by Designers.",
    description: "An independent platform for sharing design job opportunities in Indonesia.",
  },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body><AuthSessionProvider><Header authEnabled={isAuthenticationConfigured} supportUsEnabled={isSupportUsEnabled()}/><CommunityAccountWarning/><main>{children}</main><Footer/><BottomNavigation/></AuthSessionProvider></body></html>; }
