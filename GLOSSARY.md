# Dark Code Factory

One control plane that turns a ShopUp ticket into a GitHub pull request for any project the organization owns.

## Language

**Project**:
The link between one ShopUp board and one GitHub repository. It carries the merge switch and the token cap.
_Avoid_: Repo, board (when meaning the pair)

**Ticket**:
A ShopUp task, the unit of work a person shapes and the factory builds. Its record outlives every run.
_Avoid_: Task, issue

**Plan**:
The markdown a person signs by moving the ticket to Ready to Build. It holds the PRD, Architecture, Done when, and Allowed paths.
_Avoid_: Signed plan, spec

**Handoff**:
The plan as stored and delivered to a run, compressed in Supabase Storage.
_Avoid_: Gzip, attachment, payload

**Run**:
One attempt to build a ticket, from claim to a terminal state. It owns the execution retries and the token count.
_Avoid_: Build, job (the Actions job is only where a run executes)

**Human column**:
The ShopUp status a person sees: Backlog, PRD, ARCHITECTURE, Ready to Build, In Progress, ESCALATED, PR OPEN, or MERGED.
_Avoid_: Status, stage

**Machine state**:
The Worker's own state for a run. It is CLAIMED while the column still shows Ready to Build, then DISPATCHED, CODE GEN, DYNAMIC ENV, TEST, CODE REVIEW, or PUBLISH while the column is In Progress.
_Avoid_: Stage, status

**Claim**:
Inserting the run row for a ticket in Ready to Build. The insert is the lock, so only one can win per ticket. The column stays Ready to Build until the run is dispatched.

**Build job**:
The untrusted Actions job that runs the model and the generated code and leaves a bundle. Holds no write access to the project's repository.

**Publish job**:
The trusted Actions job that re-checks the path gate, pushes the branch, and opens the pull request. Runs no generated code.

**Execution retry**:
A repeat of the build stages after a failure. Three per run.
_Avoid_: Retry (unqualified)

**Architecture return**:
A send-back of a ticket from a build to ARCHITECTURE because the plan is wrong. Three per ticket, never reset.
_Avoid_: Retry, bounce

**Escalation**:
A stop that needs a person: ESCALATED, with the reason recorded as the status-change note. A person can re-submit the ticket.

**Merge switch**:
A per-project flag, off by default, that lets the factory merge its own pull request.

**Allowed paths**:
The repository globs a plan permits the change to touch. Enforced by the path gate.

**Path gate**:
The deterministic script that rejects any changed file outside Allowed paths. It runs right after CODE GEN, and again in the publish job, where its verdict is the one that counts.

**Lesson**:
One short paragraph about a past failure on a repository, injected into later runs. At most three per agent.
