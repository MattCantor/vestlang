---
title: Introduction
slug: /
sidebar_position: 0
---

# Vestlang

**Vestlang is a domain-specific language for writing equity vesting schedules — including the contingent parts — and a canonical engine that compiles them into exact, integer-allocated installments.**

Most vesting is easy to write down: *4 years monthly, 1-year cliff.* The hard part is **contingency** — vesting that waits on an IPO, or starts at the *later of* a date and an event — which usually can't be written down at all until the event happens. Vestlang handles both halves:

- **A DSL** for expressing vesting intent, contingency included — combinators like `LATER OF` / `EARLIER OF`, event gates, and conditional starts. (A combinator is an operator over anchors: "the later of 12 months and `EVENT "ipo"`".)
- **A canonical engine** (`@vestlang/core`) for the result. Vestlang first resolves the intent against runtime — the grant date, the share count, which events have fired. The engine then compiles a resolved template, with no combinators left in it, to exact integer shares with no rounding drift.

The engine's template is a proposed **interchange**: a single, exact schedule format that different cap-table tools can produce and consume, deliberately shaped to track Carta's production cap-table schema. The DSL is where the contingency an interchange *can't* hold gets expressed, then resolved down to it.

```vest
VEST OVER 4 years EVERY 1 month CLIFF 1 year
```

Over 4,800 shares: 1,200 vest at the 1-year cliff, then 100/month for 36 months — 37 installments that telescope to exactly 4,800, the rounded shares summing to the grant with no drift.

## Three layers

- **Vestlang** covers everything to do with the DSL: parsing, resolving combinators and events, classifying, linting, and inferring a program from its installments.
- **The compiler** (`@vestlang/core`) takes a template that is already resolved, validates it, and compiles it to installments. It also defines the template and runtime types, and the reserved start date that stands in while a vesting start waits on an event.
- **The math** (`@vestlang/vesting-math`) steps dates, lays a schedule out on its grid (the dates its installments fall on), allocates whole shares, computes in exact fractions, and reads stored decimals. It isn't published on its own: its code is included in the build of each published package that uses it, `@vestlang/core` included. Vestlang also imports it directly.

The compiler and the math together are the engine. The repository README describes [how vestlang's own calculation is checked against the compiler's](https://github.com/MattCantor/vestlang#agreement-between-the-two-calculations).

## Two classifications

Real intent doesn't always fit a clean template, and contingent intent can't always resolve yet. Rather than force-fit or fail, vestlang returns **two verdicts** for every evaluated schedule — because what a record keeper can *store* and what the schedule *resolves to* right now are different questions:

| Verdict | Asks | Reads firings? |
| :--- | :--- | :--- |
| **`storable`** | what can a record keeper hold for this schedule? | never — so the answer is safe to persist |
| **`resolvesTo`** | what does it work out to, given the events we know? | yes — it moves as events arrive |

Each is one of a few `status` values — `template`, `events-only`, `impossible`, plus `unrepresentable` (storable-only) or `unresolved` (resolves-to-only). They can differ for one schedule: a gated start is a storable `template` that may *resolve to* `impossible` after an early firing. An event-anchored cliff `CLIFF EVENT ipo`, by contrast, stores *and* resolves as a `template` — the event hold rides in the cliff's `event_condition` — but stays pending until `ipo` fires, so its dated projection is empty for now.

Alongside the verdicts, a schedule discloses its **absence assumptions** — the events the resolves-to reading is assuming haven't happened yet (and through when) — so a later or backdated firing that would change the answer is never silent. See [Evaluation](./evaluation.md) for the full model.

`events-only` is a verdict about *authored structure*, though — and some events-only programs project a stream that *does* have a single-template form. The default program surfaces re-infer it and, when it reproduces the projection exactly, publish `template` with a `recovered` note: [template recovery](./evaluation.md#template-recovery).

## Background

A vesting model has three parts: a **spec** (the schedule definition), a **compiler** (which combines the spec with a grant's dates and share count), and a **projection** (the resulting stream of dated installments). OCF standardized the projection — a single `{date, amount}` installment — but its earlier templating attempt, a DAG of vesting conditions, saw little adoption. Vestlang explores a different shape: an AST-based spec plus an exact reference compiler, offered as a candidate interchange that cap-table tools could share.

## Explore

- **[Grammar](./dsl_grammar.md)** — the DSL surface: schedules, anchors, combinators, conditions, and `THEN` / `PLUS` composition.
- **[AST](./ast.md)** — what a statement compiles to.
- **[Evaluation](./evaluation.md)** — how intent resolves against runtime, the two classifications, absence assumptions, and the installment model.
- **[Playground](./playground.mdx)** — write a statement and watch it evaluate, live.

## Use it

- **As a library.** `npm install @vestlang/vestlang` for the full toolkit — parse, evaluate, lint, stringify, infer — or `@vestlang/core` for just the canonical engine. The engine ships dual CJS/ESM, so even CommonJS consumers can depend on it.
- **From an LLM agent.** The MCP server exposes the whole pipeline as Model Context Protocol tools and publishes the grammar, spec, and examples as resources — the surface for driving vestlang from an agent.
