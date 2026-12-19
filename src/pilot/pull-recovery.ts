import { GitHubResponseError } from "./actions.ts"
import type { createGitHubApp } from "./actions.ts"
import type { DispatchIntent } from "./intake.ts"
import type { PullRecord } from "./sweep.ts"

export function orphanMarker(runId: string): string {
  return `<!-- dcf:orphan:${runId} -->`
}

export function createPullRecovery(github: Pick<ReturnType<typeof createGitHubApp>, "request">, actorId?: string) {
  async function get<T>(intent: DispatchIntent, path: string, permissions: { contents?: "read"; pull_requests?: "read" } = { pull_requests: "read" }): Promise<T> {
    const response = await github.request(intent.repo, `/repos/${intent.repo}${path}`, undefined, permissions, intent.repoId)
    if (response.headers.get("Link")?.includes('rel="next"')) throw new Error("Pilot PR evidence is not complete")
    return response.json() as Promise<T>
  }
  type Comment = { user?: { id: number }; body: string; created_at: string }
  const comments = (intent: DispatchIntent, number: number) => get<Comment[]>(intent, `/issues/${number}/comments?per_page=100`)
  const owned = (comment: Comment) => Boolean(actorId) && String(comment.user?.id) === actorId
  const backlink = (runId: string, url: string) => `Replacement PR: ${url}\n\n<!-- dcf:replacement:${runId} -->`
  return {
    async findPublished(intent: DispatchIntent, headSha: string): Promise<PullRecord | null> {
      const branch = `dcf/${intent.taskId}/${intent.runId}`
      const query = new URLSearchParams({ head: `${intent.repo.split("/")[0]}:${branch}`, state: "all" })
      const ref = await get<{ ref: string; object: { sha: string } }>(intent, `/git/ref/heads/${branch}`, { contents: "read" })
        .catch((error: unknown) => {
          if (error instanceof GitHubResponseError && error.status === 404) return null
          throw error
        })
      if (ref && (ref.ref !== `refs/heads/${branch}` || ref.object.sha !== headSha)) {
        throw new Error("Pilot PR recovery found a conflicting ref")
      }
      const candidates = await get<Array<{ number: number; html_url: string; state: string;
        head: { sha: string; ref: string; repo?: { full_name?: string } }; base: { ref: string } }>>(intent, `/pulls?${query}`)
      if (!candidates.length) return null
      const pr = candidates[0]
      if (!ref || candidates.length !== 1 || pr?.state !== "open" || pr.head.sha !== headSha || pr.head.ref !== branch ||
          pr.head.repo?.full_name !== intent.repo || pr.base.ref !== intent.baseBranch ||
          pr.html_url !== `https://github.com/${intent.repo}/pull/${pr.number}`) {
        throw new Error("Pilot PR recovery found a conflicting outcome")
      }
      return { number: pr.number, url: pr.html_url, headSha: pr.head.sha }
    },
    async priorLink(intent: DispatchIntent, prior: PullRecord, replacement: PullRecord): Promise<"linked" | "needed" | "untouched"> {
      if (!actorId) throw new Error("Missing GitHub App actor evidence")
      const thread = await comments(intent, prior.number)
      if (thread.some((comment) => owned(comment) && comment.body === backlink(intent.runId, replacement.url))) return "linked"
      return thread.some((comment) => owned(comment) && comment.body.includes(orphanMarker(intent.runId))) ? "needed" : "untouched"
    },
    async addPriorLink(intent: DispatchIntent, prior: PullRecord, replacement: PullRecord): Promise<void> {
      const response = await github.request(intent.repo, `/repos/${intent.repo}/issues/${prior.number}/comments`, {
        method: "POST", body: JSON.stringify({ body: backlink(intent.runId, replacement.url) }),
      }, { pull_requests: "write" }, intent.repoId)
      const comment = await response.json() as Comment
      if (!owned(comment) || comment.body !== backlink(intent.runId, replacement.url)) {
        throw new Error("GitHub replacement backlink acknowledgement mismatch")
      }
    },
    async restorePrior(intent: DispatchIntent, prior: PullRecord): Promise<"restored" | "untouched" | "needs_operator"> {
      const pr = await get<{ state: string; merged: boolean; head: { sha: string } }>(intent, `/pulls/${prior.number}`)
      if (pr.state === "open" && pr.head.sha === prior.headSha) return "untouched"
      if (pr.merged || pr.head.sha !== prior.headSha || !actorId) return "needs_operator"
      const [thread, events] = await Promise.all([
        comments(intent, prior.number),
        get<Array<{ actor?: { id: number }; event: string; created_at: string }>>(intent, `/issues/${prior.number}/events?per_page=100`),
      ])
      const marker = thread.find((comment) => owned(comment) && comment.body.includes(orphanMarker(intent.runId)))
      const last = events.filter((event) => event.event === "closed" || event.event === "reopened").at(-1)
      if (!marker || last?.event !== "closed" || String(last.actor?.id) !== actorId ||
          Date.parse(last.created_at) < Date.parse(marker.created_at)) return "needs_operator"
      await github.request(intent.repo, `/repos/${intent.repo}/pulls/${prior.number}`, {
        method: "PATCH", body: JSON.stringify({ state: "open" }),
      }, { pull_requests: "write" }, intent.repoId)
      return "restored"
    },
  }
}
