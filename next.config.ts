import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  // Auth.js OAuth callback URLs contain short-lived authorization codes.
  // Do not print this request path in Next.js development request logs.
  logging: {
    incomingRequests: {
      ignore: [/\/api\/auth\/callback\/google(?:\?|$)/],
    },
  },
};
export default nextConfig;
