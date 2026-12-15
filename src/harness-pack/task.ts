import { readFileSync } from "node:fs"
import type { TaskExpect } from "./expect.ts"

export type TaskMeta = {
  split: "train" | "holdout"
  expect: TaskExpect
}

export function parseTaskToml(text: string): TaskMeta {
  const split = /split\s*=\s*"(train|holdout)"/.exec(text)?.[1]
  const expect = /expect\s*=\s*"(pass|fail-plausible)"/.exec(text)?.[1]
  if (!split || !expect) throw new Error("task.toml missing split or expect")
  return { split, expect: expect as TaskExpect }
}

export function readTaskMeta(taskDir: string): TaskMeta {
  return parseTaskToml(readFileSync(`${taskDir}/task.toml`, "utf8"))
}
