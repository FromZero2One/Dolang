import assert from "node:assert/strict"
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import {
  findPackageRoot,
  loadProject,
  loadProjectForCheck,
  resolvePackageEntry
} from "../src/cli/project.ts"

const CHECKSUM = `sha256:${"c".repeat(64)}`
const SOURCE = "registry+https://example.invalid/registry"

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "do-project-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function writeManifest(
  root: string,
  overrides: Record<string, unknown> = {}
): void {
  writeFileSync(
    join(root, "dolang.json"),
    JSON.stringify({
      schema_version: 1,
      name: "my_app",
      version: "0.1.0",
      language: "0.6",
      entry: "src/main.do",
      ...overrides
    }, null, 2),
    "utf8"
  )
}

function createPackage(
  root: string,
  overrides: Record<string, unknown> = {}
): void {
  mkdirSync(join(root, "src", "math"), { recursive: true })
  writeManifest(root, overrides)
  writeFileSync(
    join(root, "src", "main.do"),
    "let x = 1\n",
    "utf8"
  )
  writeFileSync(
    join(root, "src", "math", "vector.do"),
    "let y = 2\n",
    "utf8"
  )
}

function writeLockfile(
  root: string,
  packages: Array<Record<string, unknown>>
): void {
  writeFileSync(
    join(root, "dolang.lock.json"),
    JSON.stringify({
      schema_version: 1,
      packages
    }, null, 2),
    "utf8"
  )
}

test("从嵌套文件向上发现包根", (t) => {
  const root = tempDir(t)
  createPackage(root)
  const nested = join(root, "src", "math", "vector.do")

  assert.equal(findPackageRoot(nested), root)
})

test("包目录加载模块并按模块路径排序", (t) => {
  const root = tempDir(t)
  createPackage(root)

  const result = loadProject(root)
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.project.kind, "package")
    if (result.project.kind === "package") {
      assert.deepEqual(
        result.project.modules.map((module) =>
          module.path.segments.join(".")
        ),
        ["main", "math.vector"]
      )
      assert.equal(
        result.project.modules[0].file,
        join(root, "src", "main.do")
      )
    }
  }
})

test("包内文件模式返回选中的模块", (t) => {
  const root = tempDir(t)
  createPackage(root)
  const mainFile = join(root, "src", "main.do")

  const result = loadProject(mainFile)
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.project.kind, "package")
    assert.ok(result.selectedModule)
    assert.equal(result.selectedModule.file, mainFile)
  }
})

test("包外单文件按独立文件模式加载", (t) => {
  const root = tempDir(t)
  const file = join(root, "standalone.do")
  writeFileSync(file, "print(1)\n", "utf8")

  const result = loadProject(file)
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.project.kind, "standalone")
  }
})

test("目录不是包根时返回 E5002", (t) => {
  const root = tempDir(t)
  const result = loadProject(root)
  assert.equal(result.ok, false)
  assert.equal(result.diagnostics[0].code, "E5002")
})

test("非法模块文件名返回 E3050", (t) => {
  const root = tempDir(t)
  createPackage(root)
  writeFileSync(
    join(root, "src", "Bad.do"),
    "let x = 1\n",
    "utf8"
  )

  const result = loadProject(root)
  assert.equal(result.ok, false)
  assert.ok(
    result.diagnostics.some(
      (diagnostic) => diagnostic.code === "E3050"
    )
  )
})

test("包内 src 外文件不能作为模块加载", (t) => {
  const root = tempDir(t)
  createPackage(root)
  const file = join(root, "notes.do")
  writeFileSync(file, "let x = 1\n", "utf8")

  const result = loadProject(file)
  assert.equal(result.ok, false)
  assert.equal(result.diagnostics[0].code, "E3050")
})

test("解析包入口并报告缺失入口", (t) => {
  const root = tempDir(t)
  createPackage(root)
  const loaded = loadProject(root)
  assert.equal(loaded.ok, true)
  if (!loaded.ok || loaded.project.kind !== "package") {
    throw new Error("测试包加载失败")
  }

  const entry = resolvePackageEntry(loaded.project)
  assert.equal(entry.ok, true)
  if (entry.ok) {
    assert.equal(
      entry.module.file,
      join(root, "src", "main.do")
    )
  }

  const noEntryRoot = tempDir(t)
  createPackage(noEntryRoot, { entry: undefined })
  const noEntryLoaded = loadProject(noEntryRoot)
  assert.equal(noEntryLoaded.ok, true)
  if (!noEntryLoaded.ok || noEntryLoaded.project.kind !== "package") {
    throw new Error("无入口测试包加载失败")
  }
  const missingEntry = resolvePackageEntry(noEntryLoaded.project)
  assert.equal(missingEntry.ok, false)
  assert.equal(missingEntry.diagnostics[0].code, "E3060")
})

test("check 文件模式只加载依赖闭包", (t) => {
  const root = tempDir(t)
  createPackage(root)
  writeFileSync(
    join(root, "src", "main.do"),
    "import my_app.math.vector as vector\n" +
      "let value = vector.answer\n",
    "utf8"
  )
  writeFileSync(
    join(root, "src", "math", "vector.do"),
    "export let answer = 42\n",
    "utf8"
  )
  writeFileSync(
    join(root, "src", "broken.do"),
    "let value: Int = \"bad\"\n",
    "utf8"
  )

  const result = loadProjectForCheck(
    join(root, "src", "main.do")
  )
  assert.equal(result.ok, true)
  if (!result.ok || result.project.kind !== "package") {
    throw new Error("文件模式闭包加载失败")
  }

  assert.deepEqual(
    result.project.modules.map((module) =>
      module.path.segments.join(".")
    ),
    ["main", "math.vector"]
  )
  assert.ok(result.selectedModule)
})

test("包加载校验合法 lockfile 并暴露解析结果", (t) => {
  const root = tempDir(t)
  createPackage(root, {
    dependencies: {
      geometry: "^1.2.0"
    }
  })
  writeLockfile(root, [
    {
      name: "geometry",
      version: "1.2.3",
      source: SOURCE,
      checksum: CHECKSUM,
      dependencies: {}
    }
  ])

  const result = loadProject(root)
  assert.equal(result.ok, true)
  if (result.ok && result.project.kind === "package") {
    assert.equal(result.project.lockfile?.packages.length, 1)
    assert.equal(
      result.project.lockfile?.packages[0].name,
      "geometry"
    )
  }
})

test("包加载拒绝与清单不一致的 lockfile", (t) => {
  const root = tempDir(t)
  createPackage(root, {
    dependencies: {
      geometry: "^1.2.0"
    }
  })
  writeLockfile(root, [
    {
      name: "geometry",
      version: "2.0.0",
      source: SOURCE,
      checksum: CHECKSUM,
      dependencies: {}
    }
  ])

  const result = loadProject(root)
  assert.equal(result.ok, false)
  assert.equal(result.diagnostics[0].code, "E3058")
})

test("清单声明依赖但缺少 lockfile 时保持兼容", (t) => {
  const root = tempDir(t)
  createPackage(root, {
    dependencies: {
      geometry: "^1.2.0"
    }
  })

  const result = loadProject(root)
  assert.equal(result.ok, true)
  if (result.ok && result.project.kind === "package") {
    assert.equal(result.project.lockfile, undefined)
  }
})
