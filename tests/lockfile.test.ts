import assert from "node:assert/strict"
import test from "node:test"
import {
  formatLockfile,
  parseLockfile,
  validateLockfileAgainstManifest
} from "../src/core/lockfile.ts"
import type {
  LockedPackage,
  PackageLockfile
} from "../src/core/lockfile.ts"
import type { PackageManifest } from "../src/core/manifest.ts"

const CHECKSUM = `sha256:${"a".repeat(64)}`
const SOURCE = "registry+https://example.invalid/registry"

function packageEntry(
  name: string,
  version: string,
  dependencies: Record<string, string> = {}
): LockedPackage {
  return {
    name,
    version,
    source: SOURCE,
    checksum: CHECKSUM,
    dependencies
  }
}

function lockfile(
  packages: LockedPackage[]
): PackageLockfile {
  return {
    schemaVersion: 1,
    packages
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

function parse(value: unknown) {
  return parseLockfile(
    JSON.stringify(value, null, 2),
    "dolang.lock.json"
  )
}

test("lockfile 解析合法依赖图并保留包顺序", () => {
  const result = parse({
    schema_version: 1,
    packages: [
      {
        name: "geometry",
        version: "1.2.3",
        source: SOURCE,
        checksum: CHECKSUM,
        dependencies: {}
      },
      {
        name: "math",
        version: "2.0.1",
        source: SOURCE,
        checksum: CHECKSUM,
        dependencies: {
          geometry: "1.2.3"
        }
      }
    ]
  })

  assert.equal(result.ok, true)
  if (result.ok) {
    assert.deepEqual(
      result.lockfile.packages.map((entry) => entry.name),
      ["geometry", "math"]
    )
    assert.deepEqual(
      result.lockfile.packages[1].dependencies,
      { geometry: "1.2.3" }
    )
  }
})

test("lockfile 序列化按包名和依赖名排序", () => {
  const formatted = formatLockfile(lockfile([
    packageEntry("math", "2.0.1", {
      util: "1.0.0",
      geometry: "1.2.3"
    }),
    packageEntry("geometry", "1.2.3")
  ]))

  const parsed = JSON.parse(formatted) as {
    packages: Array<{
      name: string
      dependencies: Record<string, string>
    }>
  }

  assert.deepEqual(
    parsed.packages.map((entry) => entry.name),
    ["geometry", "math"]
  )
  assert.deepEqual(
    Object.keys(parsed.packages[1].dependencies),
    ["geometry", "util"]
  )
  assert.ok(formatted.endsWith("\n"))
})

test("lockfile 拒绝非法 JSON、未知字段和非 1 版本", () => {
  const invalidJson = parseLockfile("{", "dolang.lock.json")
  assert.equal(invalidJson.ok, false)
  assert.equal(invalidJson.diagnostics[0].code, "E3057")

  const unknown = parse({
    schema_version: 1,
    packages: [],
    extra: true
  })
  assert.equal(unknown.ok, false)
  assert.equal(unknown.diagnostics[0].code, "E3057")

  const version = parse({
    schema_version: 2,
    packages: []
  })
  assert.equal(version.ok, false)
  assert.equal(version.diagnostics[0].code, "E3057")
})

test("lockfile 校验包身份、排序、来源、校验和与依赖版本", () => {
  const unsorted = parse({
    schema_version: 1,
    packages: [
      {
        name: "math",
        version: "2.0.1",
        source: SOURCE,
        checksum: CHECKSUM,
        dependencies: {}
      },
      {
        name: "geometry",
        version: "1.2.3",
        source: SOURCE,
        checksum: CHECKSUM,
        dependencies: {}
      }
    ]
  })
  assert.equal(unsorted.ok, false)
  assert.equal(unsorted.diagnostics[0].code, "E3057")

  const duplicate = parse({
    schema_version: 1,
    packages: [
      {
        name: "geometry",
        version: "1.2.3",
        source: SOURCE,
        checksum: CHECKSUM,
        dependencies: {}
      },
      {
        name: "geometry",
        version: "1.2.4",
        source: SOURCE,
        checksum: CHECKSUM,
        dependencies: {}
      }
    ]
  })
  assert.equal(duplicate.ok, false)
  assert.ok(
    duplicate.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3059"
    )
  )

  const invalidFields = parse({
    schema_version: 1,
    packages: [
      {
        name: "geometry",
        version: "1.2",
        source: "https://example.invalid/registry",
        checksum: "sha256:abc",
        dependencies: {
          geometry: "1.2.3"
        }
      }
    ]
  })
  assert.equal(invalidFields.ok, false)
  assert.ok(
    invalidFields.diagnostics.every(
      (diagnostic) =>
        diagnostic.code === "E3057" ||
        diagnostic.code === "E3059"
    )
  )
})

test("lockfile 与清单的直接依赖和约束一致", () => {
  const valid = validateLockfileAgainstManifest(
    lockfile([packageEntry("geometry", "1.2.3")]),
    manifest({ geometry: "^1.2.0" }),
    "dolang.lock.json"
  )
  assert.deepEqual(valid, [])

  const missing = validateLockfileAgainstManifest(
    lockfile([]),
    manifest({ geometry: "^1.2.0" }),
    "dolang.lock.json"
  )
  assert.equal(missing[0].code, "E3058")

  const unsatisfied = validateLockfileAgainstManifest(
    lockfile([packageEntry("geometry", "2.0.0")]),
    manifest({ geometry: "^1.2.0" }),
    "dolang.lock.json"
  )
  assert.equal(unsatisfied[0].code, "E3058")
})

test("lockfile 校验传递依赖边和未引用包", () => {
  const valid = validateLockfileAgainstManifest(
    lockfile([
      packageEntry("geometry", "1.2.3"),
      packageEntry("math", "2.0.1", {
        geometry: "1.2.3"
      })
    ]),
    manifest({ math: "~2.0.1" }),
    "dolang.lock.json"
  )
  assert.deepEqual(valid, [])

  const missingTarget = validateLockfileAgainstManifest(
    lockfile([
      packageEntry("math", "2.0.1", {
        geometry: "1.2.3"
      })
    ]),
    manifest({ math: "~2.0.1" }),
    "dolang.lock.json"
  )
  assert.equal(missingTarget[0].code, "E3059")

  const versionMismatch = validateLockfileAgainstManifest(
    lockfile([
      packageEntry("geometry", "1.2.3"),
      packageEntry("math", "2.0.1", {
        geometry: "1.2.4"
      })
    ]),
    manifest({ math: "~2.0.1" }),
    "dolang.lock.json"
  )
  assert.equal(versionMismatch[0].code, "E3059")

  const unreachable = validateLockfileAgainstManifest(
    lockfile([
      packageEntry("geometry", "1.2.3"),
      packageEntry("math", "2.0.1")
    ]),
    manifest({ math: "~2.0.1" }),
    "dolang.lock.json"
  )
  assert.equal(unreachable[0].code, "E3059")
})
