import type { EnvironmentId } from "@thesubject/contracts";
import type { ReactNode } from "react";

export interface SelfHostAuthState {
  readonly isLoaded: boolean;
  readonly isSignedIn: boolean;
  readonly userId: string | null;
  readonly getToken: (options?: unknown) => Promise<string | null>;
}

export interface SelfHostClerkInstance {
  readonly status: string;
  readonly session: {
    readonly getToken: (options?: unknown) => Promise<string | null>;
  } | null;
  readonly openSignIn: (props?: unknown) => void;
  readonly openUserProfile: (props?: unknown) => void;
  readonly signOut: (options?: unknown) => Promise<void>;
}

const DEFAULT_CLERK_INSTANCE: SelfHostClerkInstance = {
  status: "ready",
  session: null,
  openSignIn: () => undefined,
  openUserProfile: () => undefined,
  signOut: async () => undefined,
};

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
export function useClerk(): SelfHostClerkInstance {
  return DEFAULT_CLERK_INSTANCE;
}

// oxlint-disable-next-line thesubject/no-hookless-use-function -- self-host auth stub preserves upstream hook signatures without external auth SDK
export function useClerkLoadFailed(): boolean {
  return false;
}

export function retryClerkLoad(): void {}

export function resolveClerkSignInProps(
  _href: string,
  _isElectron: boolean,
): Record<string, never> {
  return {};
}

// oxlint-disable-next-line thesubject/no-hookless-use-function -- self-host auth stub preserves upstream hook signatures without external auth SDK
export function useT3ConnectAuthPrompt(): { readonly openAuthPrompt: () => void } {
  return { openAuthPrompt: () => undefined };
}

export const T3_CONNECT_ACCOUNT_PAGES = [
  { url: "mobile-clients" },
  { url: "thesubject-connect" },
  { url: "thesubject-chat" },
] as const;

export type T3ConnectAccountPageUrl = (typeof T3_CONNECT_ACCOUNT_PAGES)[number]["url"];

// oxlint-disable-next-line thesubject/no-hookless-use-function -- self-host auth stub preserves upstream hook signatures without external auth SDK
export function useT3ConnectAccountPage(): {
  readonly open: ((page?: T3ConnectAccountPageUrl) => void) | null;
  readonly portals: ReactNode;
} {
  return { open: null, portals: null };
}

export function RemoveT3ConnectEnvironmentDialog(_props: {
  readonly environmentLabel: string | null;
  readonly environmentId: EnvironmentId | null;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): ReactNode {
  return null;
}

export function T3ConnectSidebarSignIn(): ReactNode {
  return null;
}

export function T3ConnectSidebarAvatar(): ReactNode {
  return null;
}
