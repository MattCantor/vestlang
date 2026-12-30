// The zod schema for a persisted artifact — the rehydrate tool's input. It
// validates untrusted wire input (a stored artifact can be hand-edited in external
// storage) into a canonical `PersistedArtifact`, which the pipeline's orchestration
// then consumes. The shapes mirror the stored runtime (`StoredTerms` in
// `@vestlang/types`) and the evaluator's sidecar family. Only the schema lives here; the persist /
// rehydrate orchestration is in `@vestlang/pipeline`.
//
// The template is the exception: `@vestlang/core` judges it, so the tool accepts
// exactly the templates the compiler does. What clients are shown for that field
// is a separate, hand-written description (./template-description.ts).

import { z } from "zod";
import {
  VESTLANG_SIDECAR_NAMESPACE,
  type PersistedArtifact,
} from "@vestlang/evaluator";
import {
  validateVestingScheduleTemplate,
  type RuntimeBase,
} from "@vestlang/core";
import type { OCFVestingTermsV2 } from "@vestlang/types";
import { ISO_DATE } from "./iso-date.js";
import { VESTING_DAY_OF_MONTH } from "./schemas.js";
import { TEMPLATE_DESCRIPTION } from "./template-description.js";

/* ------------------------
 * Zod schemas for the artifact (the rehydrate tool's input)
 * ------------------------ */

// Core reports where an error is as a string, `statements[0].schedule.period`; zod
// wants the segments, with array positions as numbers. The template itself is "".
// Core doesn't escape key names, so an unknown key containing a dot or a bracket
// comes out split.
const toIssuePath = (path: string): (string | number)[] =>
  [...path.matchAll(/\[(\d+)\]|[^.[]+/g)].map(([name, index]) =>
    index === undefined ? name : Number(index),
  );

// The cast is safe because anything that gets through has passed core's check.
// `.meta` comes last: zod attaches metadata to one schema instance, and adding a
// check afterwards would make a new one without it.
const TEMPLATE_FIELD = z
  .unknown()
  .superRefine((template, ctx) => {
    const { errors } = validateVestingScheduleTemplate(
      template as OCFVestingTermsV2,
    );
    for (const { path, message } of errors) {
      ctx.addIssue({ code: "custom", message, path: toIssuePath(path) });
    }
  })
  .meta(TEMPLATE_DESCRIPTION) as z.ZodType<OCFVestingTermsV2>;

// The stored runtime is `StoredTerms` — firing-free by construction (eventFirings
// is unrepresentable on the type). The schema mirrors that: there is no
// `eventFirings` key, and the strict object rejects one if a hand-edited artifact
// tries to smuggle a baked firing in. Firing-invariance is enforced here on untrusted
// wire input, not just at the type level. Witnesses are re-derived from the world
// on every reload (see rehydrate).
//
// `satisfies Record<keyof RuntimeBase, z.ZodTypeAny>` ties this validator to the
// canonical field set: a field added to `RuntimeBase` (the source of truth for
// these names) forces a matching validator here, or typecheck fails. So a new
// runtime field can't be silently rejected on the wire — it's the same
// derive-from-the-canonical-set discipline the day-of-month enum follows.
const RUNTIME = z.strictObject({
  startDate: ISO_DATE.optional(),
  grantDate: ISO_DATE.optional(),
  vestingDayOfMonth: VESTING_DAY_OF_MONTH.optional(),
} satisfies Record<keyof RuntimeBase, z.ZodTypeAny>);

const SOURCE_MAP_ENTRY = z.strictObject({
  definition: z.string(),
});

// The sidecar is the namespaced bag whose `vestlang` key holds the source map.
const SIDECAR = z.strictObject({
  [VESTLANG_SIDECAR_NAMESPACE]: z.record(z.string(), SOURCE_MAP_ENTRY),
});

// `satisfies z.ZodType<PersistedArtifact>` pins the schema to the canonical type:
// drift between this wire schema and `@vestlang/evaluator`'s `PersistedArtifact`
// fails typecheck rather than slipping through silently. That covers the runtime
// and the sidecar; the template's type is asserted on its field above.
export const PERSISTED_ARTIFACT = z
  .strictObject({
    template: TEMPLATE_FIELD,
    runtime: RUNTIME,
    sidecar: SIDECAR.optional(),
  })
  .describe(
    "A PersistedArtifact: the canonical template + runtime, plus the optional out-of-band sidecar (the source map of synthetic-event definitions). Typically the output of vestlang_persist.",
  ) satisfies z.ZodType<PersistedArtifact>;
