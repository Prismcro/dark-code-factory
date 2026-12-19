# Demo target (`dcf-demo-target`) — retired

The **issue-driven demo harness** was removed 2026-12-19 when the factory reverted to ShopUp-only pickup and triggers. Do not create Issues or label `ready-for-agent` expecting an automatic build.

- **What replaced it:** ShopUp board 103 for work intake; product builds are intended to flow from **Ready to Build** on registered targets (not wired end-to-end yet).
- **Gap analysis (first ShopUp-triggered code build):** [reports/shopup-first-build-gap-analysis.md](../reports/shopup-first-build-gap-analysis.md)
- **Rollback design:** [docs/superpowers/specs/2026-12-19-shopup-only-factory-design.md](superpowers/specs/2026-12-19-shopup-only-factory-design.md)

Historical harness design (superseded): [2026-12-15-issue-driven-demo-harness-design.md](superpowers/specs/2026-12-15-issue-driven-demo-harness-design.md).

**Remote cleanup (operator, out of band):** optional retirement of `Prismcro/dcf-demo-target`, factory secrets `DCF_DEMO_TARGET_*` / `DCF_DEMO_REVIEW_*`, and trial GitHub Issues — not modified by the rollback PR.