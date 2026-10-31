# Dark Code Factory

One control plane that turns a ShopUp ticket into a GitHub pull request for any project the organization owns. The person develops the PRD and the architecture by whatever method they choose. The factory does not communicate with them during the PRD, the architecture, or Ready to Build. It starts managing the development cycle when the ticket is Ready to Build and carries a spec markdown and an architecture markdown. The spec file's name contains `spec` and not `plan`. The architecture file's name contains `plan` and not `spec`. The match ignores case. Claim does not read headings.

## Language

**Project**:
The link between one ShopUp board and one GitHub repository. It carries the merge switch and the token cap.
_Avoid_: Repo, board (when meaning the pair)

**Ticket**:
A ShopUp task. The person shapes its PRD and architecture by whatever method they choose. At Ready to Build it carries two markdown attachments. The spec file's name contains `spec` and not `plan`. The architecture file's name contains `plan` and not `spec`. The rest of each name may differ, and the match ignores case. The same PRD and architecture may also be in the description. A gzip handoff may be attached. The factory builds the ticket once both files are present and open. A missing file, more than one match for either name, or a file that will not open raises the ticket to ESCALATED and stops the development cycle. Claim does not read headings, and a missing or repeated heading does not send the ticket back to ARCHITECTURE. A missing gzip leaves the cycle running. Its record starts at the first claim and outlives every run.
_Avoid_: Task, issue

**Plan**:
The markdown the person supplies and signs by moving the ticket to Ready to Build. The factory does not write it or discuss it. It arrives as two attachments: the spec file, whose name contains `spec`, and the architecture file, whose name contains `plan`. Claim requires those two files and does not require the headings `PRD`, `Architecture`, `Done when`, or `Allowed paths`. The description may carry the same PRD and architecture.
_Avoid_: Signed plan, gzip

**Handoff**:
The optional gzip attachment on the ticket, copied into Supabase Storage at claim when one gzip is present and opens. A ticket with no gzip has no handoff, and the development cycle still starts. The build reads the spec file and the architecture file either way.
_Avoid_: The plan, the spec file, the architecture file

**Run**:
One attempt to build a ticket, from claim to a terminal state. It owns the execution retries and the token count.
_Avoid_: Build, job (the Actions job is only where a run executes)

**Human column**:
The ShopUp status a person sees: Backlog, PRD, ARCHITECTURE, Ready to Build, In Progress, ESCALATED, PR OPEN, or MERGED. Ready to Build means the work is ready for development. The factory does not converse on PRD, ARCHITECTURE, or Ready to Build.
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
A handback of a ticket from the build to ARCHITECTURE because CODE REVIEW finds the plan cannot be built. Three per ticket, never reset. The person revises the plan by their own method. The factory does not resume a conversation. Claim does not hand a ticket back for a missing or repeated heading. A missing spec file or architecture file escalates the ticket and stops the development cycle.
_Avoid_: Retry, bounce

**Escalation**:
A stop that needs a person: ESCALATED, with the reason recorded as the status-change note. Claim escalates when the spec file or the architecture file is absent, matched more than once, or will not open, and the development cycle stays stopped. A person can re-submit the ticket.

**Merge switch**:
A per-project flag, off by default, that lets the factory merge its own pull request.

**Allowed paths**:
The repository globs a plan permits the change to touch. Enforced by the path gate.

**Path gate**:
The deterministic script that rejects any changed file outside Allowed paths. It runs right after CODE GEN, and again in the publish job, where its verdict is the one that counts.

**Lesson**:
One short paragraph about a past failure on a repository, injected into later runs. At most three per agent.
