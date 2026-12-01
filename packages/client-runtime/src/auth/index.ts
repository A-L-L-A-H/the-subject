export async function readSessionToken(): Promise<string | null> {
  return null;
}

export async function issueLocalSession(ref: { readonly id: string }): Promise<string> {
  return "subject-session-" + ref.id;
}

export async function verifyLocalSession(token: string): Promise<boolean> {
  return token.startsWith("subject-session-");
}

export async function revokeLocalSession(_token: string): Promise<void> {}
