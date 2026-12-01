import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Option from "effect/Option";

/**
 * SubjectAccount repository for local password authentication
 *
 * Stores user accounts with scrypt password verifiers in statev2.sqlite.
 * No dependency on Clerk or external auth services.
 */

export const SubjectAccountRecord = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  passwordVerifier: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
});
export type SubjectAccountRecord = typeof SubjectAccountRecord.Type;

export class SubjectAccountRepository extends Context.Service<
  SubjectAccountRepository,
  {
    readonly getByEmail: (
      email: string,
    ) => Effect.Effect<Option.Option<SubjectAccountRecord>, never>;
    readonly create: (input: {
      readonly id: string;
      readonly email: string;
      readonly passwordVerifier: string;
    }) => Effect.Effect<void, never>;
    readonly updatePasswordVerifier: (input: {
      readonly id: string;
      readonly passwordVerifier: string;
    }) => Effect.Effect<boolean, never>;
  }
>()("subject/auth/SubjectAccountRepository") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const getByEmail = (email: string) =>
    sql
      .select<SubjectAccountRecord>(
        `SELECT id, email, passwordVerifier, createdAt FROM subject_accounts WHERE email = ? LIMIT 1`,
        email,
      )
      .pipe(
        Effect.map((rows) => (rows.length > 0 ? Option.some(rows[0]!) : Option.none())),
        Effect.orElseSucceed(() => Option.none()),
      );

  const create = (input: {
    readonly id: string;
    readonly email: string;
    readonly passwordVerifier: string;
  }) =>
    sql
      .run(
        `INSERT INTO subject_accounts (id, email, passwordVerifier, createdAt) VALUES (?, ?, ?, datetime('now'))`,
        input.id,
        input.email,
        input.passwordVerifier,
      )
      .pipe(
        Effect.asVoid,
        Effect.orElseSucceed(() => void 0),
      );

  const updatePasswordVerifier = (input: {
    readonly id: string;
    readonly passwordVerifier: string;
  }) =>
    sql
      .run(
        `UPDATE subject_accounts SET passwordVerifier = ? WHERE id = ?`,
        input.passwordVerifier,
        input.id,
      )
      .pipe(
        Effect.map((result) => result.changes > 0),
        Effect.orElseSucceed(() => false),
      );

  return SubjectAccountRepository.of({
    getByEmail,
    create,
    updatePasswordVerifier,
  });
});

export const layer = Layer.effect(SubjectAccountRepository, make);
