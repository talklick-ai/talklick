import { createAuthClient } from 'better-auth/react';

/**
 * Browser-side Better Auth client. Talks to the same-origin `/api/auth/*`
 * routes served by the Worker — so cookies and CORS Just Work.
 *
 *   const { data: session } = authClient.useSession();
 *   await authClient.signIn.email({ email, password });
 */
export const authClient = createAuthClient();

export const { useSession, signIn, signUp, signOut } = authClient;
