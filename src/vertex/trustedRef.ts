import { loadVertexEnvironments } from "./inventory.ts"

export function isTrustedRef(ref: string): boolean {
  const prefixes = loadVertexEnvironments().trusted_ref_prefixes
  return prefixes.some((p) => ref.startsWith(p)) || ref === "refs/heads/main"
}