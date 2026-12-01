export interface AuthTokenResult {
  readonly token: string;
  readonly expiresAt?: number;
}

export interface SubjectAccountRef {
  readonly id: string;
  readonly email?: string;
}

export interface RemoteConnectionConfig {
  readonly endpointUrl: string;
  readonly token: string;
}
