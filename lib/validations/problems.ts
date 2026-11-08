import type { z } from "zod"

/**
 * Cross-field checks shared by a camelCase schema (server actions) and its
 * snake_case v1 wire counterpart: a check returns problems named by camelCase
 * field, and each schema reports them under its own spelling of the field.
 */

/** A cross-field problem, named by the camelCase field it belongs to. */
export interface FieldProblem<F extends string> {
    field: F
    message: string
}

/** Report each problem on `ctx`, naming fields with `toPath` (identity for camelCase schemas). */
export function addProblems<F extends string>(
    ctx: z.RefinementCtx,
    problems: FieldProblem<F>[],
    toPath: (field: F) => string = (field) => field,
): void {
    for (const { field, message } of problems) {
        ctx.addIssue({ code: "custom", message, path: [toPath(field)] })
    }
}
