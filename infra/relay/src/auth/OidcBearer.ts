import * as Effect from "effect/Effect";
import * as Jwk from "effect/jose/Jwk";
import * as Jwt from "effect/jose/Jwt";
import * as Schema from "effect/Schema";
import * as Signature from "effect/jose/Signature";
import { HttpClient } from "effect/http";
import * as Clock from "effect/Clock";
import * as JoseError from "effect/jose/JoseError";

export class OidcBearerVerificationFailed extends Schema.TaggedError<OidcBearerVerificationFailed>()(
  "OidcBearerVerificationFailed",
  {
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return "OIDC bearer token verification failed.";
  }
}

const OidcAccessTokenClaims = Schema.Struct({
  sub: Schema.String,
  aud: Schema.Union(Schema.String, Schema.Array(Schema.String)),
  exp: Schema.optional(Schema.Number),
});

type OidcAccessTokenClaims = typeof OidcAccessTokenClaims.Type;

let jwksCache: { readonly keys: ReadonlyArray<Jwk.PublicKey>; readonly fetchedAt: number } | null = null;
const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;

const fetchJwksPublicKeys = Effect.fn("relay.oidcBearer.fetchJwks")<ReadonlyArray<Jwk.PublicKey>, OidcBearerVerificationFailed, HttpClient.HttpClient>(function* (jwksUrl: string) {
  const now = yield* Clock.currentTimeMillis;
  if (jwksCache && now - jwksCache.fetchedAt < JWKS_CACHE_TTL_MS) {
    return jwksCache.keys;
  }

  const http = yield* HttpClient.HttpClient;

  const keys = yield* http.get(jwksUrl).pipe(
    Effect.flatMap((response) =>
      Effect.gen(function* () {
        if (response.status < 200 || response.status >= 300) {
          return yield* Effect.fail(new OidcBearerVerificationFailed({ cause: new Error(`JWKS request failed with status ${response.status}.`) }));
        }
        const body = (yield* response.json) as { keys?: ReadonlyArray<Record<string, unknown>> };
        const imported: Jwk.PublicKey[] = [];
        for (const raw of body.keys ?? []) {
          const parsed = yield* Jwk.importPublic(raw as Jwk.PublicJwk, "RS256").pipe(
            Effect.filterOrFail((key): key is Jwk.PublicKey => key._tag === "PublicKey", () => new OidcBearerVerificationFailed({ cause: new Error("not a public key") })),
          );
          imported.push(parsed);
        }
        if (imported.length === 0) {
          return yield* Effect.fail(new OidcBearerVerificationFailed({ cause: new Error("JWKS document contains no usable public keys.") }));
        }
        return imported;
      }),
    ),
    Effect.mapError((cause) => Schema.is(OidcBearerVerificationFailed)(cause) ? cause : new OidcBearerVerificationFailed({ cause })),
  );

  const fetchedAt = yield* Clock.currentTimeMillis;
  jwksCache = { keys, fetchedAt };
  return keys;
});

export const verifyOidcBearerToken = Effect.fn("relay.oidcBearer.verify")<OidcAccessTokenClaims, OidcBearerVerificationFailed, HttpClient.HttpClient | Signature.Signature>(function* (input: {
  readonly jwksUrl: string;
  readonly token: string;
  readonly issuer: string;
  readonly audience: string;
}) {
  const keys = yield* fetchJwksPublicKeys(input.jwksUrl);
  const lastErrors: unknown[] = [];
  for (const key of keys) {
    const verified = yield* Jwt.verify(OidcAccessTokenClaims, input.token, key, {
      issuer: input.issuer,
      audience: input.audience,
      maxTokenAge: "1 hour",
      clockTolerance: "60 seconds",
    }).pipe(
      Effect.catch((cause) => {
        lastErrors.push(cause);
        return Effect.fail(cause);
      }),
    );
    if (verified) {
      return verified.claims;
    }
  }
  void lastErrors;
  return yield* Effect.fail(new OidcBearerVerificationFailed({ cause: "no_jwks_key_verified" }));
});