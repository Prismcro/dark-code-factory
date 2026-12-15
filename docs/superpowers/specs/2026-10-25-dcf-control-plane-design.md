# Dark Code Factory control plane

Date: 2026-10-25

Status: approved

Revised: 2026-10-31. The person develops the PRD and the architecture by whatever method they choose. The factory does not communicate with them during the PRD, the architecture, or Ready to Build. It starts managing the development cycle when the ticket reaches Ready to Build. The ticket then carries two markdown attachments: a spec file whose name contains `spec`, and an architecture file whose name contains `plan`. The rest of each name may differ. Claim checks that both files exist and open. It does not read headings, and a missing or repeated heading does not send the ticket back to ARCHITECTURE. The same PRD and architecture may also be in the description. A gzip handoff may be attached. A ticket with no gzip still proceeds. A ticket missing either file, or carrying more than one match for either name, is raised to ESCALATED and the development cycle stops.

## Intent

The Dark Code Factory is one control plane for every project owned by a single organization. A person develops the PRD and the architecture by whatever method they choose, and signs that work by moving the ShopUp ticket to Ready to Build. The factory does not take part in that planning. From Ready to Build, the factory manages the development cycle: it builds the signed plan on a throwaway GitHub Actions run, opens a pull request in that project's repository, and stops for a person to merge unless that project has turned the merge agent on.

The factory exists so a coding model can be given structure, memory, checks, and a human signature in the few places judgment beats a test. The model stays stateless. The harness remembers where the ticket is, what was decided, and what previous runs on that repository got wrong.

This repository holds the factory: its Worker, its Actions workflow, and its operational config. Target repositories hold only the product code the factory changes. A run must not require a workflow file, a secret, or any other factory logic inside a target repository.

## Goals

- **G1.** Turn a ShopUp ticket into a pull request in the repository named by that ticket's board.
- **G2.** Leave the PRD and the architecture to the person, by whatever method they choose. Start managing the ticket at Ready to Build once a spec markdown and an architecture markdown are attached. The spec file's name contains `spec`. The architecture file's name contains `plan`. Keep a person in the loop for the merge, unless that repository's merge switch is on.
- **G3.** Run code generation, a live environment, tests, and a fresh-context review on evidence, with a retry budget of three.
- **G4.** Remember short lessons per repository so the next run repeats fewer mistakes, without filling the agent's context.
- **G5.** Leave the board and the GitHub pull request in agreement when a run ends.

## Non-goals

- **N1.** Hosting more than one organization, or isolating customers from each other.
- **N2.** A factory user interface, and a factory conversation during the PRD, the architecture, or Ready to Build. ShopUp is the board. GitHub is the code review surface. The person develops the PRD and the architecture by whatever method they choose.
- **N3.** Editing, deploying, or merging any repository other than the one the board name resolves to.
- **N4.** Choosing or fine-tuning a model. The harness calls Claude. The model id is configuration.
- **N5.** Replacing ShopUp's existing comment, attachment, and status APIs.

## Anti-goals

- **AG1.** A run that merges while that project's switch is off.
- **AG2.** A run that keeps spending tokens or retries after the cap.
- **AG3.** A lesson index large enough that an agent reads it instead of the ticket.
- **AG4.** Factory policy or workflow files committed into a target repository.
- **AG5.** Two active builds of the same ticket.
- **AG6.** A factory conversation with a person while the ticket is in PRD, ARCHITECTURE, or Ready to Build. A status-change note on a transition the factory owns is a handback or a development-cycle record, not that conversation.

## Constraints

- One ShopUp workspace stands for the organization. Intake is the ShopUp HTTP API. ShopUp does not emit a webhook the factory can subscribe to.
- A project is registered, never discovered. Registration derives the repository from the `name` of the board returned by `GET /api/v1/boards/{board}`, as `{owner}/{board name}`, and pins it to the board id. The task points at its board with `board_id`. The board's `repo` field is not the routing key. At claim time the board's current name is only checked against the pinned repository (see Project registry).
- The GitHub owner is one factory setting.
- Orchestration is a Cloudflare Worker. Run state and lessons are in Supabase with pgvector. The build executes on GitHub Actions.
- Attachments the factory reads are png, jpg, jpeg, gif, webp, gz, and md, up to 50 MB. The spec file and the architecture file are md. The optional handoff is gz. A comment body holds at most 10,000 characters. The ticket description may also carry the PRD and the architecture. Claim still requires the two files. Their names are not fixed: the spec file's name contains `spec` and not `plan`, and the architecture file's name contains `plan` and not `spec`. The match ignores case.
- A GitHub App is created once under the organization with the manifest flow, which needs one browser consent and yields the App id and a private key. It is installed on selected repositories, and repositories can be added to the installation as they move into the organization. Its permissions are repository contents (read/write), pull requests (read/write), metadata (read), and actions (write), which the Worker uses only to dispatch the workflow on this factory repository. It is installed only on this repository and the registered targets. The private key is held only by the Worker. Each run's build job and publish job each receive their own short-lived installation token (one hour at most, and differently scoped; see Actors and trust), for the single target repository.
- Actions inputs are readable in the run UI and API, and Actions secrets are repository-wide, not per run. Nothing secret is passed as a dispatch input, and no per-run secret is stored as a repository-wide Actions secret. A per-run installation token still exists; it is minted on demand over the credentials endpoint (see Run credentials and telemetry), not delivered through dispatch or a secret.

## Approaches

Two ways to execute a build were considered. Both keep the Worker as the state machine and both keep the long work out of the Worker.

**GitHub Actions, owned by this repository.** The Worker dispatches a workflow that lives here. A build job clones the target with a read-only installation token and runs the four build stages. A separate publish job pushes the branch and opens the pull request. The Worker holds the merge switch and does the merge, so the workflow never receives it. Actions does not publish a URL of its own, so the live environment has to be booted inside the job.

**A Fly Machine per run.** The machine clones the target, serves the branch on a public URL, and is destroyed at the end. GitHub is used only for the credential, the branch, the pull request, and the merge. This matches a public preview URL with less extra machinery, and it adds a second execution platform.

Running both for every ticket was set aside. That is two platforms for one run.

**Chosen: GitHub Actions.** Logs and pull requests already live on GitHub, the split between an untrusted build job and a trusted publish job is native to a workflow, and the factory workflow stays in this repository.

**Call: the live environment is the target application booted inside the Actions job.** The test stage calls that job-local URL. A public tunnel or a preview host is a later upgrade, and only if a test has to be reached from outside the job. The ceiling is a suite that needs a public callback or a third-party webhook. The upgrade is to give the job a tunnel, not to move the run to Fly.

## Actors and trust

The organization owns every project. A project is the link between one ShopUp board and one GitHub repository. People in the organization develop the PRD and the architecture, move the planning columns, and, when the switch is off, merge the pull request. The factory does not talk to them on PRD, ARCHITECTURE, or Ready to Build.

The Worker is the only component that talks to ShopUp and Supabase, and the only component that talks to the GitHub API outside the jobs' own clone, push, and test traffic: dispatch, minting and revoking installation tokens, checking and cancelling Actions runs, and merging. The workflow has two jobs with different trust.

- **Build job (untrusted).** It runs the model and the generated code: CODE GEN, DYNAMIC ENV, TEST, and the review model call. It receives the run id, `owner/name`, the base branch, and references to the stored spec file and architecture file as dispatch inputs, plus the gzip handoff path when one was stored. None of them is secret. It holds a read-only installation token for the target repository and the Claude API key, a repository secret. It holds no ShopUp token, no merge switch, and no write access to the target. It leaves the work as a `git bundle` workflow artifact.
- **Publish job (trusted).** It runs only after the build job and executes no generated code. It re-runs the path gate on the exact bundle it will push, pushes the branch, and opens the pull request with a write-scoped installation token. It holds no Claude key and no ShopUp token.

Each job gets its credentials from the Worker by proving its identity with its GitHub OIDC token (see Run credentials and telemetry). The Worker alone writes ShopUp and decides the merge.

**Accepted residual risk.** The build job is untrusted, so a compromised or misled agent can report a false test or review outcome. On a project with the merge switch on, that could merge a bad change, but only within `Allowed paths` of that one repository, and only because the owner turned the merge agent on. The path gate and the repository rulesets below bound the damage. The design does not try to eliminate it.

## Project registry

The registry is an allowlist. The factory builds only tickets on a registered board. A ticket on an unregistered board is ignored.

Each project is one file in this repository, for example `projects/<name>.yaml`, holding `board_id`, `repo`, `merge_switch`, `token_cap`, and a `run` block that tells the build job how to run that application (see Running the target). A CI job syncs these files to Supabase. The same file drives the App's installation on that repository and the repository's default-branch ruleset, where the merge switch decides whether the App is on the bypass list. Changing a project, including turning the merge agent on, is therefore a reviewed change to this repository.

The sync job rejects a file when any of these fail: the board exists, the repository exists, the App is installed on it, the board's name equals the repository name, and the repository is not this factory repository.

**Call: the repository is pinned at registration.** At claim the Worker fetches the board and compares its current name to the pinned repository. A mismatch, for example after a board rename, refuses the build, records the reason as the status-change note, and sets ESCALATED, so a poll cannot record it repeatedly. A rename can never re-route a build. Setting ESCALATED here takes no run row and spends no budget.

Membership of the ShopUp workspace is what authorizes a person to move tickets on a registered board. The factory does not check individuals.

## Running the target

The factory cannot put its own files in a target repository, so the knowledge of how to run each application lives in that project's registry file, in a `run` block:

- `setup`: the toolchain and install commands, run once per job, for example `npm ci`.
- `boot`: the command that starts the application on the branch.
- `ready`: an HTTP path and a timeout. The application counts as up when the path answers successfully within the timeout.
- `env`: environment variables for the booted application. Non-secret values only.
- `services`: backing services the application needs, as Actions service containers, for example `postgres:16`.
- `checks`: the commands that `Done when` is allowed to invoke, for example `npx playwright test`.

The build job runs these from the registry, which is reviewed, and never from the target repository or the model. The model does not choose the boot command. `Done when` must name either an HTTP request against the job-local URL or one of the project's `checks`. A plan whose `Done when` names a command outside `checks` is a missing decision, handled like any other gap in the plan.

**Call: the application must run in the job without real secrets.** The build job holds none, so an application that needs a real third-party credential to boot cannot be built by the factory until it has a test mode. That is the ceiling of this design.

The sync job validates the shape of the `run` block but cannot prove the application boots. The first run is the proof. A boot that never becomes ready spends execution retries like any other DYNAMIC ENV failure. A person changes the `run` block as a reviewed change to the registry file. The factory does not propose that change in a planning conversation.

## Human board and machine state

ShopUp shows one ladder. The factory stores a second ladder for the same ticket. They match until the build starts.

Human columns, in order:

1. Backlog
2. PRD
3. ARCHITECTURE
4. Ready to Build
5. In Progress
6. One of ESCALATED, PR OPEN, or MERGED

A person moves a ticket from Backlog through Ready to Build, and develops the PRD and the architecture by whatever method they choose while it is in those columns. The factory does not communicate with them on PRD, ARCHITECTURE, or Ready to Build, and it does not advance those columns on its own, except for the return from a build back to ARCHITECTURE described below. That return is a handback with a status-change note. It is not a conversation. Ready to Build means the work is ready for development. The factory starts managing the development cycle there: a poll claims the ticket and the build begins. The factory still does not converse on that column.

Machine states use the same names through Ready to Build, with one exception: CLAIMED. The human column still shows Ready to Build while the run row is CLAIMED, since ShopUp is not set to In Progress until the spec file and the architecture file have been read and the row moves to DISPATCHED (see Claim and build). From DISPATCHED onward, while the human column is In Progress, the machine state is one of DISPATCHED, CODE GEN, DYNAMIC ENV, TEST, HOLDOUT, CODE REVIEW, VERIFY, or PUBLISH. The terminal machine state is the same column the person sees: ESCALATED, PR OPEN, or MERGED.

CLAIMED is the run row existing, locking the ticket against a second claim, before ShopUp has been touched. DISPATCHED is the workflow dispatched with the job not yet started. VERIFY is the read-only authoritative holdout job after a successful build. PUBLISH is the trusted job described under Actors and trust, after VERIFY passes and before the run reaches PR OPEN or MERGED.

| Outcome | Human column | When |
| --- | --- | --- |
| The spec file or the architecture file is absent, matched more than once, or will not open | ESCALATED | Claim stops the development cycle and leaves the architecture-return budget unchanged. The status-change note names the missing file. A ticket with no gzip handoff stays on the development cycle. A missing or repeated heading is not this row, and it is not a return to ARCHITECTURE. |
| Plan cannot be built, and a retry remains | ARCHITECTURE | CODE REVIEW finds a missing or contradictory decision. Claim does not return a ticket to ARCHITECTURE. No other build stage may return a ticket to ARCHITECTURE; it can only fail into an execution retry. The return carries a category from the fixed enum (see Compound knowledge). The person revises the plan by their own method. The factory does not reply on ARCHITECTURE. |
| Plan cannot be built, and no retry remains | ESCALATED | The same return would be the fourth. **This is intended, not a gap:** three returns to ARCHITECTURE means the ticket itself needs rethinking, not another round. There is no counter reset for this budget; a person starts a new ticket instead. |
| Build failed and the plan is not the problem | ESCALATED | Tests, review, token cap, or an infra failure exhausted the budget or is not retryable |
| Build succeeded, merge switch off | PR OPEN | Pull request is open and the link is commented on the ticket |
| Build succeeded, merge switch on | MERGED | The merge agent merged the pull request |
| A person merged a PR OPEN pull request | MERGED | GitHub reports the pull request merged |

**Call: MERGED is the board's completing status.** ESCALATED and PR OPEN stay open so the ticket remains on the board. PR OPEN moves to MERGED when a poll sees the pull request merged, including a merge done by a person.

## The plan

The person owns the PRD and the architecture. The factory does not communicate with them on PRD, ARCHITECTURE, or Ready to Build. There is no PRD agent and no architecture agent. The person develops the PRD and the architecture by whatever method they choose. This control plane does not provide that method and does not require one. The factory does not poll those columns for comments and does not reply.

Leaving Backlog is the person choosing to start. There is no onboarding column. Ready to Build means the work is ready for development. Moving the ticket there signs the plan. The development cycle, the first work the factory manages, starts when claim finds the spec file and the architecture file. The factory still does not converse on that column.

The plan is markdown the person supplies. The factory does not write it. It arrives as two markdown attachments. The spec file is the attachment whose name contains `spec` and not `plan`. The architecture file is the attachment whose name contains `plan` and not `spec`. The rest of each name may differ (`feature-spec.md`, `checkout-plan.md`), and the match ignores case. The person may also put the same PRD and architecture in the ticket description. The description is an extra copy. Claim requires the two files. It does not require the headings `PRD`, `Architecture`, `Done when`, or `Allowed paths`.

| Role | Attachment | Claim |
| --- | --- | --- |
| Spec | One `.md` whose name contains `spec` and not `plan` | Present, the only match, and it opens |
| Architecture | One `.md` whose name contains `plan` and not `spec` | Present, the only match, and it opens |

**Call: the spec file and the architecture file are the copies the build trusts.** At claim, and only then, the Worker reads both attachments and stores each file in Supabase Storage, keyed by task id and version. It does not read headings. A missing or repeated heading does not send the ticket back to ARCHITECTURE. The method that produced the files is not read again. The factory posts no reply about the plan. A comment holds at most 10,000 characters, so the files are attachments.

**Call: a gzip handoff is optional.** When the ticket has exactly one gzip attachment and that file opens, the Worker stores it beside the spec file and the architecture file. A ticket with no gzip still enters the development cycle, and the run stores no handoff. A gzip that will not open, or more than one gzip, is left unstored, and the ticket stays on the development cycle.

A missing spec file, a missing architecture file, more than one match for either name, or either file failing to open stops the development cycle. The Worker deletes the claim row, records the missing file in the status-change note, and sets ESCALATED. It spends no architecture return and does not dispatch. The person attaches the file and moves the ticket back to Ready to Build. A heading inside either file is not this stop.

**Call: a status-change explanation is the note on the status call, not a separate comment.** Where this document says the Worker records the reason for a transition it owns, that is the required `note` the status-change call posts, not an additional comment. A caller never sends both for the same transition. Factory writes to ShopUp use one dedicated factory account. The note records a development-cycle transition or a handback. It is not a planning conversation, and the factory does not wait for a reply on PRD, ARCHITECTURE, or Ready to Build.

## Claim and build

A scheduled Worker poll lists tickets in Ready to Build. ShopUp has no conditional update, so the compare-and-set happens in Supabase, not on the ShopUp status. Claiming a ticket is an insert of a run row under a unique constraint on `task_id` for any row in an active state (CLAIMED through PUBLISH). The insert is the lock: a second poll's insert for the same ticket fails and that poll moves on, so two polls cannot start two builds.

After the insert succeeds, the Worker re-fetches the task to confirm it is still in Ready to Build, since a person may have moved it since the poll listed it. If it has moved, the Worker deletes the row and does nothing further.

Otherwise it reads the spec file and the architecture file. If either attachment is absent, matched more than once, or will not open, it does not dispatch Actions: the row is deleted, the status-change note names the missing file, and the ticket is set to ESCALATED. That stop spends no architecture return. A missing gzip continues toward dispatch. Claim does not inspect headings. Once both files are the only match for their name and both open, the Worker stores them, stores a gzip handoff when exactly one gzip opens, sets ShopUp to In Progress, moves the row to DISPATCHED, and dispatches the workflow. A missing or repeated heading does not return the ticket to ARCHITECTURE and does not escalate it.

**Crash recovery.** This is the pre-build half of the same sweep the Liveness breaker runs (see Circuit breakers), covering CLAIMED and DISPATCHED specifically. For a stuck CLAIMED row it repeats the re-fetch, the spec file and architecture file read, and the advance above. For a stuck DISPATCHED row it checks whether a job ever bound to it (see Run credentials and telemetry); if not, it dispatches again. A duplicate dispatch is harmless: the first job to call the credentials endpoint binds its Actions `run_id` to the row, and any other job's calls for that run id are rejected, so at most one job's work counts. A row the Worker cannot advance past the threshold (for example, ShopUp unreachable) is deleted, freeing the ticket to be claimed on a later poll.

The dispatched workflow receives the run id, `owner/name`, the base branch, and references to the stored spec file and architecture file (storage paths, not content, because dispatch inputs have a size cap). When a gzip handoff was stored, the dispatch also carries that path. An empty handoff path is a valid dispatch. **Call: the base branch is the repository's default branch**, read from GitHub at dispatch.

Inside the build job, in order:

1. CODE GEN reads the stored spec file, the stored architecture file, the gzip handoff when one was stored, and at most three lessons. It edits a new branch. It does not see a prior code-generation transcript, only the specific failure that caused this attempt (see Retries below). The branch name is deterministic: `dcf/<task_id>/<run_id>`, so a retry inside the same run keeps editing the same branch and a later run on the same ticket never collides with it.
2. The **path gate** runs immediately after CODE GEN, before anything is booted. It is a deterministic script, not a model call. It lists `git diff --name-only --no-renames origin/<base>...HEAD`, matches every file against the globs parsed from the architecture file's `Allowed paths`, and exits non-zero on the first file that matches none. A failure spends an execution retry, sends that file list back to CODE GEN as the failure context, and skips DYNAMIC ENV, TEST, and CODE REVIEW entirely for this attempt, so out-of-scope code is never booted or executed. An empty or unparseable `Allowed paths` fails closed. The path gate is a check, not a machine state, and it is not the enforcer of record; the publish-job re-check below is.
3. DYNAMIC ENV runs the project's `setup`, starts its `services`, boots the application from that branch with the project's `boot` and `env`, waits for `ready`, and publishes a job-local URL.
4. TEST runs the check named by `Done when` against that URL, using only the project's `checks` or an HTTP request.
5. HOLDOUT (build job, retry signal only): runs optional holdout acceptance from Worker storage that CODE GEN never received. Failure spends an execution retry and returns to CODE GEN with failure names and error output only. Details: [2026-12-15-qa-no-regression-leverage-design.md](2026-12-15-qa-no-regression-leverage-design.md).
6. CODE REVIEW: the review agent reads the stored spec file, the stored architecture file (with `Holdout when` already stripped for CODE GEN; review may see holdout pass/fail summary), the gzip handoff when one was stored, the diff, and the test output, in a fresh context. It does not read the code agent's transcript, and it does not re-check `Allowed paths`; the path gate already did.

**Verify job (authoritative holdout).** After the build job succeeds, a separate read-only **verify** job receives the same bundle publish will push, may boot the target, and re-runs HOLDOUT. It holds no write-scoped installation token and no Claude key. Failure sets ESCALATED and spends no execution retry. Success unblocks publish. Publish still executes no generated code: path gate, push, open PR only. This three-job ladder (build → verify → publish) is the approved amendment from the QA leverage design; on every other conflict this parent document wins.

**Grill-me** is a self-check the acting agent runs against a checklist before it hands its stage off to the next: it reviews its own output and either proceeds, redoes its own work without ending the stage, or reports a block it cannot resolve itself. A block it cannot resolve is treated as that stage's failure for retry-budget purposes; the checklist wording is left to the builder.

A retry of the build stages stays on In Progress. Two separate budgets apply:

- **Execution retries.** Three per build loop, spent by CODE GEN, the path gate, DYNAMIC ENV, TEST, HOLDOUT (build), or CODE REVIEW failures. Verify HOLDOUT failures do not spend this budget. It lives on the run, so each new claim from Ready to Build starts a new run at zero.
- **Architecture returns.** Three per ticket, never reset. It lives on the ticket record, not the run. Each return to ARCHITECTURE spends one.

**Retries.** A retry stays inside the same job and run; it does not re-dispatch, since the Actions `run_id` is already bound to the row. On a DYNAMIC ENV, TEST, HOLDOUT (build), or CODE REVIEW failure, the job returns to CODE GEN carrying that stage's failure output (the boot error, the test output, holdout failure names and error text, or the review agent's rejection) as the next attempt's only prior-failure context; it does not carry a transcript of either agent's reasoning, and it does not carry holdout source. On a path gate failure the context is the offending file list. On CODE GEN's own failure the context is its own error.

Exhausting execution retries sets ESCALATED. A fourth return to ARCHITECTURE sets ESCALATED (confirmed intended above). Either way the Worker records the reason as the status-change note and does not dispatch again until a person moves the ticket. Moving an ESCALATED ticket to Ready to Build resets execution retries only.

A passed build job hands its bundle to the **verify** job. Verify re-runs HOLDOUT (authoritative). Verify failure sets ESCALATED and spends no execution retry. Verify success is what allows the Worker to set the row to PUBLISH and start the publish job. The publish job re-runs the path gate on the bundle, pushes the branch, opens the pull request, and reports the pull request URL and head commit sha to the Worker. It does not boot the app or run holdout. A path gate failure in the publish job means the build job's own gate was bypassed or lied. It sets ESCALATED and does not spend a retry.

**Orphans.** If a ticket is rebuilt after an earlier run already opened a pull request for it (for example, a person moved a PR OPEN ticket back to ARCHITECTURE and it was later re-signed), the new run's publish job closes that earlier pull request with a comment pointing at the new one before opening the new one. Moving a PR OPEN or terminal ticket to a column other than toward a merge does not cancel anything, because no run is active to cancel; the Worker keeps polling GitHub for a merge on that pull request regardless of where the card sits, and does not fight the person's move.

The Worker then acts. With the merge switch off, it comments the link and sets PR OPEN. With the switch on, it merges only after review has passed, the execution retry count is within three, and the token cap held, then sets MERGED. The Worker reads the switch from the project at that moment, so turning it off mid-run wins. The merge passes the reported head commit sha, so only the reviewed commit can be merged. A failed merge sets ESCALATED and leaves the pull request open.

Each target repository gets a ruleset on its default branch, managed as code: pull requests required, one approving review, and the App not on the bypass list. A project with the merge switch on adds the App to the bypass list. GitHub then enforces the switch as well as the Worker.

## Circuit breakers

- **INV1. Execution retries.** Three per build loop, reset when a person re-submits the ticket to Ready to Build.
- **INV2. Architecture returns.** Three per ticket, never reset. Prevents an endless handback to ARCHITECTURE. The factory does not resume a planning conversation on that return.
- **INV3. Tokens.** The job reports cumulative token use to the Worker after each model call or major agent step. "Tokens" is the combined input and output token count the model API reports for that call; a builder confirms whether cached-read tokens are included once the model id is chosen. The Worker adds it to the run's counter in Supabase. Crossing the project's token cap stops the run, cancels the Actions run, records the reason as the status-change note, and sets ESCALATED. The job also checks its own running total against the cap it was dispatched with, so a lost report does not remove the limit. **Call: a project with no cap configured uses 200,000 tokens.** The cap is editable per project. **Deferred upgrade:** the build job holds the Claude key and reports its own totals, so a compromised job could under-report. A later change can route model calls through a gateway in the Worker, which counts tokens itself and removes the key from the job. It is not part of the first build.
- **INV4. Paths.** The path gate script, not a model, rejects paths outside `Allowed paths`. It runs right after CODE GEN in the build job, where a rejection spends an execution retry and skips the remaining build stages, and again in the publish job on the bundle that will be pushed, which is the authoritative check. Those paths are not merged. The gate lists changes with `--no-renames`, so a file moved out of a disallowed path is still caught.
- **INV5. Repository.** Every installation token is minted for `owner/name` only. The build job's token is read-only. The write token goes only to the publish job. The installation never has the `workflows` or `administration` permissions. The jobs clone that repository and no other.
- **INV6. Single flight.** One active run row per ticket, enforced by a unique constraint in Supabase at insert time, not by the ShopUp status. A run for that ticket already in CLAIMED, DISPATCHED, CODE GEN, DYNAMIC ENV, TEST, HOLDOUT, CODE REVIEW, VERIFY, or PUBLISH blocks a second claim.
- **INV7. Liveness.** The same poll that lists tickets also sweeps run rows in an active job state (DISPATCHED through PUBLISH) whose `last_heartbeat_at` is older than a factory-wide timeout. The CLAIMED/DISPATCHED half of this sweep is described as crash recovery under Claim and build; this is its continuation for the states after a job has actually started. For each, it checks the Actions run's status by the Actions run id stored on the row. A run Actions reports as finished, with the row still not terminal, is a job that died without reporting. A run Actions still reports as going is a hung job; the Worker cancels it. Either way the Worker sets ESCALATED directly, without spending an execution retry, and records the reason as the status-change note. **Call: an infra failure is not retryable**, because the job's state at the point it stopped is unknown, so resuming it is not safe. The timeout must exceed the slowest real DYNAMIC ENV boot plus TEST run; its exact value is left to the builder, but the sweep itself is required, not optional.

## Run credentials and telemetry

The job authenticates to the Worker with its GitHub OIDC token. The workflow declares `permissions: id-token: write`. For each call the job requests a fresh OIDC token with the Worker's URL as the audience and sends it as the bearer. The Worker verifies every such call: the signature against GitHub's published keys, the issuer, the audience, and the expiry. It also checks that `repository` is this factory repository and that `job_workflow_ref` is the factory workflow on the default branch, so a branch that edits the workflow cannot obtain credentials.

The Worker binds a job to its run row. It generates the run id at dispatch and passes it as an input. On the first call it requires a run row in the dispatched state and records the token's Actions `run_id` on that row. Every later call must carry the same `run_id`, and a token for any other run is rejected. Implementation note: if the dispatch API returns the Actions run id directly, the Worker binds at dispatch instead.

Two endpoints serve the job:

- `POST /api/internal/runs/{id}/credentials` mints an installation token with the App private key, limited to `repositories: [name]`, and returns it. The permissions depend on the caller. The build job gets `contents: read`. The publish job gets `contents: write` and `pull_requests: write`, and only once the run row is in the PUBLISH state, which the Worker sets after CODE REVIEW passes. The Worker tells the two apart from the OIDC `job_workflow_ref`, with each job in its own reusable workflow, or from the `environment` claim. A builder verifies which of these GitHub supports on the organization's plan. The job calls it again if it needs a token past its one-hour life. The Worker revokes the installation token when the run reaches a terminal state.
- `POST /api/internal/runs/{id}/metrics` carries the stage, the cumulative token count, and the stage outcome. It accepts only a cumulative count at or above the stored one, so a replayed or reordered report cannot lower the counter. Every accepted call also stamps `last_heartbeat_at` on the run row, which is the signal the liveness sweep below reads. It writes Supabase only. It does not talk to ShopUp.

**Call: the build job's final report is synchronous.** The build job exits only after the Worker has acknowledged its final metrics call and advanced the row so verify can start. Verify's successful final report is what sets the row to PUBLISH. The publish job starts after verify succeeds, so its first credentials call finds the row in PUBLISH. If it does not, for example because an ack was lost, the publish job retries with backoff until the row reaches PUBLISH or a deadline passes. Past the deadline the liveness sweep escalates the run.

No per-run secret exists. The only long-lived secrets are the App private key and the other Worker secrets, and the job never sees the private key.

## Compound knowledge

The index exists so a later agent on the same repository avoids a repeat. Any stage may write a lesson when a later run would otherwise repeat the mistake. The record is the repository, the stage, the task id, a one-paragraph explanation for people, and a **failure signature**: a short, deterministic, machine-derived string, not model-written free text. Dialogs, diffs, and the plan are not copied into the lesson.

**Call: the failure signature, not the paragraph, is what "the same failure" means.** A free-text paragraph is written fresh by the model each time, so hashing it would almost never match a repeat. The signature is produced by the stage that failed, the same way across runs: for TEST, the failing check's name plus its error output with volatile substrings (timestamps, paths, generated ids) stripped; for the path gate, the sorted list of offending paths; for DYNAMIC ENV, the boot command's non-zero exit text, similarly stripped; for CODE REVIEW or ARCHITECTURE returns, a short category the agent selects from a fixed enum (for example `missing-done-when`, `missing-allowed-paths`, `contradictory-architecture`) rather than free text. The fingerprint is a hash of the repository, the stage, and the normalized signature. A repeat is the same fingerprint on a later run of the same repository. A lesson that was injected and then followed by a later run with the same fingerprint is dropped; its paragraph stays visible as the kept ticket comment, but it is not injected again.

An agent is given at most three lessons for its own repository, the three closest to the current ticket by embedding.

A return to ARCHITECTURE writes the lesson and records the same explanation as the status-change note. The factory does not resume a dialog. The person revises the plan by their own method. A later run's CODE GEN may be given that lesson.

## State drift

The Worker is the source of truth for the machine state. ShopUp is the source of truth for the human column. GitHub is the source of truth for whether the pull request is merged.

The Worker writes a human column only for transitions it owns: Ready to Build to In Progress, Ready to Build to ESCALATED (a missing, ambiguous, or unreadable spec file or architecture file, or a board-name mismatch, before ShopUp is ever set to In Progress), In Progress to ARCHITECTURE, In Progress to ESCALATED, In Progress to PR OPEN, In Progress to MERGED, and PR OPEN to MERGED. It does not write Ready to Build to ARCHITECTURE for a heading. It does not write PRD, and it does not converse on PRD, ARCHITECTURE, or Ready to Build. A person who moves an In Progress ticket somewhere else cancels the run. The Worker records that it stopped as the status-change note and does not move the ticket back. **Call: the Worker tells a person's move from its own by recording on the run row the human column it last wrote or expects.** Any observed column that differs from it is a person's move; the column alone is never the evidence, since the Worker also moves In Progress tickets.

A poll that finds a MERGED pull request while the column is still PR OPEN advances the column. A poll that finds the pull request closed and unmerged leaves PR OPEN and comments once. A person moving a PR OPEN or terminal ticket elsewhere is not tracked (see Orphans under Claim and build); the poll keeps checking GitHub for that ticket's pull request regardless of the card's column.

## Data the builder will store

Ticket record: task id, board id, architecture return count, current plan version, spec file storage path, architecture file storage path, and the gzip handoff storage path when one was stored. One per ticket for its whole life. It exists from the first claim. The factory keeps no comment cursor, because it does not reply on PRD, ARCHITECTURE, or Ready to Build.

Run: id, task id, board id, `owner/name`, machine state, expected human column (the column the Worker last wrote), execution retry count, spec file storage path, architecture file storage path, gzip handoff storage path (each copied from the ticket record at claim; the handoff path is empty when no gzip was stored), token count, token cap, Actions run id, pull request URL, head commit sha, `last_heartbeat_at`, timestamps. The merge switch is read from the project when the Worker decides the merge, not copied onto the run.

Lesson: repository, task id, stage, paragraph, failure signature, embedding (of the paragraph, for the closest-three retrieval), failure fingerprint, dropped-at. See Compound knowledge for how the signature and fingerprint are produced.

Project: board id, board name at registration, `owner/name`, merge switch, token cap, and the `run` block (setup, boot, ready, env, services, checks). It is created only by the registry sync, never by a poll or a claim. The merge switch defaults to off.

## What this design leaves to the builder

- The Worker cron interval, the GitHub poll interval, and the exact Supabase tables, as long as the transitions and the single-flight rule hold. **Note for the builder:** a single cron invocation looping serially over every Ready to Build ticket risks Cloudflare Workers' per-request CPU and subrequest limits as the ticket count grows. Fan work out per ticket (Queues or a Durable Object per ticket are both reasonable) rather than one big serial loop in one request; this document does not mandate which. The poll does not walk PRD or ARCHITECTURE comments.
- How the job implements the `run` block, as long as the tests call the booted URL, the processes and service containers die with the job, and no command comes from the model or the target repository.
- The Claude model id, prompt text, and the grill-me checklist wording, as long as each stage has one job and the reviewer does not receive the code agent's transcript.
- The GitHub App manifest, Worker secrets, and Actions secrets. No secret is written into a target repository.
- Logging and trace ids, as long as a person can go from a ticket comment to the Actions run and the run row.

## Open assumptions

These are stated, not yet verified against the live APIs. A builder confirms each before relying on it:

- The dispatch API's response for `workflow_dispatch` may or may not return the triggered run's Actions `run_id` directly; this decides whether the Worker binds a job to its run row at dispatch or on the job's first credentials call.
- Whether GitHub OIDC claims can distinguish the build job from the publish job on the organization's plan: either `job_workflow_ref` with each job in its own reusable workflow, or the `environment` claim with GitHub Environments.
- Repository rulesets support excluding one App from required-review enforcement via a bypass list, on the plan this organization uses.

## Build order

These are the later deep-dives, in the order a builder can ship a thin path:

0. Bootstrap, done once. Create the GitHub App from a committed manifest and install it on the factory repository. Seed the App id and private key and the ShopUp token as Worker secrets, and a dedicated Claude API key with a spend limit as a repository secret, all from outside the repository. Create the Supabase project with pgvector. Everything after this step is infrastructure as code: Worker config and cron, workflow, schema migrations, and the App's repository membership.
1. Project registry: the project files, the sync job and its validation, and the claim-time board-name check. Also the claim file rule: one markdown attachment whose name contains `spec` and not `plan`, and one whose name contains `plan` and not `spec`. Claim does not validate headings.
2. Machine state, the human columns, and the claim, including crash recovery and the liveness sweep.
3. Intake at claim: match the spec file and the architecture file by name, and store both. Do not validate headings. Store a gzip handoff when exactly one gzip opens. A missing gzip continues the cycle. A missing, ambiguous, or unreadable spec file or architecture file raises the ticket to ESCALATED and stops the cycle. No PRD agent, no architecture agent, and no comment reply.
4. The Actions workflow, as four sub-steps: (a) CODE GEN and the path gate; (b) DYNAMIC ENV and the `run` block; (c) TEST against the booted URL; (d) CODE REVIEW, the publish job, and opening the pull request.
5. The merge switch, the Worker-side merge, the per-repository rulesets, and the PR OPEN to MERGED sync.
6. Lessons: the failure signature per stage, the fingerprint, and the closest-three retrieval.

Each of those is a later design of its own. This document is the parent they have to fit.
