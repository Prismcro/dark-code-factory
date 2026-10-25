# Dark Code Factory control plane

Date: 2026-10-25

Status: awaiting approval

## Intent

The Dark Code Factory is one control plane for every project owned by a single organization. A person and two plan agents shape the work on a ShopUp task-manager ticket. After the person signs the plan, the factory builds it on a throwaway GitHub Actions run, opens a pull request in that project's repository, and stops for a person to merge unless that project has turned the merge agent on.

The factory exists so a coding model can be given structure, memory, checks, and a human signature in the few places judgment beats a test. The model stays stateless. The harness remembers where the ticket is, what was decided, and what previous runs on that repository got wrong.

This repository holds the factory: its Worker, its Actions workflow, and its operational config. Target repositories hold only the product code the factory changes. A run must not require a workflow file, a secret, or any other factory logic inside a target repository.

## Goals

- Turn a ShopUp ticket into a pull request in the repository named by that ticket's board.
- Keep a person in the loop for the PRD and the architecture, and for the merge, unless that repository's merge switch is on.
- Run code generation, a live environment, tests, and a fresh-context review on evidence, with a retry budget of three.
- Remember short lessons per repository so the next run repeats fewer mistakes, without filling the agent's context.
- Leave the board and the GitHub pull request in agreement when a run ends.

## Non-goals

- Hosting more than one organization, or isolating customers from each other.
- A factory user interface. ShopUp is the board and the conversation. GitHub is the code review surface.
- Editing, deploying, or merging any repository other than the one the board name resolves to.
- Choosing or fine-tuning a model. The harness calls Claude. The model id is configuration.
- Replacing ShopUp's existing comment, attachment, and status APIs.

## Anti-goals

- A run that merges while that project's switch is off.
- A run that keeps spending tokens or retries after the cap.
- A lesson index large enough that an agent reads it instead of the ticket.
- Factory policy or workflow files committed into a target repository.
- Two active builds of the same ticket.

## Constraints

- One ShopUp workspace stands for the organization. Intake is the ShopUp HTTP API. ShopUp does not emit a webhook the factory can subscribe to.
- The repository name is the `name` of the board returned by `GET /api/v1/boards/{board}`. The task points at that board with `board_id`. The board's `repo` field is not the routing key.
- The GitHub owner is one factory setting. The repository address is `{owner}/{board name}`.
- Orchestration is a Cloudflare Worker. Run state, plan chunks, and lessons are in Supabase with pgvector. The build executes on GitHub Actions.
- Attachments accept only png, jpg, jpeg, gif, webp, and gz, up to 50 MB. A comment body holds at most 10,000 characters.
- The organization already has a GitHub App that can be installed on the owner's repositories. Each run mints a short-lived installation token for the single target repository.

## Approaches

Two ways to execute a build were considered. Both keep the Worker as the state machine and both keep the long work out of the Worker.

**GitHub Actions, owned by this repository.** The Worker dispatches a workflow that lives here. The workflow clones the target with the installation token, runs the four build stages, and opens the pull request. The merge switch arrives as an environment variable on that workflow. Actions does not publish a URL of its own, so the live environment has to be booted inside the job.

**A Fly Machine per run.** The machine clones the target, serves the branch on a public URL, and is destroyed at the end. GitHub is used only for the credential, the branch, the pull request, and the merge. This matches a public preview URL with less extra machinery, and it adds a second execution platform.

Running both for every ticket was set aside. That is two platforms for one run.

**Chosen: GitHub Actions.** The merge switch the organization asked for is an Actions environment variable, logs and pull requests already live on GitHub, and the factory workflow stays in this repository.

**Call: the live environment is the target application booted inside the Actions job.** The test stage calls that job-local URL. A public tunnel or a preview host is a later upgrade, and only if a test has to be reached from outside the job. The ceiling is a suite that needs a public callback or a third-party webhook. The upgrade is to give the job a tunnel, not to move the run to Fly.

## Actors and trust

The organization owns every project. A project is the link between one ShopUp board and one GitHub repository. People in the organization move the planning columns and, when the switch is off, merge the pull request.

The Worker is the only component that talks to ShopUp, Supabase, and the GitHub API for dispatch. The Actions job receives a short-lived installation token, the merge switch, the run id, and the location of the handoff. It does not hold the ShopUp token beyond what it needs to post the comments and status changes for that run, passed in as job secrets scoped to this factory repository.

## Human board and machine state

ShopUp shows one ladder. The factory stores a second ladder for the same ticket. They match until the build starts.

Human columns, in order:

1. Backlog
2. PRD
3. ARCHITECTURE
4. Ready to Build
5. In Progress
6. One of ESCALATED, PR OPEN, or MERGED

A person moves a ticket from Backlog through Ready to Build. The factory does not advance those columns on its own, except for the return from a build back to ARCHITECTURE described below.

Machine states use the same names through Ready to Build. While the human column is In Progress, the machine state is one of CODE GEN, DYNAMIC ENV, TEST, or CODE REVIEW. The terminal machine state is the same column the person sees: ESCALATED, PR OPEN, or MERGED.

| Outcome | Human column | When |
| --- | --- | --- |
| Plan cannot be built, and a retry remains | ARCHITECTURE | A build stage finds a missing or contradictory decision in the plan |
| Plan cannot be built, and no retry remains | ESCALATED | The same return would be the fourth |
| Build failed and the plan is not the problem | ESCALATED | Tests, review, token cap, or an infra failure exhausted the budget or is not retryable |
| Build succeeded, merge switch off | PR OPEN | Pull request is open and the link is commented on the ticket |
| Build succeeded, merge switch on | MERGED | The merge agent merged the pull request |
| A person merged a PR OPEN pull request | MERGED | GitHub reports the pull request merged |

**Call: MERGED is the board's completing status.** ESCALATED and PR OPEN stay open so the ticket remains on the board. PR OPEN moves to MERGED when a poll sees the pull request merged, including a merge done by a person.

## Planning dialog

PRD and ARCHITECTURE are conversations on the ticket. Both agents live in the factory. ShopUp stores the comments.

While the ticket is in PRD, a new comment from a person gets one reply from the PRD agent. While it is in ARCHITECTURE, a new comment from a person gets one reply from the architecture agent. An agent does not reply to its own comment. Leaving Backlog is the person choosing to start. There is no onboarding column.

The architecture agent writes the signed plan as markdown, gzips it, and attaches it to the ticket before the person moves the ticket to Ready to Build. The markdown is the plan. The dialog is not read again after that.

Required sections in the markdown:

- `PRD` — the behavior the person accepted
- `Architecture` — the shape the person accepted
- `Done when` — the observable check the test stage runs
- `Allowed paths` — the repository paths the change may touch

A missing section is a missing decision. The factory treats it the same as a gap found later: comment the explanation, return the ticket to ARCHITECTURE, and record a lesson.

The task description stays the original ask. The plan does not overwrite it. The gzip is the copy that can exceed the 10,000-character comment cap.

## Claim and build

A scheduled Worker poll lists tickets in Ready to Build. Claiming a ticket is a compare-and-set of its status from Ready to Build to In Progress. A ticket already in In Progress is not claimed again. Two polls cannot start two builds.

On claim, the Worker downloads the gzip. A missing file, a file that will not open, or markdown without the required sections does not dispatch Actions. The ticket returns to ARCHITECTURE with a comment, or to ESCALATED when the retry budget is spent.

The dispatched workflow receives the run id, `owner/name`, the base branch, the merge switch, and the handoff. **Call: the base branch is the repository's default branch**, read from GitHub at dispatch.

Inside the job, in order:

1. CODE GEN reads the handoff and at most three lessons. It edits a new branch. It does not see a prior code-generation transcript.
2. DYNAMIC ENV boots the application from that branch inside the job and publishes a job-local URL.
3. TEST runs the check named by `Done when` against that URL.
4. CODE REVIEW reads the handoff, the diff, and the test output, in a fresh context. It does not read the code agent's transcript. A diff that touches a path outside `Allowed paths` fails review.

Grill-me happens before each of those four hands off to the next. A retry of those four stays on In Progress. The budget for the whole run is three. A return to ARCHITECTURE spends one. The fourth stop sets ESCALATED, comments the reason, and does not dispatch again until a person moves the ticket.

A passed review with the merge switch off opens the pull request, comments the link, and sets PR OPEN. With the switch on, the same job merges only after review has passed, the retry count is within three, and the token cap held, then sets MERGED. A failed merge sets ESCALATED and leaves the pull request open.

## Circuit breakers

- **Retries.** Three per run, shared by build retries and returns to ARCHITECTURE.
- **Tokens.** Each model call reserves against a per-run counter. Crossing the project's token cap stops the run, comments the reason, and sets ESCALATED. **Call: a project with no cap configured uses 200,000 tokens.** The cap is editable per project.
- **Paths.** Paths outside `Allowed paths` fail review and spend a retry. They are not merged.
- **Repository.** The installation token is minted for `owner/name` only. The job clones that repository and no other.
- **Single flight.** One active run row per ticket. Dispatch is refused when a run for that ticket is already in CODE GEN, DYNAMIC ENV, TEST, or CODE REVIEW.

## Compound knowledge

The index exists so a later agent on the same repository avoids a repeat. Any stage may write a lesson when a later run would otherwise repeat the mistake. The record is the repository, the stage, the task id, and one paragraph: what went wrong and what to do instead. Dialogs, diffs, and the plan are not copied into the lesson. Plan chunks are a separate index, embedded from the handoff markdown at claim time, and the code agent reads the handoff itself rather than retrieving it.

An agent is given at most three lessons for its own repository, the three closest to the current ticket. A lesson that was injected and then followed by the same failure is dropped. The comment on the ticket is kept. Dropped lessons are not injected again.

A return to ARCHITECTURE writes the lesson and comments the same explanation for the person. The architecture agent loads the three closest lessons, including that new one, when the dialog resumes.

## State drift

The Worker is the source of truth for the machine state. ShopUp is the source of truth for the human column. GitHub is the source of truth for whether the pull request is merged.

The Worker writes a human column only for transitions it owns: Ready to Build to In Progress, In Progress to ARCHITECTURE, In Progress to ESCALATED, In Progress to PR OPEN, In Progress to MERGED, and PR OPEN to MERGED. A person who moves an In Progress ticket somewhere else cancels the run. The Worker comments that it stopped and does not move the ticket back.

A poll that finds a MERGED pull request while the column is still PR OPEN advances the column. A poll that finds the pull request closed and unmerged leaves PR OPEN and comments once.

## Data the builder will store

Run: id, task id, board id, `owner/name`, machine state, retry count, token count, token cap, merge switch, Actions run id, pull request URL, timestamps.

Plan chunk: repository, task id, section, text, embedding. Replaced for that task whenever a new handoff is claimed.

Lesson: repository, task id, stage, paragraph, embedding, failure fingerprint, dropped-at. The fingerprint is how "the same failure" is recognized. **Call: the fingerprint is a hash of the stage plus the normalized paragraph, and a repeat is the same fingerprint on a later run of the same repository.**

Project: board id, board name, `owner/name`, merge switch, token cap. Created or updated when a board is first claimed. The merge switch defaults to off.

## What this design leaves to the builder

- The Worker cron interval, the GitHub poll interval, and the exact Supabase tables, as long as the transitions and the single-flight rule hold.
- How the job boots the target application and which command `Done when` is allowed to invoke, as long as the tests call the booted URL and the process dies with the job.
- The Claude model id, prompt text, and the grill-me checklist wording, as long as each stage has one job and the reviewer does not receive the code agent's transcript.
- The GitHub App manifest, Worker secrets, and Actions secrets. No secret is written into a target repository.
- Logging and trace ids, as long as a person can go from a ticket comment to the Actions run and the run row.

## Build order

These are the later deep-dives, in the order a builder can ship a thin path:

1. Project registry and board-to-repository routing.
2. Machine state, the human columns, and the claim.
3. PRD and architecture dialogs, and the gzipped handoff.
4. The Actions workflow: code generation, environment, test, review, and the pull request.
5. The merge switch and the PR OPEN to MERGED sync.
6. Plan chunks and lessons.

Each of those is a later design of its own. This document is the parent they have to fit.
