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

// oxlint-disable-next-line thesubject/no-hookless-use-function -- self-host auth stub preserves upstream hook signatures without external auth SDK
export function useAuth(_options?: {
  readonly treatPendingAsSignedOut?: boolean;
}): SelfHostAuthState {
  return {
    isLoaded: true,
    isSignedIn: false,
    userId: null,
    getToken: async () => null,
  };
}

// oxlint-disable-next-line thesubject/no-hookless-use-function -- self-host auth stub preserves upstream hook signatures without external auth SDK
export function useUser(): { readonly user: SelfHostUser | null; readonly isLoaded: boolean } {
  return {
    user: null,
    isLoaded: true,
  };
}
