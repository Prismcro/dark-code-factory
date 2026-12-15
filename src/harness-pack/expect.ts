export type TaskExpect = "pass" | "fail-plausible"

export function evaluateTaskExpectation(
  expect: TaskExpect,
  resolved: boolean,
): "ok" | "fail" {
  if (expect === "pass") return resolved ? "ok" : "fail"
  return resolved ? "fail" : "ok"
}
