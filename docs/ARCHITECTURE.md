# Dark Code Factory: Architecture Drawing Set

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ PROJECT      Dark Code Factory (DCF) control plane                                      │
│ DOCUMENT     DCF-ARC-001 · Architecture drawing set                                     │
│ REVISION     C · 2026-10-31 · supersedes revision B (factory-run PRD; gzip-only plan;   │
│              claim heading gate)                                                        │
│ STATUS       Derived. The approved spec governs; if they disagree, this file is stale.  │
│ SOURCE       docs/superpowers/specs/2026-10-25-dcf-control-plane-design.md              │
│ SCOPE        What the parts are, who owns what, who is trusted with what, and which    │
│              rules never bend. Not how to build any of it (see Sheet 17).               │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

Source spec: [2026-10-25-dcf-control-plane-design.md](superpowers/specs/2026-10-25-dcf-control-plane-design.md)

## Sheet index

| Sheet | Title | Answers |
| --- | --- | --- |
| 00 | Notation and legend | How to read the drawings |
| 01 | System context | Who talks to whom |
| 02 | Trust zones and credentials | Who holds which secret, and who does not |
| 03 | Component schedule | What each part owns and never does |
| 04 | Dual-ladder state machine | Human columns versus machine states |
| 05 | Transition schedule | Every legal move, its writer, and its budget cost |
| 06 | Project registry | How a board becomes an allowed build target |
| 07 | Plan and handoff | Which attachments start the development cycle |
| 08 | Claim and crash recovery | How one ticket becomes exactly one run |
| 09 | Build job pipeline | Four stages, the path gate, the retry loop |
| 10 | Publish job and merge | How a branch becomes a PR, and when it merges |
| 11 | Run credentials and telemetry | OIDC binding, token minting, heartbeats |
| 12 | Circuit breakers | The seven limits that stop a run |
| 13 | Compound knowledge | Lessons, signatures, fingerprints |
| 14 | Data model | Records and the fields rules depend on |
| 15 | Write-ownership and drift | Single source of truth per fact |
| 16 | Decisions, assumptions, residual risk | What was chosen, what is unverified, what is accepted |
| 17 | Feature seams and build order | Units for later design, with dependencies |
| 18 | Glossary | Terms |

---

## Sheet 00 · Notation and legend

| Mark | Meaning |
| --- | --- |
| `INV1`–`INV7` | Circuit breakers, numbered as in the spec (Sheet 12) |
| `R1`–`R10` | Structural rules distilled from the spec's Constraints and Actors sections (Sheet 02) |
| `G1`–`G5`, `AG1`–`AG6`, `N1`–`N5` | Goals, anti-goals, non-goals from the spec |
| **Call** | A decision the spec records with its reason and ceiling |
| `OA-n` | An open assumption nobody has verified against a live API (Sheet 16) |
| Solid arrow `──▶` | Data or control the named actor initiates |
| Double rule `═══` | A trust boundary |

Three vocabularies appear together and must not be confused:

1. **Human column**: what ShopUp shows. Owned by people, except the transitions the Worker is allowed to write (Sheet 15).
2. **Machine state**: what the run row in Supabase says. Owned by the Worker.
3. **Repository fact**: whether the pull request merged. Owned by GitHub.

---

## Sheet 01 · System context

```
                          ┌────────────────────────────────┐
                          │ PERSON · member of the org     │
                          │ owns PRD + architecture        │
                          │ merges when switch is off      │
                          └───────┬────────────────┬───────┘
                       columns +  │                │ review + merge
                       the plan   ▼                ▼
        ┌─────────────────────────────┐    ┌───────────────────────────────┐
        │ SHOPUP                      │    │ GITHUB · target repository    │
        │ board = project             │    │ default branch + ruleset      │
        │ human column, spec file,    │    │ branch dcf/<task>/<run>       │
        │ architecture file, gzip     │    │ the pull request              │
        └──────────────▲──────────────┘    └──────▲─────────────▲──────────┘
                       │ HTTP API, polled         │             │ merge(sha),
                       │ (no webhook exists)      │             │ poll "merged?"
                       │                          │ branch + PR │
        ┌──────────────┴──────────────────────────┴─────────────┴──────────┐
        │ CLOUDFLARE WORKER · the only component that writes ShopUp        │
        │ cron poll · claim from Ready to Build · state machine · merge    │
        │ agent · liveness sweep · credentials + metrics endpoints ·       │
        │ GitHub App private key. No PRD or architecture conversation.     │
        └───────┬───────────────────────────────▲───────────────┬──────────┘
                │ SQL, Storage                  │ OIDC bearer   │ workflow_dispatch,
                ▼                               │ (creds,       │ run status, cancel
        ┌───────────────────┐                   │  metrics)     ▼
        │ SUPABASE          │        ┌──────────┴───────────────────────────┐
        │ ticket, run,      │        │ GITHUB ACTIONS · this repository     │
        │ lesson, project,  │        │ ┌──────────────┐  ┌────────────────┐ │
        │ pgvector,         │        │ │ BUILD JOB    │─▶│ PUBLISH JOB    │ │
        │ spec + plan files │        │ │ untrusted    │  │ trusted        │ │
        └───────────────────┘        │ │ git bundle   │  │ push + open PR │ │
                                     │ └──────────────┘  └────────────────┘ │
                                     └──────────────────────────────────────┘
```

Everything the factory owns lives in this repository: the Worker, the workflow, and the project registry. A target repository carries no workflow file, no secret, and no factory logic (`R7`, `AG4`). The person owns the PRD and the architecture and may develop them by any method. The factory does not converse on PRD, ARCHITECTURE, or Ready to Build (`AG6`). It starts managing the development cycle at Ready to Build when a spec markdown and an architecture markdown are attached. The spec file's name contains `spec` and not `plan`. The architecture file's name contains `plan` and not `spec`. The match ignores case. The same PRD and architecture may also be in the description. A gzip handoff may be attached. A ticket with no gzip still proceeds. A ticket missing either file, or carrying more than one match for either name, is raised to ESCALATED and the cycle stops. Claim does not read headings.

---

## Sheet 02 · Trust zones and credentials

```
 ZONE A · PEOPLE + SHOPUP        ZONE B · CONTROL (trusted)            ZONE C · EXECUTION
 ┌────────────────────┐          ┌─────────────────────────────┐     ┌───────────────────────────┐
 │ authorizes by      │          │ CLOUDFLARE WORKER           │     │ BUILD JOB    (UNTRUSTED)  │
 │ workspace          │          │  holds: App private key,    │     │  runs: model + generated  │
 │ membership         │          │  ShopUp token, Supabase     │     │  code                     │
 │                    │          │  credentials                │     │  holds: contents:read     │
 │ No factory check   │          │  decides: merge, ShopUp     │     │  token, Claude key        │
 │ of individuals     │          │  writes, budgets            │     │  lacks: ShopUp token,     │
 └────────────────────┘          │                             │     │  merge switch, write      │
                                 │ SUPABASE                    │     │  access                   │
                                 │  durable state, no logic    │     │  emits: git bundle        │
                                 └─────────────┬───────────────┘     └─────────────┬─────────────┘
 ══════════════════ trust boundary ════════════╪═══════════════════════════════════╪═══════════
                                               │ per-call GitHub OIDC              │ artifact
                                               │ verified + bound to run row       ▼
                                               │                     ┌───────────────────────────┐
                                               │                     │ PUBLISH JOB   (TRUSTED)   │
                                               └────────────────────▶│  runs: no generated code  │
                                                                     │  holds: contents:write +  │
                                                                     │  pull_requests:write,     │
                                                                     │  only while row = PUBLISH │
                                                                     │  lacks: Claude key,       │
                                                                     │  ShopUp token             │
                                                                     │  does: re-run path gate,  │
                                                                     │  push, open PR            │
                                                                     └───────────────────────────┘
```

### Structural rules (distilled from Constraints and Actors)

| # | Rule | Source |
| --- | --- | --- |
| R1 | One ShopUp workspace stands for the one organization. Intake is the ShopUp HTTP API only. | Constraints |
| R2 | A project is registered, never discovered. The routing key is the board's `name`, pinned at registration. The board's `repo` field is not used. | Constraints, Project registry |
| R3 | The Worker is the only component that talks to ShopUp and Supabase, and the only one that uses the GitHub API outside the jobs' own clone, push, and test traffic. | Actors |
| R4 | Nothing secret is a dispatch input (inputs are visible in the run UI and API). No per-run secret is stored as a repository-wide Actions secret. | Constraints |
| R5 | Every installation token is minted for one repository, one hour at most, and never carries `workflows` or `administration`. | INV5 |
| R6 | The build job is read-only on the target. Only the publish job writes, and only once the row is in PUBLISH. | Actors, Credentials |
| R7 | No secret, workflow, or policy file lives in a target repository. | AG4 |
| R8 | The model never chooses how the application boots or which commands tests may run. Both come from the reviewed registry. | Running the target |
| R9 | The application must run in the job with no real third-party secrets. | Running the target |
| R10 | The factory repository is never a build target. | Project registry |

### Credential schedule

| Credential | Held by | Scope | Lifetime |
| --- | --- | --- | --- |
| GitHub App private key | Worker only | Mints installation tokens | Long-lived, never leaves the Worker |
| ShopUp token | Worker only | Board and comment APIs, via one dedicated factory account | Long-lived |
| Claude API key | Build job (repository secret, spend-limited) | Model calls | Long-lived, bounded by spend limit |
| Build installation token | Build job | `contents: read`, one repo | ≤ 1 hour, re-requestable, revoked at terminal state |
| Publish installation token | Publish job | `contents: write`, `pull_requests: write`, one repo | ≤ 1 hour, issued only when row = PUBLISH, revoked at terminal state |
| GitHub OIDC token | Either job, per call | Proves identity to the Worker (audience = Worker URL) | Per call |

---

## Sheet 03 · Component schedule

| Component | Owns | Never does |
| --- | --- | --- |
| **ShopUp** | Human column, the spec file, the architecture file, an optional gzip handoff, the description, the original ask | Emit a webhook. Host a factory conversation for the PRD or the architecture. The factory polls Ready to Build. |
| **Worker** | Machine state, claims from Ready to Build, copies of the spec file and the architecture file, the gzip handoff when one was stored, budgets, merge, ShopUp writes it owns, token minting, liveness | Converse on PRD, ARCHITECTURE, or Ready to Build. Read headings at claim. Stop the cycle because the gzip is absent. Slow work. Anything long runs in the job. |
| **Supabase** | Ticket, run, lesson, and project records; the stored spec file and architecture file; the gzip handoff when present; pgvector embeddings | Decide anything. |
| **Build job** | CODE GEN, path gate (first pass), DYNAMIC ENV, TEST, CODE REVIEW; leaves a `git bundle` | Hold a ShopUp token, the merge switch, or write access to the target. |
| **Publish job** | Path gate (authoritative pass), push, open PR, close an orphaned earlier PR | Run generated code, hold a Claude key, hold a ShopUp token. |
| **Registry sync job** | Validate `projects/*.yaml`, upsert to Supabase, drive App installation and the default-branch ruleset | Create a project from a poll or a claim. |
| **GitHub** | Code, the PR, the truth about "merged", the ruleset that backs the merge switch | Hold factory logic for target repos. |

---

## Sheet 04 · Dual-ladder state machine

### 04a · Two ladders, one ticket

```
 HUMAN COLUMN (ShopUp)     MACHINE STATE (Supabase run row)           WRITTEN BY
 ─────────────────────     ─────────────────────────────────          ───────────────────────
 Backlog                   (no ticket record yet)                     person
 PRD                       (no ticket record; person owns this)       person
 ARCHITECTURE              (no ticket record; person owns this)       person
 Ready to Build            (no ticket record until claim)             person (the signature)
 Ready to Build            CLAIMED          row inserted = the lock   Worker (Supabase only)
 In Progress               DISPATCHED       workflow dispatched       Worker
 In Progress               CODE GEN                                   job reports, Worker stores
 In Progress               DYNAMIC ENV                                "
 In Progress               TEST                                       "
 In Progress               CODE REVIEW                                "
 In Progress               PUBLISH          trusted job active        Worker
 ESCALATED                 ESCALATED        terminal, stays open      Worker
 PR OPEN                   PR OPEN          terminal until merged     Worker
 MERGED                    MERGED           completing status         Worker
```

The ladders match until the build starts. The ticket record is created on the first claim, when the factory starts, not when the ticket enters PRD. While the row is CLAIMED, ShopUp still shows Ready to Build: ShopUp is set to In Progress only after the spec file and the architecture file have been read and stored and the row moves to DISPATCHED. A missing gzip does not hold that move. The factory does not converse on Ready to Build. The path gate is a check inside the build job, not a machine state.

### 04b · State diagram

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Backlog
  Backlog --> PRD: person
  PRD --> ARCHITECTURE: person
  ARCHITECTURE --> ReadyToBuild: person signs
  ReadyToBuild --> CLAIMED: run row inserted
  CLAIMED --> DISPATCHED: spec and architecture files read, ShopUp In Progress
  CLAIMED --> ESCALATED: spec or architecture file missing or ambiguous, or board renamed
  state InProgress {
    DISPATCHED --> CODE_GEN
    CODE_GEN --> DYNAMIC_ENV: path gate passed
    CODE_GEN --> CODE_GEN: gate or stage failed, retry left
    DYNAMIC_ENV --> TEST
    TEST --> CODE_REVIEW
    CODE_REVIEW --> PUBLISH: review passed
  }
  InProgress --> ARCHITECTURE: plan gap, return budget left
  InProgress --> ESCALATED: retries or tokens spent, infra failure, 4th return, person moved ticket
  PUBLISH --> PR_OPEN: switch off
  PUBLISH --> MERGED: switch on, gates held
  PUBLISH --> ESCALATED: publish gate failed, or merge failed
  PR_OPEN --> MERGED: GitHub reports merged
  ESCALATED --> ReadyToBuild: person (resets execution retries)
```

---

## Sheet 05 · Transition schedule

Every legal move. "Writer" is who performs the write; "Budget" is what it spends.

| # | From | To | Trigger | Writer | Budget effect |
| --- | --- | --- | --- | --- | --- |
| T1 | Backlog | PRD | Person chooses to start | Person | none |
| T2 | PRD | ARCHITECTURE | Person | Person | none |
| T3 | ARCHITECTURE | Ready to Build | Person signs: a spec markdown and an architecture markdown are attached, and the column moves. The spec file's name contains `spec`. The architecture file's name contains `plan`. A gzip handoff may be attached. The PRD and the architecture may also be in the description. The factory has not discussed the plan. | Person | none |
| T4 | Ready to Build | CLAIMED | Poll finds the ticket; insert of run row succeeds | Worker | none |
| T5 | CLAIMED | (row deleted) | Re-fetch shows the person moved the ticket | Worker | none |
| T6 | — | — | Retired. Claim does not return to ARCHITECTURE when a heading is missing or repeated. | — | none |
| T7 | CLAIMED | ESCALATED | The spec file or the architecture file is absent, matched more than once, or will not open (the cycle stops; the return budget stays unchanged; a missing gzip is not this row; a missing or repeated heading is not this row), or the board name no longer matches the pinned repo | Worker | none; the row is deleted |
| T8 | CLAIMED | DISPATCHED | The spec file and the architecture file are each the only match for their name, and both open. Headings are not read. A gzip is stored when exactly one opens. ShopUp set to In Progress; workflow dispatched | Worker | none |
| T9 | DISPATCHED | CODE GEN | First credentials call binds the Actions `run_id` | Worker | none |
| T10 | CODE GEN → DYNAMIC ENV → TEST → CODE REVIEW | next stage | Stage checklist (grill-me) passed | Job reports, Worker records | none |
| T11 | any build stage | CODE GEN | Stage failed, or path gate rejected | Job | spends one execution retry |
| T12 | CODE REVIEW | PUBLISH | Review passed | Worker | none |
| T13 | In Progress | ARCHITECTURE | CODE REVIEW (not any other stage, GR-3) finds a missing or contradictory decision, with an enum category; a lesson is written | Worker | spends one architecture return |
| T14 | In Progress | ESCALATED | Execution retries spent; token cap crossed; infra failure; a 4th architecture return | Worker | none |
| T15 | PUBLISH | ESCALATED | Publish-job path gate fails (the build gate lied or was bypassed) | Worker | none (no retry spent) |
| T16 | PUBLISH | PR OPEN | PR opened, merge switch off; link commented | Worker | none |
| T17 | PUBLISH | MERGED | Switch on at that moment, review passed, retries ≤ 3, cap held; merge passes reviewed sha | Worker | none |
| T18 | PUBLISH | ESCALATED | Merge call failed; PR stays open | Worker | none |
| T19 | PR OPEN | MERGED | Poll sees the PR merged, by anyone | Worker | none |
| T20 | PR OPEN | (comment once) | Poll sees the PR closed unmerged | Worker | none |
| T21 | ESCALATED | Ready to Build | Person re-submits | Person | resets execution retries only |
| T22 | In Progress | (run cancelled) | Observed column differs from the column the Worker last wrote (GR-4); Worker cancels, notes it, does not move it back | Worker | none |
| T23 | active row, silent | ESCALATED | Liveness sweep: heartbeat older than timeout | Worker | none; infra failure is not retryable |

---

## Sheet 06 · Project registry

A project is one ShopUp board linked to one GitHub repository. The registry is an allowlist: a ticket on an unregistered board is ignored.

```
  projects/<name>.yaml                    registry sync job                     SUPABASE
 ┌─────────────────────────┐   merge to  ┌──────────────────────────────┐     ┌──────────────┐
 │ board_id                │   default   │ validate, all must hold:     │     │ project row  │
 │ repo  (owner/name)      │   branch    │  ✓ board exists              │     │ board id     │
 │ merge_switch  (def. off)│────────────▶│  ✓ repo exists               │────▶│ board name   │
 │ token_cap     (def.200k)│             │  ✓ App installed on repo     │     │  at register │
 │ run:                    │             │  ✓ board name == repo name   │     │ owner/name   │
 │   setup  boot  ready    │             │  ✓ repo != factory repo      │     │ switch, cap  │
 │   env  services  checks │             │  ✓ run block well-formed     │     │ run block    │
 └─────────────────────────┘             └──────────────┬───────────────┘     └──────────────┘
                                                        │ also drives, as code
                                                        ▼
                                         App installation on the repo +
                                         default-branch ruleset:
                                           pull request required, 1 approving review,
                                           App on bypass list ONLY if merge_switch = on
```

**Call: the repository is pinned at registration.** At claim the Worker re-fetches the board and compares its current name to the pinned repository. A mismatch refuses the build, notes the reason on the ticket, and sets ESCALATED. A board rename can never re-route a build.

### The `run` block

| Key | Meaning | Constraint |
| --- | --- | --- |
| `setup` | Toolchain and install, once per job (for example `npm ci`) | From the registry only |
| `boot` | Command that starts the application on the branch | Never chosen by the model or read from the target repo |
| `ready` | HTTP path and timeout; "up" means the path answers successfully in time | A boot that never becomes ready spends execution retries |
| `env` | Environment for the booted application | Non-secret values only (`R9`) |
| `services` | Backing services as Actions service containers (for example `postgres:16`) | Die with the job |
| `checks` | The only commands `Done when` may invoke (for example `npx playwright test`) | A `Done when` outside `checks` or a job-local HTTP request is a missing decision |

Changing a project, including turning the merge agent on, is a reviewed change to this repository. A person makes a `run` change. The factory does not propose it in a planning conversation.

---

## Sheet 07 · Plan and handoff

The person owns the PRD and the architecture and develops them by any method. The factory does not communicate on PRD, ARCHITECTURE, or Ready to Build. There is no PRD agent and no architecture agent. Ready to Build means the work is ready for development. Moving the ticket there signs the plan. The factory starts the development cycle when a spec markdown and an architecture markdown are attached.

```mermaid
sequenceDiagram
  participant P as Person
  participant S as ShopUp
  participant W as Worker
  participant D as Supabase
  Note over P: develops the PRD and the architecture by any method
  P->>S: attach a spec markdown and an architecture markdown
  P->>S: attach a gzip handoff when there is one
  Note over P,S: the PRD and the architecture may also be in the description
  P->>S: move ticket to Ready to Build (the signature)
  Note over W,S: factory management starts; no reply on this column
  W->>S: claim matches the two files by name
  alt either file is absent, ambiguous, or will not open
    W->>S: note the missing file, set ESCALATED, stop the cycle
  else both files are the only match and both open
    W->>D: store both files, and the gzip when one opens
    W->>S: set In Progress and dispatch the build
  end
```

### Plan files

| Role | Attachment | Claim |
| --- | --- | --- |
| Spec | One `.md` whose name contains `spec` and not `plan` | The only match, and it opens |
| Architecture | One `.md` whose name contains `plan` and not `spec` | The only match, and it opens |

The rest of each name may differ (`feature-spec.md`, `checkout-plan.md`). The match ignores case. The build trusts those two files. The person may also write the same PRD and architecture in the ticket description. Claim requires the two files. It does not require the headings `PRD`, `Architecture`, `Done when`, or `Allowed paths`. A missing or repeated heading does not return the ticket to ARCHITECTURE.

A missing spec file, a missing architecture file, more than one match for either name, or either file failing to open raises the ticket to ESCALATED and stops the development cycle. The status-change note names the missing file. The architecture-return budget stays unchanged.

**Calls**

- The spec file and the architecture file are markdown attachments. A comment holds at most 10,000 characters, so the plan rides in the files. The description may carry the same text and does not replace either file.
- A gzip handoff is optional. Exactly one gzip that opens is stored beside the two files. No gzip, a gzip that will not open, or more than one gzip leaves the handoff empty. The cycle continues.
- The Worker copies the files into Supabase Storage at claim. It does not read headings. The factory posts no planning reply.
- A status-change explanation is the `note` on the status call, never a second comment. Factory ShopUp writes use one dedicated factory account.
- A return to ARCHITECTURE comes from the build, when CODE REVIEW finds the plan cannot be built. Claim does not make that return. The factory stops. It does not wait for a reply. A missing file is the ESCALATED stop above.

---

## Sheet 08 · Claim and crash recovery

The lock is Supabase, not ShopUp: ShopUp has no conditional update.

```mermaid
flowchart TD
  A[Scheduled poll lists tickets in Ready to Build] --> B{Board registered?}
  B -- no --> Z0[Ignore]
  B -- yes --> C[Insert run row, state CLAIMED<br/>unique on task_id for active states]
  C -- constraint fails --> Z1[Another poll holds it: move on]
  C -- ok --> D{Re-fetch task:<br/>still Ready to Build?}
  D -- no --> Z2[Delete row, do nothing]
  D -- yes --> E{Board name still matches<br/>pinned repo?}
  E -- no --> Z3[Note reason, set ESCALATED<br/>delete row, spend nothing]
  E -- yes --> F{One spec markdown and<br/>one architecture markdown,<br/>each the only match, both open?}
  F -- no --> Z6[Note the missing file<br/>set ESCALATED, delete row<br/>stop the cycle, spend nothing]
  F -- yes --> I[Store both files<br/>store gzip when one opens<br/>ShopUp to In Progress<br/>row to DISPATCHED<br/>workflow_dispatch]
```

A missing gzip takes the yes branch of the file check. Headings are not a branch: a missing or repeated heading still dispatches. Dispatch inputs: run id, `owner/name`, base branch (the repository's default branch, read at dispatch), and the storage paths of the spec file and the architecture file. When a gzip was stored, the dispatch also carries that path. An empty handoff path is valid. None is secret; content is passed by path because inputs have a size cap.

### Crash recovery (pre-build half of the liveness sweep)

| Stuck in | Sweep action |
| --- | --- |
| CLAIMED | Repeat the re-fetch, the spec file and architecture file read, and the advance above |
| DISPATCHED | Check whether a job ever bound; if not, dispatch again. A duplicate dispatch is harmless: the first job to call the credentials endpoint binds its Actions `run_id`, and every other job's calls for that run id are rejected. |
| Unadvanceable past threshold (for example ShopUp unreachable) | Delete the row, freeing the ticket for a later poll |

---

## Sheet 09 · Build job pipeline

Untrusted zone. Every stage hands off only after its **grill-me** checklist passes: the acting agent reviews its own output and either proceeds, redoes its own work without ending the stage, or reports a block it cannot resolve, which counts as that stage's failure.

```mermaid
flowchart TD
  S([DISPATCHED: first credentials call binds run_id]) --> G1
  G1["1 · CODE GEN<br/>input: spec file + architecture file + gzip if stored + ≤3 lessons<br/>branch dcf/task/run"] --> PG
  PG{"2 · PATH GATE<br/>script, not a model<br/>git diff --name-only --no-renames<br/>every file matches Allowed paths?"}
  PG -- "no (empty or unparseable list = no)" --> F1[failure context = offending file list]
  PG -- yes --> DE
  DE["3 · DYNAMIC ENV<br/>setup, services, boot, wait ready<br/>job-local URL"] -- boot error --> F2[failure context = boot error]
  DE --> TS
  TS["4 · TEST<br/>run Done when against URL<br/>only registry checks or HTTP"] -- fail --> F3[failure context = test output]
  TS --> CR
  CR["5 · CODE REVIEW<br/>fresh context: spec file + architecture file + gzip if stored + diff + test output<br/>never the code agent's transcript"] -- reject --> F4[failure context = rejection]
  CR -- plan gap found --> RET[return to ARCHITECTURE<br/>write lesson]
  CR -- pass --> OUT([git bundle artifact to publish job])
  F1 --> RT{execution retries<br/>used < 3?}
  F2 --> RT
  F3 --> RT
  F4 --> RT
  RT -- yes --> G1
  RT -- no --> ESC([ESCALATED])
```

### Stage contract

| Stage | Reads | Produces | Fails into |
| --- | --- | --- | --- |
| CODE GEN | The spec file, the architecture file, the gzip handoff when stored, ≤ 3 lessons, the previous attempt's failure output only | Edits on `dcf/<task_id>/<run_id>` | Own error becomes next context |
| Path gate | `git diff --name-only --no-renames origin/<base>...HEAD`, `Allowed paths` in the architecture file | Pass, or the offending file list | A failure skips DYNAMIC ENV, TEST, and CODE REVIEW for this attempt, so out-of-scope code is never booted |
| DYNAMIC ENV | Registry `run` block | Job-local URL | Boot error |
| TEST | `Done when`, registry `checks` | Test output | Test output |
| CODE REVIEW | The spec file, the architecture file, the gzip handoff when stored, diff, test output (not `Allowed paths`) | Accept, reject, or plan-gap finding | Rejection text, or a return to ARCHITECTURE |

Retries stay inside the same job and run. They do not re-dispatch, because the Actions `run_id` is already bound. Failure context between attempts is the failing stage's output, never a reasoning transcript. The branch name is deterministic, so a retry edits the same branch and a later run on the same ticket never collides.

---

## Sheet 10 · Publish job and merge

```mermaid
sequenceDiagram
  participant J as Publish job (trusted)
  participant W as Worker
  participant G as Target repository
  participant S as ShopUp
  Note over W: build job finished, row set to PUBLISH
  J->>W: credentials (OIDC), write-scoped token
  J->>J: re-run path gate on the exact bundle
  alt gate fails
    J->>W: gate failed
    W->>S: ESCALATED + note (no retry spent)
  else gate passes
    J->>G: close any earlier PR for this ticket, with a pointer
    J->>G: push branch, open PR
    J->>W: PR URL + head commit sha
    W->>W: read merge switch NOW from the project
    alt switch off
      W->>S: comment link, set PR OPEN
      loop poll
        W->>G: merged?
      end
      W->>S: set MERGED when GitHub says so
    else switch on, review passed, retries <= 3, cap held
      W->>G: merge, passing the reviewed head sha
      W->>S: set MERGED
    end
  end
```

**Two enforcers of the switch.** The Worker decides the merge from the live project value, so turning it off mid-run wins. GitHub independently enforces it: the default-branch ruleset requires a PR and one approving review, and the App is on the bypass list only when the switch is on. A failed merge sets ESCALATED and leaves the PR open.

**Orphans.** A rebuild after an earlier run already opened a PR closes the earlier PR with a pointer to the new one. A person moving a PR OPEN or terminal card elsewhere cancels nothing, since no run is active; the Worker keeps polling GitHub for that PR regardless of the column.

---

## Sheet 11 · Run credentials and telemetry

```
  JOB                                     WORKER                                SUPABASE
  ───                                     ──────                                ────────
  request fresh OIDC token
  (audience = Worker URL)  ──bearer────▶  verify: signature vs GitHub keys,
                                          issuer, audience, expiry
                                          check: repository == factory repo
                                                 job_workflow_ref == factory
                                                 workflow on default branch
                                          bind: first call needs row = DISPATCHED
                                                records Actions run_id  ────────▶ run row
                                                later calls must match run_id
                                          decide caller (build vs publish)
                                                via job_workflow_ref or
                                                environment claim (OA-3)
  ◀─ installation token ──────────────── mint with App key,
     repositories:[name] only             permissions by caller (Sheet 02)
  ...
  POST /runs/{id}/metrics ─────────────▶ accept only cumulative tokens ≥ stored ─▶ tokens
   stage, cumulative tokens, outcome     stamp last_heartbeat_at ───────────────▶ heartbeat
                                         (writes Supabase only, never ShopUp)
```

| Endpoint | Does | Guards |
| --- | --- | --- |
| `POST /api/internal/runs/{id}/credentials` | Mints a repository-scoped installation token; the job calls again past the one-hour life | OIDC checks above; publish permissions only while row = PUBLISH; token revoked at terminal state |
| `POST /api/internal/runs/{id}/metrics` | Records stage, cumulative token count, stage outcome | Monotonic counter, so a replay cannot lower it; every accepted call is a heartbeat |

**Ordering (GR-2).** The build job's last metrics call is synchronous: the Worker acks and sets the row to PUBLISH before the build job exits. The publish job's first credentials call retries with backoff until the row is PUBLISH or a deadline passes; past the deadline the liveness sweep escalates.

No per-run secret exists. The only long-lived secrets are the App private key and the other Worker secrets, and no job ever sees the private key. A branch that edits the workflow cannot obtain credentials, because `job_workflow_ref` must be the factory workflow on the default branch.

---

## Sheet 12 · Circuit breakers

| ID | Limit | Counts | Scope and reset | On breach |
| --- | --- | --- | --- | --- |
| **INV1** Execution retries | 3 | CODE GEN, path gate, DYNAMIC ENV, TEST, or CODE REVIEW failures | Per run (a new claim starts at 0); reset when a person re-submits from ESCALATED | ESCALATED |
| **INV2** Architecture returns | 3 | Returns from the build to ARCHITECTURE | Per ticket, never reset. Claim does not spend one. A 4th is ESCALATED by design: three returns means rethink the ticket, so a person starts a new one. The factory does not resume a conversation on the return. | ESCALATED |
| **INV3** Tokens | Project cap, default 200,000 | Combined input + output tokens the model API reports | Per run. The job also checks its own total against the cap it was dispatched with, so a lost report does not remove the limit. | Cancel the Actions run, ESCALATED |
| **INV4** Paths | `Allowed paths` | Files in the diff, with `--no-renames` | Build job gate spends a retry and skips later stages; publish job gate is authoritative and escalates without a retry | Not merged |
| **INV5** Repository | One `owner/name` | Installation token scope | Build token read-only, publish token write; no `workflows` or `administration` permission; jobs clone that repo and no other | Token cannot reach elsewhere |
| **INV6** Single flight | One active run row per ticket | Rows in CLAIMED through PUBLISH | Unique constraint on `task_id` at insert, not the ShopUp status | Second claim fails |
| **INV7** Liveness | Factory-wide timeout on `last_heartbeat_at` | Active rows, DISPATCHED through PUBLISH | Sweep checks the Actions run by stored id: finished-but-not-terminal means a dead job, still-going means a hung one (the Worker cancels it) | ESCALATED, no retry spent |

**Calls**

- An infra failure is not retryable, because the job's state at the point it stopped is unknown.
- The timeout must exceed the slowest real DYNAMIC ENV boot plus TEST run. The value is the builder's; the sweep is mandatory.
- **Deferred upgrade (INV3):** a compromised job holding the Claude key could under-report tokens. A later change can route model calls through a Worker gateway that counts tokens itself and removes the key from the job. Not in the first build.

---

## Sheet 13 · Compound knowledge

The index exists so a later agent on the same repository avoids a repeat. It stays small on purpose (`AG3`).

```
  failing stage                    signature (machine-derived)                  fingerprint
  ─────────────                    ─────────────────────────────                ───────────
  TEST             failing check name + error output, volatile substrings
                   (timestamps, paths, generated ids) stripped
  PATH GATE        sorted list of offending paths                  ┐
  DYNAMIC ENV      boot command's non-zero exit text, stripped     ├─▶ hash( repository,
  CODE REVIEW /    category from a fixed enum, e.g.                 │         stage,
  ARCHITECTURE     missing-done-when · missing-allowed-paths        │         normalized signature )
  return           contradictory-architecture                      ┘
```

| Fact | Rule |
| --- | --- |
| What a lesson holds | Repository, stage, task id, a one-paragraph explanation for people, signature, fingerprint, embedding of the paragraph. Never dialogs, diffs, or the plan. |
| "Same failure" | Same fingerprint on a later run of the same repository. The signature, not the model-written paragraph, defines it, because a fresh paragraph would almost never hash equal. |
| Retrieval | At most three lessons, for the agent's own repository, the three closest to the current ticket by embedding. |
| Dropping | A lesson that was injected and then followed by a later run with the same fingerprint gets `dropped_at`. Its paragraph stays visible as the kept ticket comment but is never injected again. |
| Architecture return | Writes a lesson and records the same explanation as the status-change note. The factory does not resume a dialog. The person revises the plan by their own method. A later run's CODE GEN may be given that lesson. |

---

## Sheet 14 · Data model

```mermaid
erDiagram
  PROJECT ||--o{ TICKET : "board has"
  PROJECT ||--o{ LESSON : "learns"
  TICKET ||--o{ RUN : "claimed into"
  PROJECT {
    string board_id
    string board_name_at_registration
    string owner_name
    bool merge_switch "default off"
    int token_cap "default 200000"
    json run_block "setup boot ready env services checks"
  }
  TICKET {
    string task_id
    string board_id
    int arch_return_count "never reset"
    int plan_version
    string spec_storage_path
    string plan_storage_path
    string handoff_storage_path "empty when no gzip"
  }
  RUN {
    string id
    string task_id
    string owner_name
    string machine_state
    int exec_retry_count
    string spec_storage_path "copied from ticket at claim"
    string plan_storage_path "copied from ticket at claim"
    string handoff_storage_path "empty when no gzip"
    int token_count
    int token_cap
    string actions_run_id
    string pr_url
    string head_sha
    timestamp last_heartbeat_at
  }
  LESSON {
    string owner_name
    string task_id
    string stage
    text paragraph
    string failure_signature
    string fingerprint
    vector embedding
    timestamp dropped_at
  }
```

| Constraint | Why |
| --- | --- |
| Unique `RUN.task_id` for rows in states CLAIMED through PUBLISH | This is the lock (`INV6`) |
| `PROJECT` rows written only by the registry sync | A poll or claim can never create a project |
| Merge switch read from `PROJECT` at merge time, never copied to `RUN` | Turning it off mid-run must win |
| `TICKET` exists from the first claim | Holds the return budget for the ticket's whole life. There is no comment cursor. The factory does not reply on PRD, ARCHITECTURE, or Ready to Build. |

Exact tables, indexes, and fan-out (Queues or a Durable Object per ticket, to stay inside Workers CPU and subrequest limits) are the builder's call as long as the transitions and `INV6` hold.

---

## Sheet 15 · Write-ownership and drift

| Fact | Single source of truth | Others |
| --- | --- | --- |
| Machine state, budgets, tokens | Worker (Supabase) | Everyone else reads |
| Human column | ShopUp | Worker writes only the transitions in the schedule below |
| Merged or not | GitHub | Worker polls and follows |
| Original ask, and any PRD or architecture the person also wrote there | ShopUp task description | The factory leaves the description as the person wrote it. Claim still requires the spec file and the architecture file. |
| Spec file and architecture file | Supabase Storage, copied at claim from the ticket attachments | The build trusts these files. The factory does not author them or discuss them. Claim does not read their headings. |
| Gzip handoff | Supabase Storage, copied at claim when exactly one gzip opens | Empty when the ticket has no usable gzip. The cycle still starts. |

**Columns the Worker may write:** Ready to Build → In Progress · Ready to Build → ESCALATED when the spec file or the architecture file is absent, matched more than once, or will not open, or the board name mismatches · In Progress → ARCHITECTURE · In Progress → ESCALATED · In Progress → PR OPEN · In Progress → MERGED · PR OPEN → MERGED. Nothing else. It does not write Ready to Build → ARCHITECTURE for a heading. It does not write PRD, and it does not converse on PRD, ARCHITECTURE, or Ready to Build.

| Drift event | Response |
| --- | --- |
| Observed column differs from the column the Worker last wrote (a person moved an In Progress ticket, GR-4) | Cancel the run, note that it stopped, do not move the ticket back |
| Poll finds a merged PR while the column is PR OPEN | Advance to MERGED |
| Poll finds a PR closed and unmerged | Leave PR OPEN, comment once |
| Person moves a PR OPEN or terminal ticket elsewhere | Not tracked; the poll keeps checking GitHub for that ticket's PR |

---

## Sheet 16 · Decisions, assumptions, residual risk

### Decisions

| Decision | Chosen | Reason | Ceiling and upgrade |
| --- | --- | --- | --- |
| Execution platform | GitHub Actions in this repository | Logs and PRs already live there; the untrusted-build and trusted-publish split is native to a workflow | No public URL. A suite needing an outside callback gets a tunnel, not Fly. |
| Rejected alternative | Fly Machine per run | Public preview URL with less machinery | Adds a second execution platform; setting both up per ticket was set aside |
| Live environment | Target app booted inside the build job, job-local URL | Cheapest thing that exercises real behavior | Same ceiling as above |
| Lock | Supabase unique constraint | ShopUp has no conditional update | none |
| Intake | Poll ShopUp for Ready to Build | No webhook exists. The factory does not poll PRD or ARCHITECTURE for a conversation. | Polling latency and API load |
| Planning | The person, by any method | The factory does not communicate during the PRD, the architecture, or Ready to Build. It starts the development cycle at Ready to Build when a spec markdown and an architecture markdown are attached. Claim matches them by name and does not read headings. | A missing gzip still proceeds. A missing, ambiguous, or unreadable spec file or architecture file stops the cycle. |
| Merge actor | Worker, not the workflow | The workflow never receives the switch | none |
| Routing key | Board `name`, pinned at registration | A rename cannot re-route a build | A renamed board escalates until re-registered |
| Token cap | 200,000 per run, per-project editable | Bounded start | Tune after real runs |
| Application secrets | None in the job | The build job holds no real credentials | An app needing a real third-party credential to boot cannot be built until it has a test mode |

### Open assumptions (unverified; a builder confirms each)

| ID | Assumption | Affects |
| --- | --- | --- |
| OA-2 | `workflow_dispatch` may or may not return the Actions `run_id` | Bind at dispatch versus first credentials call (Sheet 11) |
| OA-3 | GitHub OIDC can tell build from publish on this plan, via `job_workflow_ref` with reusable workflows or the `environment` claim | Permission split (Sheet 02) |
| OA-4 | Rulesets can exempt one App through a bypass list on this plan | Second enforcer of the switch (Sheet 10) |
| OA-5 | Whether cached-read tokens count in the model API's token totals | `INV3` accounting |

### Grilling outcomes, 2026-10-26 (folded into the spec)

Accepted in a design review of this file and written into the spec the same day. The spec still governs on any conflict.

| ID | Decision | Effect on the drawings |
| --- | --- | --- |
| GR-1 | A missing, ambiguous, or unreadable spec file or architecture file sets ESCALATED and spends nothing (T7). Claim does not spend an architecture return for a missing or repeated heading (T6 is retired). A missing gzip spends nothing and stays on the cycle. | Claim checks file names, not headings |
| GR-2 | Final build report is synchronous: the build job exits only after the Worker acks and sets PUBLISH. The publish job retries its credentials call with backoff until the row is PUBLISH or a deadline passes. | Closes the race between `needs:` starting the publish job and the Worker learning the build result (Sheets 10, 11) |
| GR-3 | Only CODE REVIEW may return a ticket to ARCHITECTURE. Claim does not. A missing file escalates. Other stages can only fail into an execution retry. The return must carry a category from the fixed enum. | Narrows T13 (Sheet 05) |
| GR-4 | The run row records the column the Worker last wrote or expects. Any observed column that differs is a person's move; the column alone is never the evidence. | Refines T22 and the drift table (Sheet 15) |
| GR-5 | The claim file rule ships with F1, before F2. F3 is ticket intake at claim: match one spec markdown and one architecture markdown by name, and store both. A missing file escalates. Claim does not hand back for a heading. | Reorders Sheet 17 |

### Accepted residual risk

The build job is untrusted, so a compromised or misled agent can report a false test or review outcome. On a project with the merge switch on, that could merge a bad change, but only inside `Allowed paths` of that one repository, and only because the owner turned the merge agent on. The path gates and the repository rulesets bound the damage. The design does not try to eliminate it.

---

## Sheet 17 · Feature seams and build order

Each seam is a later design of its own and goes through `/brainstorming` with this file as the parent it must fit.

```
 F0 Bootstrap ──▶ F1 Registry + plan contract ──▶ F2 State machine + claim ──┬─▶ F3 Ticket intake ───────┐
                                                             └─▶ F4 Build workflow ──────┼─▶ F5 Merge switch + PR sync
                                                                                         │
                                                       F6 Lessons (plugs into F4, ships last)
```

| # | Feature | Owns | Must honor | Settle in its brainstorm |
| --- | --- | --- | --- | --- |
| F0 | **Bootstrap** (once) | GitHub App from a committed manifest (one browser consent), Worker secrets, Claude key with spend limit as a repository secret, Supabase with pgvector. After this, everything is infrastructure as code. | R4, R5 | Where the seeded secrets are recorded outside the repo |
| F1 | **Project registry and plan contract** | `projects/*.yaml`, sync job and validation, claim-time board-name check, ruleset-as-code; the claim file rule shared by F2 and F3 (GR-5): one markdown whose name contains `spec`, one whose name contains `plan` | R2, R7, R10 | Missing repo, App not installed, renamed board |
| F2 | **State machine and claim** | Both ladders, unique-constraint lock, crash recovery, liveness sweep | `INV1`, `INV6`, `INV7`, Sheet 15 | Cron and poll intervals; fan-out per ticket; heartbeat timeout value |
| F3 | **Ticket intake** | At claim, match the spec file and the architecture file by name, and store both. Do not validate headings. Store a gzip handoff when exactly one gzip opens. A missing gzip continues the cycle. A missing, ambiguous, or unreadable file raises ESCALATED and stops the cycle. No PRD agent, no architecture agent, no comment reply. | `INV2`, R3 | A missing file stops the cycle. A heading does not hand the ticket back. |
| F4 | **Build workflow** | Build job (a) CODE GEN and path gate, (b) DYNAMIC ENV and the `run` block, (c) TEST, (d) CODE REVIEW; publish job; credentials and metrics endpoints | `INV3`–`INV5`, R6, R8, R9 | OA-2, OA-3; grill-me checklist wording; generic app boot |
| F5 | **Merge switch and PR sync** | Merge agent, per-repo rulesets, PR OPEN → MERGED poll, closed-unmerged handling | Switch semantics (`AG1`), OA-4 | Person merges, closes, or force-pushes during review |
| F6 | **Lessons** | Failure signature per stage, fingerprint, closest-three retrieval, dropping | `AG3` | Signature too strict or too loose; who writes a lesson when stages disagree |

---

## Sheet 18 · Glossary

| Term | Meaning |
| --- | --- |
| **Handoff** | The optional gzip on the ticket, stored at claim when exactly one gzip opens. The build still runs when this is empty. The spec file and the architecture file are the copies the build trusts. |
| **Human column / machine state** | ShopUp's ladder versus the run row's ladder (Sheet 04). |
| **CLAIMED** | Run row exists and locks the ticket; ShopUp is not yet In Progress. |
| **DISPATCHED** | Workflow dispatched, no job bound yet. |
| **PUBLISH** | The trusted job is active, after CODE REVIEW passes. |
| **Path gate** | Deterministic script that compares the diff to `Allowed paths`. Runs after CODE GEN (retry-spending) and again in the publish job (authoritative). |
| **Grill-me** | A stage's self-check against a checklist before handing off: proceed, redo, or report a block. Wording is the builder's. |
| **Execution retry** | One failed pass through the build stages. Three per run. |
| **Architecture return** | A handback from the build to ARCHITECTURE. Three per ticket, never reset. Claim does not make one for a heading. The person revises the plan by their own method. The factory does not resume a conversation. |
| **Single flight** | At most one active run per ticket. |
| **Merge switch** | Per-project flag, off by default, set in the registry. Decides PR OPEN versus MERGED. |
| **Lesson** | One paragraph about a past mistake, scoped to one repository. |
| **Failure signature / fingerprint** | Machine-derived string describing a failure; hash of repository, stage, and signature. Defines "the same failure". |
| **Run block** | The registry's instructions for running an application: setup, boot, ready, env, services, checks. |
| **Installation token** | Short-lived GitHub App token minted for one repository. |
| **Bundle** | The `git bundle` artifact carrying the build job's work to the publish job. |
| **Orphan** | An earlier PR for a ticket that is rebuilt; closed by the new run's publish job. |
