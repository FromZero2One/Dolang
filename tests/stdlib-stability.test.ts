import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import {
  listStandardLibraryModules
} from "../src/core/stdlib.ts"

const STABILITY_LEVELS = new Set([
  "experimental",
  "stable",
  "deprecated"
])

test("标准库模块稳定级别取值合法且覆盖当前模块", () => {
  const modules = listStandardLibraryModules()
  assert.equal(modules.length, 8)
  for (const module of modules) {
    assert.ok(
      STABILITY_LEVELS.has(module.stability),
      module.path
    )
  }
  assert.deepEqual(
    modules.map((module) => module.path).sort(),
    [
      "std.collections",
      "std.env",
      "std.fs",
      "std.io",
      "std.math",
      "std.resource",
      "std.string",
      "std.time"
    ]
  )
})

test("docs/spec.md 稳定级别表与代码元数据一致", () => {
  const spec = readFileSync(
    join(process.cwd(), "docs", "spec.md"),
    "utf8"
  )
  const documented = new Map<string, string>()
  const pattern =
    /^\| `(std\.[a-z.]+)` \| `(experimental|stable|deprecated)` \|/gm
  let match: RegExpExecArray | null
  while ((match = pattern.exec(spec)) !== null) {
    documented.set(match[1], match[2])
  }

  for (const module of listStandardLibraryModules()) {
    assert.equal(
      documented.get(module.path),
      module.stability,
      module.path
    )
  }
})
