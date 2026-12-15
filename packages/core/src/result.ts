import { type AaError, aaError } from "#src/errors.ts";

export type Ok<T> = { readonly ok: true; readonly value: T };
export type Err<E> = { readonly ok: false; readonly error: E };
/** Returned across package boundaries instead of throwing (AGENTS.md). */
export type Result<T, E = AaError> = Ok<T> | Err<E>;

type ErrorMapper<E> = (cause: unknown) => E;

const unexpected: ErrorMapper<AaError> = (cause) =>
  aaError("INTERNAL_UNEXPECTED", "Unexpected internal error", cause);

export const ok = <T>(value: T): Ok<T> => ({ ok: true, value });
export const err = <E>(error: E): Err<E> => ({ ok: false, error });

export const isOk = <T, E>(result: Result<T, E>): result is Ok<T> => result.ok;
export const isErr = <T, E>(result: Result<T, E>): result is Err<E> => !result.ok;

export function map<T, U, E>(result: Result<T, E>, f: (value: T) => U): Result<U, E> {
  return result.ok ? ok(f(result.value)) : result;
}

export function mapErr<T, E, F>(result: Result<T, E>, f: (error: E) => F): Result<T, F> {
  return result.ok ? result : err(f(result.error));
}

export function andThen<T, U, E, F = E>(
  result: Result<T, E>,
  f: (value: T) => Result<U, F>,
): Result<U, E | F> {
  return result.ok ? f(result.value) : result;
}

export function unwrapOr<T, E>(result: Result<T, E>, fallback: T): T {
  return result.ok ? result.value : fallback;
}

/** Settles a promise into a Result. Without a mapper, a rejection becomes INTERNAL_UNEXPECTED. */
export function fromPromise<T>(promise: Promise<T>): Promise<Result<T>>;
export function fromPromise<T, E>(
  promise: Promise<T>,
  onError: ErrorMapper<E>,
): Promise<Result<T, E>>;
export function fromPromise<T, E>(
  promise: Promise<T>,
  onError?: ErrorMapper<E>,
): Promise<Result<T, E | AaError>> {
  const toError = onError ?? unexpected;
  return promise.then(ok, (cause: unknown) => err(toError(cause)));
}

/** Wraps a throwing function. Without a mapper, a throw becomes INTERNAL_UNEXPECTED. */
export function fromThrowable<A extends unknown[], T>(
  fn: (...args: A) => T,
): (...args: A) => Result<T>;
export function fromThrowable<A extends unknown[], T, E>(
  fn: (...args: A) => T,
  onError: ErrorMapper<E>,
): (...args: A) => Result<T, E>;
export function fromThrowable<A extends unknown[], T, E>(
  fn: (...args: A) => T,
  onError?: ErrorMapper<E>,
): (...args: A) => Result<T, E | AaError> {
  const toError = onError ?? unexpected;
  return (...args) => {
    try {
      return ok(fn(...args));
    } catch (cause) {
      return err(toError(cause));
    }
  };
}
