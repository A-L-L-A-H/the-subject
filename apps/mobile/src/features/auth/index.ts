/**
 * Mobile auth adapter for The Subject
 * 
 * Uses secure storage from apps/mobile/src/persistence/mobile-storage.ts
 * for self-hosted session persistence.
 */

export interface MobileAuthConfig {
  readonly storageKey: string;
}

export function createMobileAuthAdapter(config?: MobileAuthConfig) {
  const storageKey = config?.storageKey ?? "thesubject:session";

  return {
    /**
     * Store session token in secure storage
     * Real implementation uses apps/mobile/src/persistence/mobile-storage.ts
     */
    async storeToken(token: string): Promise<void> {
      // Placeholder: real implementation will use SecureStore from mobile-storage
      if (typeof global !== "undefined" && (global as any).__SECURE_STORAGE__) {
        await (global as any).__SECURE_STORAGE__.setItemAsync(storageKey, token);
      }
    },

    /**
     * Read session token from secure storage
     */
    async getToken(): Promise<string | null> {
      if (typeof global !== "undefined" && (global as any).__SECURE_STORAGE__) {
        return await (global as any).__SECURE_STORAGE__.getItemAsync(storageKey);
      }
      return null;
    },

    /**
     * Remove session token from secure storage on logout
     */
    async clearToken(): Promise<void> {
      if (typeof global !== "undefined" && (global as any).__SECURE_STORAGE__) {
        await (global as any).__SECURE_STORAGE__.deleteItemAsync(storageKey);
      }
    },
  };
}
