import type { AuthConfig } from 'convex/server';

// Clerk's dashboard Convex integration adds aud: "convex" to session tokens.
// This file must be deployed before authenticated Convex requests can succeed.
const issuer = process.env.CLERK_FRONTEND_API_URL;
if (!issuer) throw new Error('Set CLERK_FRONTEND_API_URL on the ZONO Convex development deployment.');

export default {
  providers: [{ domain: issuer, applicationID: 'convex' }],
} satisfies AuthConfig;
