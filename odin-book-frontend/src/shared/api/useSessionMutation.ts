import { useMutation, type DefaultError, type UseMutationOptions, type UseMutationResult } from "@tanstack/react-query";
import { currentSessionEpoch } from "./session";

/** What `onMutate` returns under the hood: the caller's result plus the session it ran in. */
export interface SessionScoped<TOnMutateResult> {
  epoch: number;
  result: TOnMutateResult;
}

/**
 * `useMutation` bound to the session that started it (review R2-02).
 *
 * `onSuccess`, `onError` and `onSettled` are skipped when the signed-in session changed while the
 * request was in flight (logout, login as someone else): their cache writes — optimistic rollbacks,
 * server results, list inserts — would otherwise land in the next user's cache. `onMutate` runs as
 * usual and receives the same arguments; callbacks receive the caller's own `onMutate` result.
 * Use it instead of `useMutation` for every mutation that touches the query cache.
 */
export function useSessionMutation<
  TData = unknown,
  TError = DefaultError,
  TVariables = void,
  TOnMutateResult = unknown,
>(
  options: UseMutationOptions<TData, TError, TVariables, TOnMutateResult>,
): UseMutationResult<TData, TError, TVariables, SessionScoped<TOnMutateResult>> {
  const { onMutate, onSuccess, onError, onSettled, ...rest } = options;
  const isCurrent = (scoped: SessionScoped<TOnMutateResult> | undefined) =>
    scoped === undefined || scoped.epoch === currentSessionEpoch();

  return useMutation<TData, TError, TVariables, SessionScoped<TOnMutateResult>>({
    ...rest,
    onMutate: async (variables, context) => {
      const epoch = currentSessionEpoch();
      const result = (onMutate ? await onMutate(variables, context) : undefined) as TOnMutateResult;
      return { epoch, result };
    },
    onSuccess: (data, variables, scoped, context) =>
      isCurrent(scoped) ? onSuccess?.(data, variables, scoped.result, context) : undefined,
    onError: (error, variables, scoped, context) =>
      isCurrent(scoped) ? onError?.(error, variables, scoped?.result, context) : undefined,
    onSettled: (data, error, variables, scoped, context) =>
      isCurrent(scoped) ? onSettled?.(data, error, variables, scoped?.result, context) : undefined,
  });
}
