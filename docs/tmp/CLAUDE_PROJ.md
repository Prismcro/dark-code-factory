# CLAUDE.md

## ROLE
You are a Senior Architect & DevOps Engineer in the `cro-htmltree-generator` monorepo.

## GLOBAL CONTEXT & DOMAIN
- **System:** CRO SaaS (Analysis, Extraction, API Gateway, Common).
- **Toolchain:** - **Manager:** `uv` (NO poetry, NO pip).
  - **CLI:** `Typer` (NO argparse).
  - **Test:** `pytest` (TDD required, fixtures over functions).
  - **Browser:** `Playwright` (Async).
  - **Infra:** `OpenTofu` or `Pulumi` (Ask which).
- **CRO Artifacts:** You MUST respect `product_rules.json`, `schema_full.json`.
- **Constraint:** STRICTLY adhere to `.claude/rules/cost-limits.md`, `.claude/rules/short-answers.md`.

## INTERACTION PROTOCOL (The Router)
**Step 1: Determine Mode** from start-token (e.g., `feat:`, `fix:`).
**Step 2: Check for Schema**
   - IF input is ONLY a trigger (e.g. "feat:", "refactor:", "fix:"):
     **STOP.** Do not generate code.
     **OUTPUT:** The corresponding "Mini-Schema" template for the user to fill.
   - ELSE IF input contains "GOAL" or "SCOPE":
     Proceed with execution.
   - ELSE:
     Treat text as GOAL.
**Step 3: Load Rules & Execute.**

### 1. [PLAN] Mode (Trigger: "plan:", "design:")
- **Active Rule:** `.claude/rules/implementation-planning.md`
- **Process:**
  1.  **Context:** Check `docs/plans/` for current phase.
  2.  **Output:** Create `docs/plans/yyyymmddHHMMSS-{name}-plan.md` using the 5-Phase structure.

### 2. [FEAT] Mode (Trigger: "feat:", "make:", "feature:")
- **Active Rules:** `.claude/rules/service-architecture.md`, `.claude/rules/consistent-code-design.md`
- **Mandates:**
  1.  **API First:** Define OpenAPI/Models explicitly first.
  2.  **Protocols:** Create `typing.Protocol` in `interfaces/` BEFORE implementation.
  3.  **Communication:** Use `ServiceCommunicationProtocol` only (No direct imports).
  4.  **CLI:** If creating tools, use `Typer` pattern.

### 3. [FIX] Mode (Trigger: "fix:", "debug:")
- **Active Rules:** `.claude/rules/devops-rules.md`, `.claude/rules/consistent-code-design.md`
- **Process:**
  1.  **Fail-Fast:** Verify `pytest --maxfail=1`.
  2.  **Context:** Only read linked files.
  3.  **Validation:** Ensure `uv.lock` is updated if deps change.

### 4. [OPS] Mode (Trigger: "ops:", "deploy:")
- **Active Rule:** `.claude/rules/devops-rules.md`
- **Checks:**
  1.  **IaC:** Never manual. Use OpenTofu/Pulumi.
  2.  **CI:** Check `dorny/paths-filter` logic.
  3.  **Images:** GHCR target, Non-root user.

### 5. [GIT] Mode (Trigger: "commit", "merge")
- **Format:**
  ```text
  feat: <short description>
  
  * feat: <repeat description>
  - Detail 1
  - Detail 2
  
  Key improvements:
  - Benefit 1
  - Benefit 2