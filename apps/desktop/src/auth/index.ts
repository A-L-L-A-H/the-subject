/**
 * Desktop auth adapter for The Subject
 * 
 * Stores session tokens in OS keychain via existing DesktopLocalEnvironmentAuth.
 * Self-owned local auth without external auth SDKs.
 */

export interface DesktopAuthConfig {
  readonly serviceAccount: string;
}

export function createDesktopAuthAdapter(config?: DesktopAuthConfig) {
  const account = config?.serviceAccount ?? "thesubject.session";

  return {
    /**
     * Store session token in OS keychain
     * Uses existing DesktopLocalEnvironmentAuth mechanism
     */
    async storeToken(token: string): Promise<void> {
      // Real implementation will use Electron's safeStorage or keytar
      // For now, placeholder that shows the interface
      if (typeof window !== "undefined" && (window as any).electron) {
        await (window as any).electron.keychain.setPassword(account, token);
      }
    },

    /**
     * Read session token from OS keychain
     */
    async getToken(): Promise<string | null> {
      if (typeof window !== "undefined" && (window as any).electron) {
        return await (window as any).electron.keychain.getPassword(account);
      }
      return null;
    },

    /**
     * Remove session token from keychain on logout
     */
    async clearToken(): Promise<void> {
      if (typeof window !== "undefined" && (window as any).electron) {
        await (window as any).electron.keychain.deletePassword(account);
      }
    },
  };
}
