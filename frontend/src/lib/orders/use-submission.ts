"use client";

import { useCallback, useReducer, useRef } from "react";

import {
  fieldErrorsFor,
  initialSubmissionState,
  isSubmitting,
  messageForError,
  submissionReducer,
  type SubmissionState,
} from "./submission.ts";

export type SubmissionOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "busy" }
  | {
      ok: false;
      reason: "error";
      error: unknown;
      message: string;
      fieldErrors?: Record<string, string>;
    };

export type SubmissionController = SubmissionState & {
  submitting: boolean;
  run: <T>(action: () => Promise<T>) => Promise<SubmissionOutcome<T>>;
  reset: () => void;
};

/**
 * 一次只允许一个在途请求。ref 同步守卫先于 setState 生效，
 * 因此双击时第二次调用会直接返回 busy，不会发出第二个请求。
 */
export function useSubmission(): SubmissionController {
  const [state, dispatch] = useReducer(submissionReducer, initialSubmissionState);
  const inFlight = useRef(false);

  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<SubmissionOutcome<T>> => {
    if (inFlight.current) return { ok: false, reason: "busy" };
    inFlight.current = true;
    dispatch({ type: "submit" });
    try {
      const value = await action();
      dispatch({ type: "succeed" });
      return { ok: true, value };
    } catch (error) {
      const message = messageForError(error);
      dispatch({ type: "fail", message });
      return {
        ok: false,
        reason: "error",
        error,
        message,
        fieldErrors: fieldErrorsFor(error),
      };
    } finally {
      inFlight.current = false;
    }
  }, []);

  const reset = useCallback(() => {
    if (inFlight.current) return;
    dispatch({ type: "reset" });
  }, []);

  return {
    ...state,
    submitting: isSubmitting(state),
    run,
    reset,
  };
}
