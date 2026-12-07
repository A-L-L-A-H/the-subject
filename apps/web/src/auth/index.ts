/**
 * Web auth adapter for The Subject
 *
 * Uses thesubject_session cookie with HMAC tokens from server SessionStore.
 * No dependency on Clerk or The Subject Connect.
 */

export interface WebAuthConfig {
  readonly apiBaseUrl: string;
}

export function createWebAuthAdapter(config?: WebAuthConfig) {
  const baseUrl = config?.apiBaseUrl ?? "/api";

  return {
    /**
     * Authenticate with email/password
     * Server will create HMAC session token and set thesubject_session cookie
     */
    async login(email: string, password: string): Promise<{ success: boolean; error?: string }> {
      try {
        const response = await fetch(`${baseUrl}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
          credentials: "include", // Send and receive cookies
        });

        if (response.ok) {
          return { success: true };
        }

        const error = await response.text();
        return { success: false, error };
      } catch (err) {
        return { success: false, error: String(err) };
      }
    },

    /**
     * Read session token from thesubject_session cookie
     * Cookie is HttpOnly, so this returns whether user is authenticated
     */
    async getSession(): Promise<{ authenticated: boolean }> {
      try {
        const response = await fetch(`${baseUrl}/auth/session`, {
          credentials: "include",
        });
        return { authenticated: response.ok };
      } catch {
        return { authenticated: false };
      }
    },

    /**
     * Logout by revoking session on server
     */
    async logout(): Promise<void> {
      try {
        await fetch(`${baseUrl}/auth/logout`, {
          method: "POST",
          credentials: "include",
        });
      } catch {
        // Ignore logout errors
      }
    },
  };
}
