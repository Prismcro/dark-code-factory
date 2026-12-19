import { createActions, createDispatchCoordinator, createGitHubApp } from "../src/pilot/actions.ts"
import { createIntake } from "../src/pilot/intake.ts"
import { createPullRecovery } from "../src/pilot/pull-recovery.ts"
import { createOidcVerifier, createRunApi } from "../src/pilot/run-api.ts"
import { createRunStore, createSupabase } from "../src/pilot/run-store.ts"
import { createShopUp } from "../src/pilot/shopup.ts"
import { createSnapshotStorage, createSnapshotter } from "../src/pilot/snapshot.ts"
import { createSweep } from "../src/pilot/sweep.ts"

const notFound = () => new Response(null, { status: 404 })

function dependencies(env) {
  const config = JSON.parse(env.PILOT_CONFIG ?? "{}")
  if (config.enabled !== "true") return null
  for (const key of ["boardId", "workspaceId", "ready", "inProgress", "escalated", "prOpen", "architecture", "actorId"]) {
    if (typeof config[key] !== "string" || !/^[1-9]\d*$/.test(config[key])) throw new Error(`Invalid pilot config: ${key}`)
  }
  if (new Set([config.ready, config.inProgress, config.escalated, config.prOpen, config.architecture]).size !== 5 ||
      config.boardId === "103" || !/^[\w.-]+$/.test(config.owner) ||
      !/^[\w.-]+\/[\w.-]+$/.test(config.factoryRepo) || !config.factoryRepo.startsWith(`${config.owner}/`)) {
    throw new Error("Invalid pilot board or factory config")
  }
  const boundedFetch = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) })
  const shop = createShopUp({
    origin: config.shopUpOrigin ?? "https://tasks.shopup.vip",
    workspaceId: config.workspaceId, token: env.SHOPUP_TOKEN, fetch: boundedFetch,
  })
  const request = createSupabase({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, fetch: boundedFetch })
  const store = createRunStore(request)
  const storage = createSnapshotStorage(request)
  const freeze = createSnapshotter({
    ...storage,
    async saved(lease) { return (await store.getRun(lease.id))?.data.snapshot ?? null },
    reserve: (lease, reservation) => store.reserveSnapshot(lease, reservation),
    complete: (lease, snapshot) => store.advanceOwned(lease, "CLAIMED", "CLAIMED", { snapshot }),
    download: shop.downloadAttachment,
  })
  return { config: { ...config, enabled: true }, shop, store, storage, freeze }
}

export function makeWorker(connect) {
  function runtime(env) {
    if (!connect) return null
    const deps = dependencies(env)
    if (!deps) return null
    const connection = connect(env, deps)
    const intake = createIntake({
      ...deps, base: connection.base, onDispatched: connection.dispatch,
      enqueue: (message) => env.PILOT_QUEUE.send(message),
    })
    return { intake, connection }
  }
  return {
    async fetch(request, env = {}) {
      if (!new URL(request.url).pathname.startsWith("/api/internal/runs/")) return notFound()
      return runtime(env)?.connection.fetch?.(request) ?? notFound()
    },
    async scheduled(_event, env) {
      const current = runtime(env)
      if (!current) return
      const results = await Promise.allSettled([
        current.intake.discoverReady(), current.intake.sweepIntake(), current.connection.sweep?.(),
      ])
      if (results.some((result) => result.status === "rejected")) throw new Error("Pilot scheduled operation requires inspection")
    },
    async queue(batch, env) {
      const current = runtime(env)
      if (!current) return
      for (const message of batch.messages) {
        try {
          if (message.body && typeof message.body === "object") await current.intake.consume(message.body)
          message.ack()
        } catch {
          console.error(JSON.stringify({ event: "pilot_queue_retry", messageId: message.id }))
          message.retry()
        }
      }
    },
  }
}

export function connectPilot(env, deps) {
  const { config, shop, store, storage } = deps
  const { factoryBranch, oidcAudience } = config
  const audience = new URL(oidcAudience)
  if (!factoryBranch || audience.protocol !== "https:" || audience.href !== `${audience.origin}/`) {
    throw new Error("Pilot needs the factory default branch and Worker OIDC origin")
  }
  const settings = { repo: config.factoryRepo, branch: factoryBranch, boardId: config.boardId, appActorId: config.appActorId }
  const github = createGitHubApp({
    id: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY,
    fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }),
  })
  const actions = createActions({ ...settings, github })
  const coordinator = createDispatchCoordinator(settings, store, actions)
  const recovery = createPullRecovery(github, settings.appActorId)
  async function checkTarget(target, repositoryId) {
    if (!Number.isSafeInteger(repositoryId) || repositoryId < 1) throw new Error("Missing pilot repository identity")
    const [targetId, factoryId] = await Promise.all([
      actions.repositoryId(target), actions.repositoryId(settings.repo),
    ])
    if (targetId !== repositoryId || targetId === factoryId) throw new Error("Unregistered pilot repository identity")
  }
  return {
    async base(target, repositoryId) {
      await checkTarget(target, repositoryId)
      return actions.base(target)
    },
    dispatch: coordinator.dispatch,
    fetch: createRunApi({
      settings,
      store,
      identity: createOidcVerifier({ audience: audience.origin }),
      bind: coordinator.bindFirstAttempt,
      async currentLane(intent) {
        return (await shop.findTask(intent.boardId, intent.taskId))?.statusId ?? null
      },
      async mint(target, permissions, repositoryId) {
        await checkTarget(target, repositoryId)
        return github.mint(target, permissions, repositoryId)
      },
      revoke: github.revoke, readSnapshot: storage.get,
      previousPull: store.previousPull, appActorId: settings.appActorId,
    }),
    sweep: createSweep({
      config,
      rows: () => store.staleRuns(config.boardId, new Date(),
        ["DISPATCHED", "CODE_GEN", "DYNAMIC_ENV", "TEST", "HOLDOUT", "CODE_REVIEW", "VERIFY", "PUBLISH"]),
      lease: store.takeLease,
      hold: (row) => store.rpc("pilot_hold_finishing", {
        p_run: row.id, p_fence: row.fence, p_expected: row.state, p_seq: row.data.seq ?? 0,
      }),
      update: (row, next, patch) => store.advanceOwned(row, row.state, next, patch),
      cancel: actions.cancel,
      async actionsStatus(id) { return (await actions.run(id)).status ?? "unknown" },
      async revoke(row) {
        for (const credential of await store.listJobTokens(row.id)) {
          if (Date.parse(credential.expires_at) > Date.now()) await github.revoke(credential.token)
        }
        await store.clearJobTokens(row.id)
      },
      findTask: shop.findTask,
      setStatus: (intent) => shop.setStatus(intent),
      observeTransition: shop.observeTransition,
      findComment: shop.findComment,
      addComment: shop.addComment,
      ...recovery,
      architectureReturns: store.architectureReturns,
      recordArchitectureReturn: (row, category) => store.rpc("pilot_architecture_return", {
        p_run: row.id, p_fence: row.fence, p_category: category,
      }),
    }),
  }
}

export default makeWorker(connectPilot)
