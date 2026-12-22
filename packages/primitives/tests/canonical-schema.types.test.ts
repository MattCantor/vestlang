// The template zod schema is written by hand, because the OCF types package
// ships declarations only and there is nothing to derive a schema from. This
// pins the hand copy to OCF at typecheck time: every template the schema
// accepts must be a valid `OCFVestingTermsV2`, and every OCF template shape must
// fit what the schema parses to. A field added, dropped or retyped on either
// side breaks the build here.
//
// Assignability both ways rather than exact equality: OCF's optional `comments`
// isn't modelled by the schema, and exact equality would fail on it alone.

import { describe, expectTypeOf, it } from "vitest";
import type * as z from "zod/mini";
import type { OCFVestingTermsV2 } from "@vestlang/types";
import { TEMPLATE } from "../src/canonical-schema.js";

type Parsed = z.infer<typeof TEMPLATE>;

describe("TEMPLATE tracks OCFVestingTermsV2", () => {
  it("everything it parses is an OCF template", () => {
    expectTypeOf<Parsed>().toMatchTypeOf<OCFVestingTermsV2>();
  });

  it("every OCF template shape fits what it parses", () => {
    expectTypeOf<OCFVestingTermsV2>().toMatchTypeOf<Parsed>();
  });
});
