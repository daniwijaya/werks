import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDatabase } from "@/db/client";
import { accounts, sessions, users } from "@/db/schema";
import { isAuthenticationConfigured, isGoogleProviderConfigured } from "@/lib/auth-configuration";
import { getActiveAccountRestriction, isCommunityAccountDeletionLocked, isCommunityAccountModerationEnabled, isCommunityAccountRestricted } from "@/lib/community-account-access";
import { createPrivacyToken, isSelfServiceDeletionEnabled, PRIVACY_TOKEN_MAX_AGE_SECONDS, verifyPrivacyToken } from "@/lib/privacy-security";
import { inspectRecentGoogleAuthToken } from "@/lib/privacy-reauth";

const providers = isGoogleProviderConfigured
  ? [Google({ clientId: process.env.AUTH_GOOGLE_ID, clientSecret: process.env.AUTH_GOOGLE_SECRET })]
  : [];

const { handlers, auth: nextAuth, signIn, signOut } = NextAuth({
  ...(isAuthenticationConfigured ? {
    adapter: DrizzleAdapter(getDatabase().db, {
      usersTable: users,
      accountsTable: accounts,
      sessionsTable: sessions,
    }),
    session: { strategy: "database", maxAge: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  } : {}),
  providers,
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  callbacks: {
    async signIn({ user }) {
      if (!user.id) return true;
      try {
        if (await isCommunityAccountDeletionLocked(user.id)) return false;
      } catch {
        if (process.env.PRIVACY_DELETION_WORKFLOW_ENABLED === "true") return false;
      }
      if (!isCommunityAccountModerationEnabled()) return true;
      try {
        const restriction = await getActiveAccountRestriction(user.id);
        if (!restriction) return true;
        const params = new URLSearchParams({ type: restriction.restrictionType, reason: restriction.reasonCode });
        if (restriction.expiresAt) params.set("until", restriction.expiresAt.toISOString());
        return `/account-restricted?${params.toString()}`;
      } catch {
        // Fail closed: an unavailable restriction store must never permit sign-in.
        return false;
      }
    },
    session({ session, user }) {
      if (session.user) {
        session.user.id = user.id;
        // Email is stored for account operations but is not sent to browser clients.
        const publicUser = { ...session.user };
        Reflect.deleteProperty(publicUser, "email");
        session.user = publicUser;
      }
      return session;
    },
  },
  events: {
    async signIn({ user, account }) {
      // Auth.js has already validated the Google OIDC ID token signature and
      // standard claims before this event. Only a pending, user-bound intent
      // can turn its fresh auth_time into a deletion proof.
      if (!isSelfServiceDeletionEnabled()) return;
      if (account?.provider !== "google") return;
      if (!user.id || !account.providerAccountId || !account.id_token) return;
      try {
        const cookieStore = await cookies();
        const intentCookie = "werks-privacy-reauth-intent";
        const proofCookie = "werks-privacy-deletion-proof";
        const intent = cookieStore.get(intentCookie)?.value;
        if (!intent || !verifyPrivacyToken(intent, "reauth-intent", user.id)) return;
        const { db } = getDatabase();
        const [linkedAccount] = await db.select({ providerAccountId: accounts.providerAccountId }).from(accounts).where(and(
          eq(accounts.userId, user.id), eq(accounts.provider, "google"), eq(accounts.providerAccountId, account.providerAccountId),
        )).limit(1);
        if (!linkedAccount) return;
        const authTimeCheck = inspectRecentGoogleAuthToken(account.id_token, account.providerAccountId, process.env.AUTH_GOOGLE_ID);
        if (authTimeCheck !== "valid") return;
        cookieStore.set(proofCookie, createPrivacyToken("deletion-proof", user.id), {
          httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
          path: "/api/privacy/account-deletion", maxAge: PRIVACY_TOKEN_MAX_AGE_SECONDS,
        });
        cookieStore.set(intentCookie, "", {
          httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax",
          path: "/", maxAge: 0,
        });
      } catch { /* Fail closed without interrupting ordinary sign-in or logging OAuth data. */ }
    },
  },
});

/** Hide active restricted accounts from all application auth() consumers, including stale sessions. */
export async function auth() {
  const session = await nextAuth();
  const userId = session?.user?.id;
  if (userId) {
    try {
      if (await isCommunityAccountDeletionLocked(userId)) return null;
    } catch {
      if (process.env.PRIVACY_DELETION_WORKFLOW_ENABLED === "true") return null;
    }
  }
  if (!userId || !isCommunityAccountModerationEnabled()) return session;
  try {
    return await isCommunityAccountRestricted(userId) ? null : session;
  } catch {
    return null;
  }
}

export { handlers, signIn, signOut };
