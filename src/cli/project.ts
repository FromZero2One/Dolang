import {
  readdirSync,
  statSync
} from "node:fs"
import {
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep
} from "node:path"
import type { Diagnostic } from "../core/diagnostics.ts"
import {
  parseLockfile,
  validateLockfileAgainstManifest
} from "../core/lockfile.ts"
import type { PackageLockfile } from "../core/lockfile.ts"
import {
  parsePackageManifest
} from "../core/manifest.ts"
import type { PackageManifest } from "../core/manifest.ts"
import {
  formatModulePath,
  parseModulePath
} from "../core/moduleModel.ts"
import type { ModulePath } from "../core/moduleModel.ts"
import {
  isValidModuleSegment
} from "../core/names.ts"
import { parse } from "../core/parser.ts"
import { readSourceFile } from "./io.ts"

export interface ProjectModule {
  path: ModulePath
  file: string
  text: string
  hadBom: boolean
}

export interface PackageProject {
  kind: "package"
  root: string
  manifestPath: string
  manifest: PackageManifest
  lockfile?: PackageLockfile
  modules: readonly ProjectModule[]
}

export interface StandaloneProject {
  kind: "standalone"
  file: string
  text: string
  hadBom: boolean
}

export type Project = PackageProject | StandaloneProject

export interface ProjectLoadSuccess {
  ok: true
  project: Project
  selectedModule?: ProjectModule
  diagnostics: Diagnostic[]
}

export interface ProjectLoadFailure {
  ok: false
  diagnostics: Diagnostic[]
}

export type ProjectLoadResult =
  | ProjectLoadSuccess
  | ProjectLoadFailure

export type PackageEntryResult =
  | { ok: true; module: ProjectModule }
  | { ok: false; diagnostics: Diagnostic[] }

function projectDiagnostic(
  code: string,
  message: string,
  file: string,
  hint?: string
): Diagnostic {
  const diagnostic: Diagnostic = {
    code,
    severity: "error",
    message,
    file,
    line: 1,
    column: 1,
    length: 0
  }

  if (hint !== undefined) {
    diagnostic.hint = hint
  }

  return diagnostic
}

function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

function isDirectory(filePath: string): boolean {
  try {
    return statSync(filePath).isDirectory()
  } catch {
    return false
  }
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  )
}

function modulePathForFile(
  packageName: string,
  root: string,
  file: string
): ModulePath | Diagnostic {
  if (!isInside(root, file)) {
    return projectDiagnostic(
      "E3050",
      `文件不在包根目录内：${file}`,
      file
    )
  }

  const relativePath = relative(root, file)
  const parts = relativePath.split(sep)
  if (
    parts.length < 2 ||
    parts[0] !== "src" ||
    !parts[parts.length - 1].endsWith(".do")
  ) {
    return projectDiagnostic(
      "E3050",
      `模块文件必须位于 src/ 下且以 .do 结尾：${file}`,
      file
    )
  }

  const fileName = parts[parts.length - 1]
  const segments = [
    ...parts.slice(1, -1),
    fileName.slice(0, -3)
  ]

  for (const segment of segments) {
    if (!isValidModuleSegment(segment)) {
      return projectDiagnostic(
        "E3050",
        `模块路径段非法：${segment}`,
        file,
        "目录名和文件名必须使用合法的 snake_case"
      )
    }
  }

  return {
    packageName,
    segments
  }
}

export function findPackageRoot(
  filePath: string
): string | undefined {
  let current = dirname(resolve(filePath))

  while (true) {
    if (isFile(join(current, "dolang.json"))) {
      return current
    }

    const parent = dirname(current)
    if (parent === current) {
      return undefined
    }
    current = parent
  }
}

interface SourceFileCollection {
  files: string[]
  diagnostics: Diagnostic[]
}

function collectSourceFiles(
  directory: string
): SourceFileCollection {
  const files: string[] = []
  const diagnostics: Diagnostic[] = []

  const walk = (current: string): void => {
    let entries
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      diagnostics.push(
        projectDiagnostic(
          "E5001",
          `目录不可读：${current}`,
          current
        )
      )
      return
    }

    entries.sort((left, right) =>
      left.name < right.name
        ? -1
        : left.name > right.name
          ? 1
          : 0
    )

    for (const entry of entries) {
      const entryPath = join(current, entry.name)
      if (entry.isDirectory()) {
        walk(entryPath)
      } else if (
        entry.isFile() &&
        entry.name.endsWith(".do")
      ) {
        files.push(entryPath)
      }
    }
  }

  walk(directory)
  return { files, diagnostics }
}

export interface PackageFormatFilesSuccess {
  ok: true
  files: string[]
  diagnostics: Diagnostic[]
}

export interface PackageFormatFilesFailure {
  ok: false
  diagnostics: Diagnostic[]
}

export type PackageFormatFilesResult =
  | PackageFormatFilesSuccess
  | PackageFormatFilesFailure

// 目录级 fmt 只依赖包根标记，不解析清单和模块依赖；
// 这样格式化和类型检查保持解耦，单个模块的类型错误不会阻断其他文件格式化。
export function collectPackageFormatFiles(
  inputPath: string
): PackageFormatFilesResult {
  const root = resolve(inputPath)
  if (!isFile(join(root, "dolang.json"))) {
    return {
      ok: false,
      diagnostics: [
        projectDiagnostic(
          "E5002",
          `目录不是包根：缺少 dolang.json`,
          root,
          "请传入包含 dolang.json 的包根目录"
        )
      ]
    }
  }

  const srcDirectory = join(root, "src")
  if (!isDirectory(srcDirectory)) {
    return {
      ok: true,
      files: [],
      diagnostics: []
    }
  }

  const collection = collectSourceFiles(srcDirectory)
  return {
    ok: true,
    files: collection.files,
    diagnostics: collection.diagnostics
  }
}

interface LoadedManifest {
  manifestPath: string
  manifest: PackageManifest
  lockfile?: PackageLockfile
}

type ManifestLoadResult =
  | { ok: true; value: LoadedManifest }
  | { ok: false; diagnostics: Diagnostic[] }

function loadPackageManifest(
  root: string
): ManifestLoadResult {
  const manifestPath = join(root, "dolang.json")
  const manifestRead = readSourceFile(manifestPath)
  if (!manifestRead.ok) {
    return {
      ok: false,
      diagnostics: [manifestRead.diagnostic]
    }
  }

  const manifestResult = parsePackageManifest(
    manifestRead.text,
    manifestPath
  )
  if (!manifestResult.ok) {
    return {
      ok: false,
      diagnostics: manifestResult.diagnostics
    }
  }

  const lockfilePath = join(root, "dolang.lock.json")
  let lockfile: PackageLockfile | undefined
  if (isFile(lockfilePath)) {
    const lockfileRead = readSourceFile(lockfilePath)
    if (!lockfileRead.ok) {
      return {
        ok: false,
        diagnostics: [lockfileRead.diagnostic]
      }
    }

    const lockfileResult = parseLockfile(
      lockfileRead.text,
      lockfilePath
    )
    if (!lockfileResult.ok) {
      return lockfileResult
    }

    const lockfileDiagnostics =
      validateLockfileAgainstManifest(
        lockfileResult.lockfile,
        manifestResult.manifest,
        lockfilePath
      )
    if (lockfileDiagnostics.length > 0) {
      return {
        ok: false,
        diagnostics: lockfileDiagnostics
      }
    }

    lockfile = lockfileResult.lockfile
  }

  const value: LoadedManifest = {
    manifestPath,
    manifest: manifestResult.manifest
  }
  if (lockfile !== undefined) {
    value.lockfile = lockfile
  }

  return {
    ok: true,
    value
  }
}

function packageProject(
  root: string,
  manifestPath: string,
  manifest: PackageManifest,
  modules: readonly ProjectModule[],
  lockfile?: PackageLockfile
): PackageProject {
  const project: PackageProject = {
    kind: "package",
    root,
    manifestPath,
    manifest,
    modules
  }
  if (lockfile !== undefined) {
    project.lockfile = lockfile
  }
  return project
}

function loadPackageProject(
  root: string
): ProjectLoadResult {
  const manifestLoaded = loadPackageManifest(root)
  if (!manifestLoaded.ok) {
    return manifestLoaded
  }
  const {
    manifestPath,
    manifest,
    lockfile
  } = manifestLoaded.value

  const srcDirectory = join(root, "src")
  if (!isDirectory(srcDirectory)) {
    return {
      ok: true,
      project: packageProject(
        root,
        manifestPath,
        manifest,
        [],
        lockfile
      ),
      diagnostics: []
    }
  }

  const collection = collectSourceFiles(srcDirectory)
  const diagnostics: Diagnostic[] = [...collection.diagnostics]
  const modules: ProjectModule[] = []
  const seenModulePaths = new Set<string>()

  for (const file of collection.files) {
    const modulePath = modulePathForFile(
      manifest.name,
      root,
      file
    )
    if ("code" in modulePath) {
      diagnostics.push(modulePath)
      continue
    }

    const key = formatModulePath(modulePath)
    const caseInsensitiveKey = key.toLowerCase()
    if (seenModulePaths.has(caseInsensitiveKey)) {
      diagnostics.push(
        projectDiagnostic(
          "E3050",
          `模块路径冲突：${key}`,
          file,
          "检查大小写不敏感文件系统中的重复模块路径"
        )
      )
      continue
    }
    seenModulePaths.add(caseInsensitiveKey)

    const readResult = readSourceFile(file)
    if (!readResult.ok) {
      diagnostics.push(readResult.diagnostic)
      continue
    }

    modules.push({
      path: modulePath,
      file,
      text: readResult.text,
      hadBom: readResult.hadBom
    })
  }

  modules.sort((left, right) => {
    const leftKey = formatModulePath(left.path)
    const rightKey = formatModulePath(right.path)
    return leftKey < rightKey
      ? -1
      : leftKey > rightKey
        ? 1
        : 0
  })

  if (diagnostics.length > 0) {
    return {
      ok: false,
      diagnostics
    }
  }

  return {
    ok: true,
    project: packageProject(
      root,
      manifestPath,
      manifest,
      modules,
      lockfile
    ),
    diagnostics: []
  }
}

function loadPackageProjectForFile(
  root: string,
  selectedFile: string
): ProjectLoadResult {
  const manifestLoaded = loadPackageManifest(root)
  if (!manifestLoaded.ok) {
    return manifestLoaded
  }
  const {
    manifestPath,
    manifest,
    lockfile
  } = manifestLoaded.value
  const selectedPath = modulePathForFile(
    manifest.name,
    root,
    selectedFile
  )
  if ("code" in selectedPath) {
    return {
      ok: false,
      diagnostics: [selectedPath]
    }
  }

  const modulesByKey = new Map<string, ProjectModule>()
  const diagnostics: Diagnostic[] = []

  const loadModule = (
    file: string,
    modulePath: ModulePath
  ): void => {
    const key = formatModulePath(modulePath)
    if (modulesByKey.has(key)) {
      return
    }

    const readResult = readSourceFile(file)
    if (!readResult.ok) {
      diagnostics.push(readResult.diagnostic)
      return
    }

    const module: ProjectModule = {
      path: modulePath,
      file,
      text: readResult.text,
      hadBom: readResult.hadBom
    }
    modulesByKey.set(key, module)

    const parsed = parse(readResult.text, file)
    for (const declaration of parsed.program.imports ?? []) {
      const parsedPath = parseModulePath(declaration.modulePath)
      if (
        !parsedPath.ok ||
        parsedPath.path.packageName !== manifest.name
      ) {
        continue
      }

      const dependencyFile = `${join(
        root,
        "src",
        ...parsedPath.path.segments
      )}.do`
      if (!isFile(dependencyFile)) {
        continue
      }

      const dependencyPath = modulePathForFile(
        manifest.name,
        root,
        dependencyFile
      )
      if ("code" in dependencyPath) {
        diagnostics.push(dependencyPath)
        continue
      }

      loadModule(dependencyFile, dependencyPath)
    }
  }

  loadModule(selectedFile, selectedPath)

  if (diagnostics.length > 0) {
    return {
      ok: false,
      diagnostics
    }
  }

  const modules = [...modulesByKey.values()].sort(
    (left, right) => {
      const leftKey = formatModulePath(left.path)
      const rightKey = formatModulePath(right.path)
      return leftKey < rightKey
        ? -1
        : leftKey > rightKey
          ? 1
          : 0
    }
  )
  const selectedModule = modulesByKey.get(
    formatModulePath(selectedPath)
  )
  if (selectedModule === undefined) {
    return {
      ok: false,
      diagnostics: [
        projectDiagnostic(
          "E3050",
          `文件不在包的 src/ 模块集合中：${selectedFile}`,
          selectedFile
        )
      ]
    }
  }

  return {
    ok: true,
    project: packageProject(
      root,
      manifestPath,
      manifest,
      modules,
      lockfile
    ),
    selectedModule,
    diagnostics: []
  }
}

export function loadProject(
  inputPath: string
): ProjectLoadResult {
  const resolved = resolve(inputPath)
  let stats
  try {
    stats = statSync(resolved)
  } catch {
    return {
      ok: false,
      diagnostics: [
        projectDiagnostic(
          "E5001",
          `路径不存在或不可读：${resolved}`,
          resolved
        )
      ]
    }
  }

  if (stats.isFile()) {
    const root = findPackageRoot(resolved)
    if (root === undefined) {
      const readResult = readSourceFile(resolved)
      if (!readResult.ok) {
        return {
          ok: false,
          diagnostics: [readResult.diagnostic]
        }
      }

      return {
        ok: true,
        project: {
          kind: "standalone",
          file: resolved,
          text: readResult.text,
          hadBom: readResult.hadBom
        },
        diagnostics: []
      }
    }

    const loaded = loadPackageProject(root)
    if (!loaded.ok) {
      return loaded
    }

    if (loaded.project.kind !== "package") {
      return loaded
    }

    const selectedModule = loaded.project.modules.find(
      (module) => resolve(module.file) === resolved
    )
    if (selectedModule === undefined) {
      return {
        ok: false,
        diagnostics: [
          projectDiagnostic(
            "E3050",
            `文件不在包的 src/ 模块集合中：${resolved}`,
            resolved
          )
        ]
      }
    }

    return {
      ok: true,
      project: loaded.project,
      selectedModule,
      diagnostics: []
    }
  }

  if (stats.isDirectory()) {
    if (!isFile(join(resolved, "dolang.json"))) {
      return {
        ok: false,
        diagnostics: [
          projectDiagnostic(
            "E5002",
            `目录不是包根：缺少 dolang.json`,
            resolved,
            "请传入包含 dolang.json 的包根目录"
          )
        ]
      }
    }

    return loadPackageProject(resolved)
  }

  return {
    ok: false,
    diagnostics: [
      projectDiagnostic(
        "E5001",
        `路径不是普通文件或目录：${resolved}`,
        resolved
      )
    ]
  }
}

export function loadProjectForCheck(
  inputPath: string
): ProjectLoadResult {
  const resolved = resolve(inputPath)
  let stats
  try {
    stats = statSync(resolved)
  } catch {
    return loadProject(inputPath)
  }

  if (!stats.isFile()) {
    return loadProject(resolved)
  }

  const root = findPackageRoot(resolved)
  if (root === undefined) {
    return loadProject(resolved)
  }

  return loadPackageProjectForFile(root, resolved)
}

export function resolvePackageEntry(
  project: PackageProject
): PackageEntryResult {
  if (project.manifest.entry === undefined) {
    return {
      ok: false,
      diagnostics: [
        projectDiagnostic(
          "E3060",
          "包清单缺少 entry，无法确定运行入口",
          project.manifestPath
        )
      ]
    }
  }

  const entryFile = resolve(
    project.root,
    ...project.manifest.entry.split("/")
  )
  const module = project.modules.find(
    (candidate) => resolve(candidate.file) === entryFile
  )

  if (module === undefined) {
    return {
      ok: false,
      diagnostics: [
        projectDiagnostic(
          "E3060",
          `入口文件不存在或不在模块集合中：${project.manifest.entry}`,
          entryFile
        )
      ]
    }
  }

  return {
    ok: true,
    module
  }
}
