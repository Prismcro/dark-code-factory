import type { createGitHubApp } from "./actions.ts"
import type { DispatchIntent } from "./intake.ts"
import type { PullRecord } from "./sweep.ts"

export function orphanMarker(runId: string): string {
  return `<!-- dcf:orphan:${runId} -->`
}

export function createPullRecovery(github: Pick<ReturnType<typeof createGitHubApp>, "request">, actorId?: string) {
  async function get<T>(repo: string, path: string): Promise<T> {
    const response = await github.request(repo, `/repos/${repo}${path}`, undefined, { pull_requests: "read" })
    if (response.headers.get("Link")?.includes('rel="next"')) throw new Error("Pilot PR evidence is not complete")
    return response.json() as Promise<T>
  }
  return {
    async findPublished(intent: DispatchIntent, headSha: string): Promise<PullRecord | null> {
      const branch = `dcf/${intent.taskId}/${intent.runId}`
      const query = new URLSearchParams({ head: `${intent.repo.split("/")[0]}:${branch}`, base: intent.baseBranch, state: "all" })
      const candidates = await get<Array<{ number: number; html_url: string; state: string;
        head: { sha: string; ref: string; repo?: { full_name?: string } }; base: { ref: string } }>>(intent.repo, `/pulls?${query}`)
      if (!candidates.length) return null
      const pr = candidates[0]
      if (candidates.length !== 1 || pr?.state !== "open" || pr.head.sha !== headSha || pr.head.ref !== branch ||
          pr.head.repo?.full_name !== intent.repo || pr.base.ref !== intent.baseBranch ||
          pr.html_url !== `https://github.com/${intent.repo}/pull/${pr.number}`) {
        throw new Error("Pilot PR recovery found a conflicting outcome")
      }
      return { number: pr.number, url: pr.html_url, headSha: pr.head.sha }
    },
    async restorePrior(intent: DispatchIntent, prior: PullRecord): Promise<"restored" | "untouched" | "needs_operator"> {
      const pr = await get<{ state: string; merged: boolean; head: { sha: string } }>(intent.repo, `/pulls/${prior.number}`)
      if (pr.state === "open" && pr.head.sha === prior.headSha) return "untouched"
      if (pr.merged || pr.head.sha !== prior.headSha || !actorId) return "needs_operator"
      const [comments, events] = await Promise.all([
        get<Array<{ user?: { id: number }; body: string; created_at: string }>>(intent.repo, `/issues/${prior.number}/comments?per_page=100`),
        get<Array<{ actor?: { id: number }; event: string; created_at: string }>>(intent.repo, `/issues/${prior.number}/events?per_page=100`),
      ])
      const marker = comments.find((comment) => String(comment.user?.id) === actorId && comment.body.includes(orphanMarker(intent.runId)))
      const last = events.filter((event) => event.event === "closed" || event.event === "reopened").at(-1)
      if (!marker || last?.event !== "closed" || String(last.actor?.id) !== actorId ||
          Date.parse(last.created_at) < Date.parse(marker.created_at)) return "needs_operator"
      await github.request(intent.repo, `/repos/${intent.repo}/pulls/${prior.number}`, {
        method: "PATCH", body: JSON.stringify({ state: "open" }),
      }, { pull_requests: "write" })
      return "restored"
    },
  }
}
