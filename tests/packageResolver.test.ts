import assert from "node:assert/strict"
import test from "node:test"
import type { PackageManifest } from "../src/core/manifest.ts"
import {
  resolvePackageGraph
} from "../src/core/packageResolver.ts"
import type {
  PackageRelease
} from "../src/core/packageResolver.ts"

const CHECKSUM = `sha256:${"b".repeat(64)}`
const SOURCE = "registry+https://example.invalid/registry"

function release(
  name: string,
  version: string,
  dependencies: Record<string, string> = {}
): PackageRelease {
  return {
    name,
    version,
    source: SOURCE,
    checksum: CHECKSUM,
    dependencies
  }
}

function manifest(
  dependencies: Record<string, string>
): PackageManifest {
  return {
    schemaVersion: 1,
    name: "my_app",
    version: "0.1.0",
    language: "0.6",
    dependencies
  }
}

test("依赖解析选择满足约束的最高版本并生成传递依赖", () => {
  const result = resolvePackageGraph(
    manifest({ math: "^1.0.0" }),
    [
      release("geometry", "1.2.0"),
      release("geometry", "1.2.5"),
      release("geometry", "2.0.0"),
      release("math", "1.2.0", {
        geometry: "^1.2.0"
      }),
      release("math", "1.3.0", {
        geometry: "^1.2.0"
      }),
      release("math", "2.0.0", {
        geometry: "^2.0.0"
      })
    ],
    "dolang.json"
  )

  assert.equal(result.ok, true)
  if (result.ok) {
    assert.deepEqual(
      result.lockfile.packages.map((entry) => [
        entry.name,
        entry.version
      ]),
      [
        ["geometry", "1.2.5"],
        ["math", "1.3.0"]
      ]
    )
    assert.deepEqual(
      result.lockfile.packages[1].dependencies,
      { geometry: "1.2.5" }
    )
  }
})

test("依赖解析在版本冲突时回溯到可行组合", () => {
  const result = resolvePackageGraph(
    manifest({
      a: "^1.0.0",
      b: "^1.0.0"
    }),
    [
      release("a", "1.1.0", { c: "^2.0.0" }),
      release("a", "1.0.0", { c: "^1.0.0" }),
      release("b", "1.0.0", { c: "^1.0.0" }),
      release("c", "1.0.0"),
      release("c", "2.0.0")
    ],
    "dolang.json"
  )

  assert.equal(result.ok, true)
  if (result.ok) {
    assert.deepEqual(
      result.lockfile.packages.map((entry) => [
        entry.name,
        entry.version
      ]),
      [
        ["a", "1.0.0"],
        ["b", "1.0.0"],
        ["c", "1.0.0"]
      ]
    )
  }
})

test("依赖解析报告无法满足的约束", () => {
  const result = resolvePackageGraph(
    manifest({ math: "^2.0.0" }),
    [release("math", "1.0.0")],
    "dolang.json"
  )

  assert.equal(result.ok, false)
  assert.equal(result.diagnostics[0].code, "E3058")
})

test("依赖解析报告不同依赖方的版本冲突", () => {
  const result = resolvePackageGraph(
    manifest({
      a: "^1.0.0",
      b: "^1.0.0"
    }),
    [
      release("a", "1.0.0", { c: "^1.0.0" }),
      release("b", "1.0.0", { c: "^2.0.0" }),
      release("c", "1.0.0"),
      release("c", "2.0.0")
    ],
    "dolang.json"
  )

  assert.equal(result.ok, false)
  assert.equal(result.diagnostics[0].code, "E3059")
})

test("依赖解析拒绝重复包身份和自依赖", () => {
  const duplicate = resolvePackageGraph(
    manifest({ math: "^1.0.0" }),
    [
      release("math", "1.0.0"),
      release("math", "1.0.0")
    ],
    "dolang.json"
  )
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.diagnostics[0].code, "E3059")

  const selfDependency = resolvePackageGraph(
    manifest({ my_app: "^1.0.0" }),
    [release("my_app", "1.0.0")],
    "dolang.json"
  )
  assert.equal(selfDependency.ok, false)
  assert.equal(selfDependency.diagnostics[0].code, "E3059")
})

test("依赖解析校验可用包元数据与约束", () => {
  const badMetadata = resolvePackageGraph(
    manifest({ math: "^1.0.0" }),
    [
      {
        ...release("math", "1.0.0"),
        checksum: "sha256:bad"
      }
    ],
    "dolang.json"
  )
  assert.equal(badMetadata.ok, false)
  assert.equal(badMetadata.diagnostics[0].code, "E3057")

  const badConstraint = resolvePackageGraph(
    manifest({ math: "^1.0.0" }),
    [
      release("math", "1.0.0", {
        geometry: ">=1.0.0"
      })
    ],
    "dolang.json"
  )
  assert.equal(badConstraint.ok, false)
  assert.equal(badConstraint.diagnostics[0].code, "E3058")
})
