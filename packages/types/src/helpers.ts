export type TwoOrMore<T> = [T, T, ...T[]];

// Which way a resolved "pick one of these" choice went. This is a property of a
// computed result — "the EARLIER OF the two dates won" — not the structural kind
// of a syntax-tree node. Node kinds are tagged separately (see enums.ts), and
// the two must not be conflated: this value flows into evaluator output and
// blocker messages, where the words EARLIER/LATER carry meaning to the reader.
export type SelectorTag = "EARLIER_OF" | "LATER_OF";

// A "pick one of these" node: a list of two-or-more candidates of the same kind.
// The tag is left free so each place that uses a selector can stamp its own,
// distinct node kind — a schedule-level selector and a node-level one share this
// shape but must be told apart by their `type`.
export interface Selector<T, K extends string = string> {
  type: K;
  items: TwoOrMore<T>;
}

// OCF's date and decimal scalars, used as-is. Both are plain `string` aliases
// with no brand, so they document intent in signatures but are validated only at
// the read/write boundaries (`isValidCalendarDate`, `isNumeric` /
// `validateNumeric` in @vestlang/utils, and the engine's own checks in
// @vestlang/vesting-math).
//
// `OCFNumeric` is how the interchange stores a vesting percentage: a fixed-point
// decimal with up to ten places (OCF's `Numeric`, not Carta's `{ value }`). A
// repeating share like a 1/3 cliff can't be written exactly, so it's stored at
// the nearest ten-place grid point at or above its true value, the direction
// that survives the share math's rounding down.
export type { OCFDate, OCFNumeric } from "@open-captable/ocf-types";

// The OCF `Numeric` grammar as a value. OCF ships only types, so the pattern its
// schema declares is restated here, for the parse/render helpers and precision
// analyzer in @vestlang/utils and the tools' description of a stored template. The
// engine states the same pattern for itself in @vestlang/vesting-math, and a test in
// the evaluator holds the two equal. A string so a JSON schema's `pattern` and a
// fresh `RegExp` can both consume it.
export const NUMERIC_PATTERN_SOURCE = "^[+-]?[0-9]+(\\.[0-9]{1,10})?$";

// The same grammar as a ready-to-use RegExp.
export const NUMERIC_PATTERN: RegExp = new RegExp(NUMERIC_PATTERN_SOURCE);
