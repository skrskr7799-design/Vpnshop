import type { ExecutionState } from "./actions/core";

/** Explicit caller-owned, non-secret, scalar draft fields only.
 * Never collect credentials, raw FormData, or persist snapshots here. */
export type FormDraft = Readonly<Record<string, string | number | boolean | null>>;
export function formDraftChanged(baseline: FormDraft, draft: FormDraft): boolean {
  const keys = Object.keys(baseline);
  return keys.length !== Object.keys(draft).length ||
    keys.some(key => !Object.hasOwn(draft, key) || !Object.is(baseline[key], draft[key]));
}

/** Presentation projection, not another command state machine.
 * The current draft and evidence about an earlier command are independent.
 * A receipt never implicitly saves a changed draft. */
export function formLifecycle({ dirty, reviewing = false, unavailable = false, execution }: {
  dirty: boolean; reviewing?: boolean; unavailable?: boolean; execution: ExecutionState;
}) {
  const phase = execution.phase === "ready"
    ? unavailable ? "unavailable" : reviewing ? "reviewing" : dirty ? "dirty" : "pristine"
    : execution.phase === "working" ? "pending" : execution.phase;
  return {
    "data-form-phase": phase,
    "data-form-dirty": dirty,
    "data-form-unavailable": unavailable || undefined,
    "data-form-refresh": execution.refresh,
  } as const;
}

/** A draft keeps the revision it was explicitly opened/reloaded against.
 * A newer observed revision is not permission to publish old draft values. */
export function draftRevisionConflict(baselineRevision: string, observedRevision: string): boolean {
  return !baselineRevision || !observedRevision || baselineRevision !== observedRevision;
}

/** Router-independent decision; hash-only navigation (including skip links)
 * preserves the editor, while path/search changes may remove it. Auth exit
 * must never be held hostage by a draft. */
export function draftNavigationRequiresConfirmation(dirty: boolean,
  current: { pathname: string; search: string }, next: { pathname: string; search: string }): boolean {
  return dirty && !/^\/(?:login|invitation)\/?$/i.test(next.pathname) &&
    (current.pathname !== next.pathname || current.search !== next.search);
}
