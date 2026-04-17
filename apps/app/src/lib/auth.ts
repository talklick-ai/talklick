import { createAuthClient } from 'better-auth/react';

/**
 * Browser-side Better Auth client. Talks to the same-origin `/api/auth/*`
 * routes served by the Worker — so cookies and CORS Just Work.
 *
 *   const { data: session } = authClient.useSession();
 *   await authClient.signIn.email({ email, password });
 */
// `any`-typed on purpose: the full inferred type crosses pnpm-internal paths
// and explodes in project-reference declaration emit (TS2742). The runtime
// shape is exercised via component-level usage; this is our seam.
// biome-ignore lint/suspicious/noExplicitAny: see above
export const authClient: any = createAuthClient();

export const { useSession, signIn, signUp, signOut } = authClient;
