import assert from "node:assert/strict"
import test from "node:test"
import { checkModules } from "../src/core/moduleChecker.ts"
import { parseModulePath } from "../src/core/moduleModel.ts"
import type { ModulePath } from "../src/core/moduleModel.ts"

function modulePath(value: string): ModulePath {
  const result = parseModulePath(value)
  assert.equal(result.ok, true)
  if (!result.ok) {
    throw new Error(result.message)
  }
  return result.path
}

function source(
  path: string,
  file: string,
  text: string
) {
  return {
    path: modulePath(path),
    file,
    text
  }
}

test("跨模块访问导出函数与不可变 let", () => {
  const result = checkModules(
    [
      source(
        "my_app.math.vector",
        "vector.do",
        "export fn add(a: Int, b: Int) -> Int {\n" +
          "    return a + b\n" +
          "}\n" +
          "export let answer = 42\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.math.vector as vector\n" +
          "let sum = vector.add(1, 2)\n" +
          "let value: Int = vector.answer\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.equal(result.diagnostics.length, 0)
  const main = result.modules.find(
    (module) => module.file === "main.do"
  )
  assert.ok(main?.checked)
})

test("跨模块调用沿用参数类型检查", () => {
  const result = checkModules(
    [
      source(
        "my_app.lib",
        "lib.do",
        "export fn add(a: Int, b: Int) -> Int {\n" +
          "    return a + b\n" +
          "}\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.lib as lib\n" +
          "let value = lib.add(1, \"x\")\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3005"]
  )
})

test("跨模块访问私有符号报 E3054", () => {
  const result = checkModules(
    [
      source(
        "my_app.lib",
        "lib.do",
        "let secret = 1\n" +
          "fn hidden() -> Int { return 2 }\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.lib as lib\n" +
          "let a = lib.secret\n" +
          "let b = lib.hidden()\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3054", "E3054"]
  )
})

test("模块别名不能作为值且导入 let 不可赋值", () => {
  const result = checkModules(
    [
      source(
        "my_app.lib",
        "lib.do",
        "export let answer = 42\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.lib as lib\n" +
          "let alias = lib\n" +
          "lib.answer = 3\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3002", "E3004"]
  )
})

test("导入别名冲突、重复导入与自导入报 E3052", () => {
  const aliasConflict = checkModules(
    [
      source(
        "my_app.lib",
        "lib.do",
        "export let value = 1\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.lib as lib\n" +
          "let lib = 1\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.ok(
    aliasConflict.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3052"
    )
  )

  const duplicate = checkModules(
    [
      source(
        "my_app.lib",
        "lib.do",
        "export let value = 1\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.lib as first\n" +
          "import my_app.lib as second\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.ok(
    duplicate.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3052"
    )
  )

  const selfImport = checkModules(
    [
      source(
        "my_app.main",
        "main.do",
        "import my_app.main\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.ok(
    selfImport.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3052"
    )
  )
})

test("缺失模块与循环依赖返回明确诊断", () => {
  const missing = checkModules(
    [
      source(
        "my_app.main",
        "main.do",
        "import my_app.missing\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.equal(missing.diagnostics[0].code, "E3051")

  const cycle = checkModules(
    [
      source("my_app.a", "a.do", "import my_app.b\n"),
      source("my_app.b", "b.do", "import my_app.a\n")
    ],
    { roots: ["a.do"] }
  )
  assert.equal(cycle.diagnostics[0].code, "E3053")
  assert.match(
    cycle.diagnostics[0].message,
    /my_app\.a -> my_app\.b -> my_app\.a/
  )
})

test("文件根模式只检查依赖闭包，包模式检查全部模块", () => {
  const modules = [
    source(
      "my_app.lib",
      "lib.do",
      "export fn value() -> Int { return 1 }\n"
    ),
    source(
      "my_app.main",
      "main.do",
      "import my_app.lib as lib\n" +
        "let value = lib.value()\n"
    ),
    source(
      "my_app.broken",
      "broken.do",
      "let value: Int = \"bad\"\n"
    )
  ]

  const fileMode = checkModules(modules, {
    roots: ["main.do"]
  })
  assert.equal(fileMode.diagnostics.length, 0)

  const packageMode = checkModules(modules)
  assert.ok(
    packageMode.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3001"
    )
  )
})

test("跨模块泛型函数可推断类型实参", () => {
  const valid = checkModules(
    [
      source(
        "my_app.lib",
        "lib.do",
        "export fn identity[T](x: T) -> T {\n" +
          "    return x\n" +
          "}\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.lib as lib\n" +
          "let value: Int = lib.identity(1)\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.equal(valid.diagnostics.length, 0)

  const invalid = checkModules(
    [
      source(
        "my_app.lib",
        "lib.do",
        "export fn identity[T](x: T) -> T {\n" +
          "    return x\n" +
          "}\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.lib as lib\n" +
          "let value: Int = lib.identity(\"x\")\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.ok(
    invalid.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3001"
    )
  )
})

test("跨模块结构体类型、字段与字面量可正常检查", () => {
  const result = checkModules(
    [
      source(
        "my_app.geometry",
        "geometry.do",
        "export struct Point {\n" +
          "    x: Int\n" +
          "    y: Int\n" +
          "}\n" +
          "export fn origin() -> Point {\n" +
          "    return Point { x: 0, y: 0 }\n" +
          "}\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.geometry as geometry\n" +
          "let point: geometry.Point = geometry.Point { x: 1, y: 2 }\n" +
          "let x: Int = point.x\n" +
          "point.x = 3\n" +
          "let origin: geometry.Point = geometry.origin()\n" +
          "let origin_x: Int = origin.x\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.equal(result.diagnostics.length, 0)
})

test("不同模块的同名结构体不能按名称视为同一类型", () => {
  const valid = checkModules(
    [
      source(
        "my_app.first",
        "first.do",
        "export struct Point { value: Int }\n"
      ),
      source(
        "my_app.second",
        "second.do",
        "export struct Point { value: Int }\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.first as first\n" +
          "import my_app.second as second\n" +
          "let point: first.Point = first.Point { value: 1 }\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.equal(valid.diagnostics.length, 0)

  const invalid = checkModules(
    [
      source(
        "my_app.first",
        "first.do",
        "export struct Point { value: Int }\n"
      ),
      source(
        "my_app.second",
        "second.do",
        "export struct Point { value: Int }\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.first as first\n" +
          "import my_app.second as second\n" +
          "let point: first.Point = second.Point { value: 1 }\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.ok(
    invalid.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3001"
    )
  )
})

test("跨模块枚举构造、match 与泛型枚举可正常检查", () => {
  const result = checkModules(
    [
      source(
        "my_app.shapes",
        "shapes.do",
        "export enum Shape {\n" +
          "    Circle(Int)\n" +
          "    Empty\n" +
          "}\n" +
          "export enum Maybe[T] {\n" +
          "    Some(T)\n" +
          "    None\n" +
          "}\n" +
          "export type ShapeAlias = Shape\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.shapes as shapes\n" +
          "let shape: shapes.Shape = shapes.Shape.Circle(3)\n" +
          "let empty: shapes.Shape = shapes.Shape.Empty\n" +
          "let radius: Int = match shape {\n" +
          "    shapes.Shape.Circle(value) => value\n" +
          "    shapes.Shape.Empty => 0\n" +
          "}\n" +
          "let some: shapes.Maybe[Int] = shapes.Maybe.Some(1)\n" +
          "let value: Int = match some {\n" +
          "    shapes.Maybe.Some(item) => item\n" +
          "    shapes.Maybe.None => 0\n" +
          "}\n" +
          "let alias: shapes.ShapeAlias = shapes.ShapeAlias.Empty\n" +
          "let alias_value: Int = match alias {\n" +
          "    shapes.ShapeAlias.Empty => 0\n" +
          "    shapes.ShapeAlias.Circle(alias_radius) => alias_radius\n" +
          "}\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.equal(result.diagnostics.length, 0)
})

test("跨模块类型别名与泛型结构体可正常检查", () => {
  const valid = checkModules(
    [
      source(
        "my_app.boxes",
        "boxes.do",
        "export struct Box[T] { value: T }\n" +
          "export type IntBox = Box[Int]\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.boxes as boxes\n" +
          "let box: boxes.IntBox = boxes.IntBox { value: 1 }\n" +
          "let value: Int = box.value\n" +
          "let explicit: boxes.Box[Int] = boxes.Box { value: 2 }\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.equal(valid.diagnostics.length, 0)

  const invalid = checkModules(
    [
      source(
        "my_app.boxes",
        "boxes.do",
        "export struct Box[T] { value: T }\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.boxes as boxes\n" +
          "let box: boxes.Box[String] = boxes.Box { value: 1 }\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.ok(
    invalid.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3001"
    )
  )
})

test("跨模块私有类型报 E3054，缺失类型报 E3017", () => {
  const result = checkModules(
    [
      source(
        "my_app.private_types",
        "private_types.do",
        "struct Secret { value: Int }\n" +
          "type Hidden = Int\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.private_types as private_types\n" +
          "let secret: private_types.Secret = 1\n" +
          "let hidden: private_types.Hidden = 1\n" +
          "let missing: private_types.Missing = 1\n" +
          "let secret_value = private_types.Secret { value: 1 }\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3054", "E3054", "E3017", "E3054"]
  )
})

test("跨模块接口约束与实现登记可正常检查", () => {
  const result = checkModules(
    [
      source(
        "my_app.traits",
        "traits.do",
        "export interface Comparable {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n"
      ),
      source(
        "my_app.geometry",
        "geometry.do",
        "import my_app.traits as traits\n" +
          "export struct Point {\n" +
          "    x: Int\n" +
          "}\n" +
          "impl traits.Comparable for Point {\n" +
          "    fn compare(a: Point, b: Point) -> Int {\n" +
          "        return a.x - b.x\n" +
          "    }\n" +
          "}\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.traits as traits\n" +
          "import my_app.geometry as geometry\n" +
          "fn max[T: traits.Comparable](a: T, b: T) -> T {\n" +
          "    if a.compare(b) < 0 {\n" +
          "        return b\n" +
          "    }\n" +
          "    return a\n" +
          "}\n" +
          "let left = geometry.Point { x: 1 }\n" +
          "let right = geometry.Point { x: 2 }\n" +
          "let chosen = max(left, right)\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.equal(result.diagnostics.length, 0)
})

test("跨模块导出函数的接口约束会继续校验", () => {
  const result = checkModules(
    [
      source(
        "my_app.traits",
        "traits.do",
        "export interface Comparable {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n" +
          "impl Comparable for Int {\n" +
          "    fn compare(a: Int, b: Int) -> Int {\n" +
          "        return a - b\n" +
          "    }\n" +
          "}\n"
      ),
      source(
        "my_app.lib",
        "lib.do",
        "import my_app.traits as traits\n" +
          "export fn max[T: traits.Comparable](a: T, b: T) -> T {\n" +
          "    if a.compare(b) < 0 {\n" +
          "        return b\n" +
          "    }\n" +
          "    return a\n" +
          "}\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.lib as lib\n" +
          "let ok = lib.max(1, 2)\n" +
          "let bad = lib.max(\"a\", \"b\")\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3033"]
  )
})

test("impl 归属规则拒绝在非声明模块实现内置类型", () => {
  const result = checkModules(
    [
      source(
        "my_app.traits",
        "traits.do",
        "export interface Comparable {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.traits as traits\n" +
          "impl traits.Comparable for Int {\n" +
          "    fn compare(a: Int, b: Int) -> Int {\n" +
          "        return a - b\n" +
          "    }\n" +
          "}\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3061"]
  )
})

test("impl 归属规则按类型别名解析后的名义类型判断", () => {
  const valid = checkModules(
    [
      source(
        "my_app.traits",
        "traits.do",
        "export interface Comparable {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n"
      ),
      source(
        "my_app.geometry",
        "geometry.do",
        "import my_app.traits as traits\n" +
          "export struct Point {\n" +
          "    x: Int\n" +
          "}\n" +
          "export type PointAlias = Point\n" +
          "impl traits.Comparable for PointAlias {\n" +
          "    fn compare(a: Point, b: Point) -> Int {\n" +
          "        return a.x - b.x\n" +
          "    }\n" +
          "}\n"
      )
    ],
    { roots: ["geometry.do"] }
  )
  assert.equal(valid.diagnostics.length, 0)

  const invalid = checkModules(
    [
      source(
        "my_app.traits",
        "traits.do",
        "export interface Comparable {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n"
      ),
      source(
        "my_app.geometry",
        "geometry.do",
        "export struct Point {\n" +
          "    x: Int\n" +
          "}\n" +
          "export type PointAlias = Point\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.traits as traits\n" +
          "import my_app.geometry as geometry\n" +
          "impl traits.Comparable for geometry.PointAlias {\n" +
          "    fn compare(a: geometry.Point, b: geometry.Point) -> Int {\n" +
          "        return a.x - b.x\n" +
          "    }\n" +
          "}\n"
      )
    ],
    { roots: ["main.do"] }
  )
  assert.deepEqual(
    invalid.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3061"]
  )
})

test("跨模块接口访问遵循私有、非接口与缺失诊断", () => {
  const result = checkModules(
    [
      source(
        "my_app.traits",
        "traits.do",
        "interface Hidden {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n"
      ),
      source(
        "my_app.types",
        "types.do",
        "export struct NotInterface {\n" +
          "    value: Int\n" +
          "}\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.traits as traits\n" +
          "import my_app.types as types\n" +
          "fn private_constraint[T: traits.Hidden](x: T) -> T {\n" +
          "    return x\n" +
          "}\n" +
          "fn wrong_constraint[T: types.NotInterface](x: T) -> T {\n" +
          "    return x\n" +
          "}\n" +
          "fn missing_constraint[T: traits.Missing](x: T) -> T {\n" +
          "    return x\n" +
          "}\n" +
          "impl traits.Hidden for Int {\n" +
          "    fn compare(a: Int, b: Int) -> Int {\n" +
          "        return a - b\n" +
          "    }\n" +
          "}\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code).sort(),
    ["E3017", "E3030", "E3054", "E3054"].sort()
  )
})

test("跨模块实现会检查接口方法签名", () => {
  const result = checkModules(
    [
      source(
        "my_app.traits",
        "traits.do",
        "export interface Comparable {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n"
      ),
      source(
        "my_app.geometry",
        "geometry.do",
        "import my_app.traits as traits\n" +
          "export struct Point {\n" +
          "    x: Int\n" +
          "}\n" +
          "impl traits.Comparable for Point {\n" +
          "    fn compare(a: Point, b: String) -> Int {\n" +
          "        return 0\n" +
          "    }\n" +
          "}\n"
      )
    ],
    { roots: ["geometry.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3034"]
  )
})

test("跨模块重复实现同时报告 E3035 与归属错误", () => {
  const result = checkModules(
    [
      source(
        "my_app.traits",
        "traits.do",
        "export interface Comparable {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n"
      ),
      source(
        "my_app.geometry",
        "geometry.do",
        "import my_app.traits as traits\n" +
          "export struct Point {\n" +
          "    x: Int\n" +
          "}\n" +
          "impl traits.Comparable for Point {\n" +
          "    fn compare(a: Point, b: Point) -> Int {\n" +
          "        return a.x - b.x\n" +
          "    }\n" +
          "}\n"
      ),
      source(
        "my_app.main",
        "main.do",
        "import my_app.traits as traits\n" +
          "import my_app.geometry as geometry\n" +
          "impl traits.Comparable for geometry.Point {\n" +
          "    fn compare(a: geometry.Point, b: geometry.Point) -> Int {\n" +
          "        return a.x - b.x\n" +
          "    }\n" +
          "}\n"
      )
    ],
    { roots: ["main.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code).sort(),
    ["E3035", "E3061"].sort()
  )
})

test("导出函数签名引用私有类型或私有接口报 E3056", () => {
  const result = checkModules(
    [
      source(
        "my_app.lib",
        "lib.do",
        "struct Secret {\n" +
          "    value: Int\n" +
          "}\n" +
          "interface Hidden {\n" +
          "    fn value(a: Self) -> Int\n" +
          "}\n" +
          "export fn expose(value: Secret) -> Secret {\n" +
          "    return value\n" +
          "}\n" +
          "export fn nested(values: [Secret]) -> [Secret] {\n" +
          "    return values\n" +
          "}\n" +
          "export fn forward[T: Hidden](value: T) -> T {\n" +
          "    return value\n" +
          "}\n"
      )
    ],
    { roots: ["lib.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3056", "E3056", "E3056"]
  )
})

test("导出类型、接口与值的公开 API 不能泄漏私有类型", () => {
  const result = checkModules(
    [
      source(
        "my_app.lib",
        "lib.do",
        "struct Secret {\n" +
          "    value: Int\n" +
          "}\n" +
          "enum Hidden {\n" +
          "    Empty\n" +
          "}\n" +
          "export struct Public {\n" +
          "    secret: Secret\n" +
          "    hidden: Hidden\n" +
          "}\n" +
          "export enum Exposed {\n" +
          "    Value(Secret)\n" +
          "    Empty\n" +
          "}\n" +
          "export interface Api {\n" +
          "    fn get(a: Self) -> Secret\n" +
          "}\n" +
          "export type Alias = Secret\n" +
          "export let value = Secret { value: 1 }\n"
      )
    ],
    { roots: ["lib.do"] }
  )

  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.code),
    ["E3056", "E3056", "E3056", "E3056", "E3056", "E3056"]
  )
})

test("公开 API 允许内置、已导出和导入的公开类型", () => {
  const result = checkModules(
    [
      source(
        "my_app.traits",
        "traits.do",
        "export interface Comparable {\n" +
          "    fn compare(a: Self, b: Self) -> Int\n" +
          "}\n"
      ),
      source(
        "my_app.geometry",
        "geometry.do",
        "export struct Point {\n" +
          "    x: Int\n" +
          "}\n"
      ),
      source(
        "my_app.lib",
        "lib.do",
        "import my_app.geometry as geometry\n" +
          "import my_app.traits as traits\n" +
          "export struct LocalPoint {\n" +
          "    x: Int\n" +
          "}\n" +
          "export struct PointBox {\n" +
          "    point: geometry.Point\n" +
          "}\n" +
          "export enum MaybePoint {\n" +
          "    Some(geometry.Point)\n" +
          "    Empty\n" +
          "}\n" +
          "export interface HasPoint {\n" +
          "    fn get(a: Self) -> geometry.Point\n" +
          "}\n" +
          "export type PointAlias = geometry.Point\n" +
          "export fn make(value: geometry.Point) -> geometry.Point {\n" +
          "    return value\n" +
          "}\n" +
          "export fn local(value: LocalPoint) -> LocalPoint {\n" +
          "    return value\n" +
          "}\n" +
          "export fn max[T: traits.Comparable](a: T, b: T) -> T {\n" +
          "    return a\n" +
          "}\n" +
          "export let origin = geometry.Point { x: 0 }\n"
      )
    ],
    { roots: ["lib.do"] }
  )

  assert.equal(result.diagnostics.length, 0)
})
