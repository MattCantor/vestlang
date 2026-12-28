// Upper bound on the entries in a single evaluation's events map. Events are
// keyed by name, and a real grant references a handful to a few dozen; 1000 is
// generous headroom while keeping the record a trivial memory bound. The
// evaluator's context guard and the MCP boundary schema both enforce it, so an
// oversized client-supplied map is refused before it's walked.
export const MAX_EVENTS = 1000;

/** The over-cap message the evaluator's context guard throws for an oversized
 *  events map; reports the actual entry count and the limit. */
export const eventsCapMessage = (count: number): string =>
  `events has ${count} entries, exceeds the limit of ${MAX_EVENTS}`;
