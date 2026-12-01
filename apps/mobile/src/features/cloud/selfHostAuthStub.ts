export interface SelfHostAuthState {
  readonly isLoaded: boolean;
  readonly isSignedIn: boolean;
  readonly userId: string | null;
  readonly getToken: (options?: unknown) => Promise<string | null>;
}

export interface SelfHostUser {
  readonly primaryEmailAddress?: { readonly emailAddress: string } | null;
  readonly fullName?: string | null;
}

export interface SelfHostAuthInstance {
  readonly session: {
    readonly getToken: (options?: unknown) => Promise<string | null>;
  } | null;
  readonly addListener: (
    listener: (resources: { readonly user: { readonly id: string } | null }) => void,
  ) => () => void;
}

export function useAuth(_options?: { readonly treatPendingAsSignedOut?: boolean }): SelfHostAuthState {
  return {
    isLoaded: true,
    isSignedIn: false,
    userId: null,
    getToken: async () => null,
  };
}

export function useUser(): { readonly user: SelfHostUser | null; readonly isLoaded: boolean } {
  return {
    user: null,
    isLoaded: true,
  };
}
