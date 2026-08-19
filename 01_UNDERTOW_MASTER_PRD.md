# 01 · Undertow — Master PRD

Hack Hydra 2026 · Track 02A · Solo · Ship Aug 20, 11:59 PM PT

---

## The one sentence

Everyone computes supply-chain blast radius *before* the fix; Undertow verifies the fix actually worked — and catches the exposure that survives `npm uninstall`.

## Problem

When an npm/PyPI package is compromised, defenders compute blast radius, remediate (bump lockfile, reinstall, CI green), and declare themselves clean. But the TanStack worm (May 2026) persisted in `.claude/` and `.vscode/` and **survived `npm uninstall`**. So "clean" can be false and the malware stays reachable. The upstream question — what's my blast radius — is crowded (every 2A tool answers it). The downstream question — *did my remediation actually close the exposure* — is unanswered by anyone.

## User & stakes

The incident responder on the hook at 09:00 who must certify "we're clean" to leadership by end of day and currently answers with a guess. If the guess is wrong, a "remediated" service is still compromised in production and nobody knows. Undertow turns the guess into a checkable graph query.

## What it is

A graph-native engine on HydraDB with two layers:

1. **Base (table stakes, load-bearing at scale):** ingest an npm/PyPI ecosystem as a graph and answer the full 2A question set via `algo.MSpaths` reverse-dependency closure — exposed services, introducing version, apps resolved-while-live, shared maintainers/infra, typosquats, complete blast radius.
2. **Inversion (the edge nobody else builds):** model declared dependencies (`DEPENDS_ON`) and persistence footholds (`PERSISTED_IN`) as separate edge types; run two reachability passes; after remediation, declared-dep exposure clears while persistence exposure remains. The difference is the product.

## The money shot

One frame: **npm says clean · Undertow says N services still reachable**, each with its exact persistence path. This leads the demo and is the submission's center of gravity.

## Scope — IN
- npm OR PyPI (pick one ecosystem; do it well). Real registry data for the dependency graph.
- The six brief questions, all answered by traversal.
- The remediation-verification layer (the inversion).
- Maintainer-ring surfacing (one-hop, graph-only — a genuine differentiator).
- A single incident-response dashboard screen + an MCP server exposing the queries.

## Scope — OUT
- Both ecosystems (one is enough; two dilutes).
- Live registry monitoring / real-time ingestion pipeline (out of window; ingest is batch).
- Auth, multi-tenant, accounts. It's a single-operator console for the demo.
- Auto-remediation / execution. This is a *verification* tool; it answers, it doesn't act. (This is correct for a database hackathon — the winning verb is "answer a query no vector can," not "execute.")
- Any chain/wallet code. Not a web3 project.

## Success criteria (what "done" means)
- Real ingest against HydraDB Cloud/MinIO (never `local`), both reachability passes computing live.
- The remediate → declared-green / persistence-red transition works end to end on real computed results, not a scripted animation.
- All six brief questions answerable from the UI or MCP.
- MCP server callable by a coding agent live in the demo.
- Repo: public, OSI-licensed, no commits before Aug 12, README explains HydraDB's load-bearing role.

## Non-negotiables
- HydraDB on the critical path — strip it and the product collapses to a flat table (strip test passes).
- Real computed traversal results everywhere; synthetic *inputs* are fine, scripted *outputs* are disqualifying.
- No literal emoji anywhere; lucide-react icons only. Next.js 16.2 webpack, TS strict.

## Why it wins its track then places cross-track
2A is contested but the five other blast-radius teams stop upstream; Undertow owns the downstream lane. In the cross-track final it stands beside a Track-1 company-brain (one of a dozen clones) and a Track-3 memory-graph (one of a dozen clones) — the only finalist that isn't a variant of a crowd. Best Use of HydraDB stays in reach via the at-scale `MSpaths` base.
