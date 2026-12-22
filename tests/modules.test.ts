import assert from "node:assert/strict"
import test from "node:test"
import {
  buildModuleGraph,
  formatModulePath,
  orderModules,
  parseModulePath
} from "../src/core/moduleModel.ts"
import type {
  ModuleDescriptor,
  ModulePath
} from "../src/core/moduleModel.ts"

function modulePath(value: string): ModulePath {
  const result = parseModulePath(value)
  assert.equal(result.ok, true)
  if (!result.ok) {
    throw new Error(result.message)
  }
  return result.path
}

function descriptor(
  value: string,
  file: string
): ModuleDescriptor {
  return {
    path: modulePath(value),
    file,
    packageRoot: "/pkg"
  }
}

test("模块路径解析与格式化", () => {
  const result = parseModulePath("my_app.math.vector")
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.path.packageName, "my_app")
    assert.deepEqual(result.path.segments, ["math", "vector"])
    assert.equal(
      formatModulePath(result.path),
      "my_app.math.vector"
    )
  }
})

test("模块路径拒绝非法段和关键字", () => {
  assert.equal(parseModulePath("my_app").ok, false)
  assert.equal(parseModulePath("my_app.Math.vector").ok, false)
  assert.equal(parseModulePath("my_app..vector").ok, false)
  assert.equal(parseModulePath("my_app.import").ok, false)
  assert.equal(parseModulePath("my_app.1_vector").ok, false)
})

test("依赖图按 import 声明顺序生成确定性后序", () => {
  const app = descriptor("my_app.main", "main.do")
  const vector = descriptor("my_app.math.vector", "vector.do")
  const matrix = descriptor("my_app.math.matrix", "matrix.do")
  const shared = descriptor("my_app.shared", "shared.do")

  const built = buildModuleGraph([
    {
      module: app,
      imports: [vector.path, matrix.path]
    },
    {
      module: vector,
      imports: [shared.path]
    },
    {
      module: matrix,
      imports: [shared.path]
    },
    {
      module: shared,
      imports: []
    }
  ])

  assert.equal(built.diagnostics.length, 0)
  const ordered = orderModules(built.graph, [app.path])
  assert.equal(ordered.diagnostics.length, 0)
  assert.deepEqual(
    ordered.order.map(formatModulePath),
    [
      "my_app.shared",
      "my_app.math.vector",
      "my_app.math.matrix",
      "my_app.main"
    ]
  )
})

test("循环依赖返回完整循环路径", () => {
  const a = descriptor("my_app.a", "a.do")
  const b = descriptor("my_app.b", "b.do")
  const built = buildModuleGraph([
    { module: a, imports: [b.path] },
    { module: b, imports: [a.path] }
  ])

  const ordered = orderModules(built.graph, [a.path])
  assert.equal(ordered.diagnostics.length, 1)
  assert.equal(ordered.diagnostics[0].code, "E3053")
  assert.match(
    ordered.diagnostics[0].message,
    /my_app\.a -> my_app\.b -> my_app\.a/
  )
})

test("依赖图拒绝缺失模块、重复导入和自导入", () => {
  const a = descriptor("my_app.a", "a.do")
  const b = descriptor("my_app.b", "b.do")

  const built = buildModuleGraph([
    {
      module: a,
      imports: [
        modulePath("my_app.missing"),
        b.path,
        b.path,
        a.path
      ]
    },
    { module: b, imports: [] }
  ])

  assert.deepEqual(
    built.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3051", "E3052", "E3052"]
  )
})

test("依赖图拒绝重复模块路径", () => {
  const first = descriptor("my_app.a", "a.do")
  const second = descriptor("my_app.a", "other.do")
  const built = buildModuleGraph([
    { module: first, imports: [] },
    { module: second, imports: [] }
  ])

  assert.equal(built.diagnostics.length, 1)
  assert.equal(built.diagnostics[0].code, "E3050")
})
