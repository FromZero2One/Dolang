import assert from "node:assert/strict"
import test from "node:test"
import {
  compareSemanticVersions,
  formatSemanticVersion,
  parsePackageManifest,
  parseSemanticVersion,
  parseVersionConstraint,
  satisfiesVersionConstraint
} from "../src/core/manifest.ts"

function manifest(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    schema_version: 1,
    name: "my_app",
    version: "0.1.0",
    language: "0.6",
    entry: "src/main.do",
    dependencies: {
      geometry: "^1.2.0",
      math: "~2.0.1",
      util: "1.2.3"
    },
    ...overrides
  }
}

function parse(value: Record<string, unknown>) {
  return parsePackageManifest(
    JSON.stringify(value),
    "dolang.json"
  )
}

test("合法包清单解析成功", () => {
  const result = parse(manifest())
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.manifest.name, "my_app")
    assert.equal(result.manifest.version, "0.1.0")
    assert.equal(result.manifest.language, "0.6")
    assert.equal(result.manifest.entry, "src/main.do")
    assert.equal(
      result.manifest.dependencies.geometry,
      "^1.2.0"
    )
  }
})

test("严格 JSON 拒绝尾随逗号", () => {
  const result = parsePackageManifest(
    '{"schema_version":1,"name":"my_app",}',
    "dolang.json"
  )
  assert.equal(result.ok, false)
  assert.equal(result.diagnostics[0].code, "E3057")
})

test("包清单拒绝缺少字段和未知字段", () => {
  const missing = parse({
    schema_version: 1,
    name: "my_app",
    version: "0.1.0"
  })
  assert.equal(missing.ok, false)
  assert.ok(
    missing.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3057"
    )
  )

  const unknown = parse(manifest({ extra: true }))
  assert.equal(unknown.ok, false)
  assert.match(
    unknown.diagnostics[0].message,
    /未知字段/
  )
})

test("包清单校验包名、版本和语言版本", () => {
  assert.equal(parse(manifest({ name: "std" })).ok, false)
  assert.equal(parse(manifest({ name: "MyApp" })).ok, false)
  assert.equal(parse(manifest({ version: "1.0" })).ok, false)
  assert.equal(parse(manifest({ language: "0.7" })).ok, false)
})

test("包清单校验入口路径", () => {
  assert.equal(
    parse(manifest({ entry: "main.do" })).ok,
    false
  )
  assert.equal(
    parse(manifest({ entry: "src/Main.do" })).ok,
    false
  )
  assert.equal(
    parse(manifest({ entry: "src/../main.do" })).ok,
    false
  )
  assert.equal(
    parse(manifest({ entry: "src/math/vector.do" })).ok,
    true
  )
})

test("包清单校验依赖名和版本约束", () => {
  const stdDependency = parse(
    manifest({ dependencies: { std: "^0.6.0" } })
  )
  assert.equal(stdDependency.ok, false)
  assert.equal(stdDependency.diagnostics[0].code, "E3057")

  const invalidConstraint = parse(
    manifest({ dependencies: { geometry: ">=1.0.0" } })
  )
  assert.equal(invalidConstraint.ok, false)
  assert.equal(
    invalidConstraint.diagnostics[0].code,
    "E3058"
  )
})

test("语义化版本与约束解析", () => {
  assert.deepEqual(
    parseSemanticVersion("1.2.3"),
    { major: 1, minor: 2, patch: 3 }
  )
  assert.equal(parseSemanticVersion("1.2"), undefined)
  assert.equal(parseSemanticVersion("01.2.3"), undefined)

  assert.deepEqual(
    parseVersionConstraint("^1.2.3"),
    {
      kind: "caret",
      version: { major: 1, minor: 2, patch: 3 }
    }
  )
  assert.deepEqual(
    parseVersionConstraint("~1.2.3"),
    {
      kind: "tilde",
      version: { major: 1, minor: 2, patch: 3 }
    }
  )
  assert.deepEqual(
    parseVersionConstraint("1.2.3"),
    {
      kind: "exact",
      version: { major: 1, minor: 2, patch: 3 }
    }
  )
})

test("语义化版本可按数字段比较并格式化", () => {
  const left = parseSemanticVersion("1.10.0")
  const right = parseSemanticVersion("1.9.9")
  assert.ok(left)
  assert.ok(right)

  assert.equal(compareSemanticVersions(left, right), 1)
  assert.equal(compareSemanticVersions(right, left), -1)
  assert.equal(compareSemanticVersions(left, left), 0)
  assert.equal(formatSemanticVersion(left), "1.10.0")
})

test("版本约束满足精确、兼容和补丁兼容规则", () => {
  const exact = parseVersionConstraint("1.2.3")
  const caret = parseVersionConstraint("^1.2.3")
  const caretZeroMinor = parseVersionConstraint("^0.2.3")
  const caretZeroPatch = parseVersionConstraint("^0.0.3")
  const tilde = parseVersionConstraint("~1.2.3")
  assert.ok(exact)
  assert.ok(caret)
  assert.ok(caretZeroMinor)
  assert.ok(caretZeroPatch)
  assert.ok(tilde)

  const version = (value: string) => {
    const parsed = parseSemanticVersion(value)
    assert.ok(parsed)
    return parsed
  }

  assert.equal(satisfiesVersionConstraint(version("1.2.3"), exact), true)
  assert.equal(satisfiesVersionConstraint(version("1.2.4"), exact), false)

  assert.equal(satisfiesVersionConstraint(version("1.2.3"), caret), true)
  assert.equal(satisfiesVersionConstraint(version("1.9.9"), caret), true)
  assert.equal(satisfiesVersionConstraint(version("2.0.0"), caret), false)

  assert.equal(
    satisfiesVersionConstraint(version("0.2.3"), caretZeroMinor),
    true
  )
  assert.equal(
    satisfiesVersionConstraint(version("0.2.9"), caretZeroMinor),
    true
  )
  assert.equal(
    satisfiesVersionConstraint(version("0.3.0"), caretZeroMinor),
    false
  )

  assert.equal(
    satisfiesVersionConstraint(version("0.0.3"), caretZeroPatch),
    true
  )
  assert.equal(
    satisfiesVersionConstraint(version("0.0.4"), caretZeroPatch),
    false
  )

  assert.equal(satisfiesVersionConstraint(version("1.2.3"), tilde), true)
  assert.equal(satisfiesVersionConstraint(version("1.2.9"), tilde), true)
  assert.equal(satisfiesVersionConstraint(version("1.3.0"), tilde), false)
})
