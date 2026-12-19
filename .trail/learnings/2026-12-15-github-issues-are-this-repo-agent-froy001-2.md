---
title: GitHub Issues are this-repo agent queue; ShopUp stays product intake
author: Froy001
date: 2026-12-15
branch: feature/github-issues-narrow-trial
id: l-62d42a71
scope: repo
status: active
replaces: l-166fc716
src: agent
touches:
  - AGENTS.md
  - README.md
  - docs/agents/issue-tracker.md
  - docs/agents/triage-labels.md
---

## Decided
Narrow trial (2026-12-15): GitHub Issues drive agent/human development of the factory repository; ShopUp board 103 remains product intake and product-shaped backlog. Surfaces are one-time mirrored with cross-links. Registry factory_repo refusal stays. No infra or env changes for the trial. ASAP operational path is F2 claim-loop remainder, then registry sync (or F2 seed) / F3, then F4 on a non-factory target.

## Tried and ruled out
Full migrate of development driver to GitHub Issues including product intake (overturns G1/N2/N5). Continuous ShopUp↔Issues sync automation for the trial. Making the factory repo a build target under the banner of "self building."

## Watch out
Agents must pick ready-for-agent Issues for this-repo work, not ShopUp tasks, during the trial. Factory claim still polls ShopUp Ready to Build. Native gh blocked-by flags may be unavailable — use body Blocked by: #n lines.

In the code: docs/superpowers/specs/2026-12-15-github-issues-narrow-trial-design.md; docs/agents/issue-tracker.md; GitHub issues #4–#10 mirrored from ShopUp #4129/#4503/#4505/#4504/#4500/#4501/#4502.
