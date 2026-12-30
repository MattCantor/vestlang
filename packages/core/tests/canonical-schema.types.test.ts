// The template zod schema is written by hand, because the OCF types package
// ships declarations only and there is nothing to derive a schema from. This
// pins the hand copy to OCF at typecheck time: what the schema parses to must be
// exactly `OCFVestingTermsV2`. A field added, dropped or retyped on either side
// breaks the build here, optional fields included.

import { describe, expectTypeOf, it } from "vitest";
import type * as z from "zod/mini";
import type { OCFVestingTermsV2 } from "@open-captable/ocf-types";
import { TEMPLATE } from "../src/canonical-schema.js";

type Parsed = z.infer<typeof TEMPLATE>;

describe("TEMPLATE tracks OCFVestingTermsV2", () => {
  it("parses to exactly the OCF template type", () => {
    expectTypeOf<Parsed>().toEqualTypeOf<OCFVestingTermsV2>();
  });
});
