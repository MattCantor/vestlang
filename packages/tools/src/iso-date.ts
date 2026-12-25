// The one ISO-date schema the tools validate against. Both the live tool inputs
// and the persisted-artifact schema import it, so a caller-supplied date and a
// stored-artifact date get the identical check — the regex shape plus the
// real-calendar refine from @vestlang/utils. A regex alone would let an impossible
// `2025-02-31` through.

import { z } from "zod";
import { isValidCalendarDate } from "@vestlang/utils";

export const ISO_DATE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Dates must be YYYY-MM-DD")
  .refine(isValidCalendarDate, "must be a real calendar date (YYYY-MM-DD)");
