import type { VertexModelRecord } from "./inventory.ts"

export type ModelValidationFailure =
  | { kind: "unknown-model"; name: string }
  | { kind: "unsupported-route"; name: string; publisher: string }
  | { kind: "entitlement"; name: string; detail: string }
  | { kind: "transient"; name: string; detail: string }

export type ModelRouteLookup = (
  model: VertexModelRecord,
) => Promise<{ ok: true } | { ok: false; kind: "unsupported-route" | "entitlement" | "transient"; detail: string }>

export function changedModelNames(
  previous: VertexModelRecord[],
  current: VertexModelRecord[],
): string[] {
  const prev = new Map(previous.map((m) => [m.name, m]))
  const changed: string[] = []
  for (const m of current) {
    const old = prev.get(m.name)
    if (!old) {
      changed.push(m.name)
      continue
    }
    if (JSON.stringify(old) !== JSON.stringify(m)) changed.push(m.name)
  }
  return changed
}

export async function validateChangedModels(
  previous: VertexModelRecord[],
  current: VertexModelRecord[],
  lookup: ModelRouteLookup,
): Promise<ModelValidationFailure[]> {
  const byName = new Map(current.map((m) => [m.name, m]))
  const failures: ModelValidationFailure[] = []
  for (const name of changedModelNames(previous, current)) {
    const model = byName.get(name)
    if (!model) {
      failures.push({ kind: "unknown-model", name })
      continue
    }
    const res = await lookup(model)
    if (!res.ok) {
      if (res.kind === "unsupported-route") {
        failures.push({ kind: "unsupported-route", name, publisher: model.publisher })
      } else if (res.kind === "entitlement") {
        failures.push({ kind: "entitlement", name, detail: res.detail })
      } else {
        failures.push({ kind: "transient", name, detail: res.detail })
      }
    }
  }
  return failures
}

export function isPolicyDenialEvidence(
  status: number,
  body: string,
  entitlementMarker: string,
): boolean {
  if (status === 403 && body.includes(entitlementMarker)) return false
  if (status === 403 && body.toLowerCase().includes("permission denied")) return false
  return status === 403 && body.toLowerCase().includes("policy")
}