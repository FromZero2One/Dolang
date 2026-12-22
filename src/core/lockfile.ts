import type { Diagnostic } from "./diagnostics.ts"
import {
  compareSemanticVersions,
  parseSemanticVersion,
  parseVersionConstraint,
  satisfiesVersionConstraint
} from "./manifest.ts"
import type {
  PackageManifest,
  SemanticVersion
} from "./manifest.ts"
import { isValidPackageName } from "./names.ts"

export interface LockedPackage {
  name: string
  version: string
  source: string
  checksum: string
  dependencies: Readonly<Record<string, string>>
}

export interface PackageLockfile {
  schemaVersion: 1
  packages: readonly LockedPackage[]
}

export type LockfileParseResult =
  | {
      ok: true
      lockfile: PackageLockfile
      diagnostics: Diagnostic[]
    }
  | {
      ok: false
      diagnostics: Diagnostic[]
    }

const LOCKFILE_FIELDS = new Set([
  "schema_version",
  "packages"
])

const LOCKED_PACKAGE_FIELDS = new Set([
  "name",
  "version",
  "source",
  "checksum",
  "dependencies"
])

const SHA256_CHECKSUM = /^sha256:[0-9a-f]{64}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  )
}

function lockfileDiagnostic(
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

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

export function isValidRegistrySource(value: string): boolean {
  if (!value.startsWith("registry+")) {
    return false
  }

  const urlText = value.slice("registry+".length)
  if (urlText.length === 0 || /\s/.test(urlText)) {
    return false
  }

  try {
    const url = new URL(urlText)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

export function isValidSha256Checksum(value: string): boolean {
  return SHA256_CHECKSUM.test(value)
}

export function parseLockfile(
  text: string,
  file: string
): LockfileParseResult {
  const diagnostics: Diagnostic[] = []
  const normalized = text.startsWith("\uFEFF")
    ? text.slice(1)
    : text

  let parsed: unknown
  try {
    parsed = JSON.parse(normalized)
  } catch {
    return {
      ok: false,
      diagnostics: [
        lockfileDiagnostic(
          "E3057",
          "lockfile 不是合法 JSON",
          file,
          "使用 UTF-8、无注释、无尾随逗号的严格 JSON"
        )
      ]
    }
  }

  if (!isRecord(parsed)) {
    return {
      ok: false,
      diagnostics: [
        lockfileDiagnostic(
          "E3057",
          "lockfile 顶层必须是 JSON 对象",
          file
        )
      ]
    }
  }

  for (const key of Object.keys(parsed)) {
    if (!LOCKFILE_FIELDS.has(key)) {
      diagnostics.push(
        lockfileDiagnostic(
          "E3057",
          `lockfile 包含未知字段：${key}`,
          file
        )
      )
    }
  }

  if (parsed.schema_version !== 1) {
    diagnostics.push(
      lockfileDiagnostic(
        "E3057",
        "schema_version 必须为 1",
        file
      )
    )
  }

  const packages: LockedPackage[] = []
  const seenNames = new Set<string>()
  let previousName: string | undefined

  if (!Array.isArray(parsed.packages)) {
    diagnostics.push(
      lockfileDiagnostic(
        "E3057",
        "packages 必须是数组",
        file
      )
    )
  } else {
    for (const entry of parsed.packages) {
      if (!isRecord(entry)) {
        diagnostics.push(
          lockfileDiagnostic(
            "E3057",
            "packages 的每一项必须是对象",
            file
          )
        )
        continue
      }

      for (const key of Object.keys(entry)) {
        if (!LOCKED_PACKAGE_FIELDS.has(key)) {
          diagnostics.push(
            lockfileDiagnostic(
              "E3057",
              `lockfile 包项包含未知字段：${key}`,
              file
            )
          )
        }
      }

      let packageValid = true
      const name = entry.name
      if (
        typeof name !== "string" ||
        !isValidPackageName(name)
      ) {
        diagnostics.push(
          lockfileDiagnostic(
            "E3057",
            "包名必须是合法的 snake_case 包名，且不能为 std",
            file
          )
        )
        packageValid = false
      } else {
        if (seenNames.has(name)) {
          diagnostics.push(
            lockfileDiagnostic(
              "E3059",
              `lockfile 重复记录包身份：${name}`,
              file
            )
          )
          packageValid = false
        } else {
          seenNames.add(name)
        }

        if (
          previousName !== undefined &&
          compareStrings(name, previousName) < 0
        ) {
          diagnostics.push(
            lockfileDiagnostic(
              "E3057",
              "packages 必须按包名排序",
              file,
              "重新生成 dolang.lock.json，不要手工调整顺序"
            )
          )
        }
        previousName = name
      }

      const version = entry.version
      if (
        typeof version !== "string" ||
        parseSemanticVersion(version) === undefined
      ) {
        diagnostics.push(
          lockfileDiagnostic(
            "E3057",
            "version 必须是 MAJOR.MINOR.PATCH 语义化版本",
            file
          )
        )
        packageValid = false
      }

      const source = entry.source
      if (
        typeof source !== "string" ||
        !isValidRegistrySource(source)
      ) {
        diagnostics.push(
          lockfileDiagnostic(
            "E3057",
            "source 必须是合法的 registry+<url> 来源",
            file
          )
        )
        packageValid = false
      }

      const checksum = entry.checksum
      if (
        typeof checksum !== "string" ||
        !isValidSha256Checksum(checksum)
      ) {
        diagnostics.push(
          lockfileDiagnostic(
            "E3057",
            "checksum 必须是 sha256:<64 位小写十六进制>",
            file
          )
        )
        packageValid = false
      }

      const dependencies: Record<string, string> = {}
      if (!isRecord(entry.dependencies)) {
        diagnostics.push(
          lockfileDiagnostic(
            "E3057",
            "dependencies 必须是对象",
            file
          )
        )
        packageValid = false
      } else {
        for (const [dependencyName, dependencyVersion] of Object.entries(
          entry.dependencies
        )) {
          if (!isValidPackageName(dependencyName)) {
            diagnostics.push(
              lockfileDiagnostic(
                "E3057",
                `依赖包名非法：${dependencyName}`,
                file
              )
            )
            packageValid = false
            continue
          }

          if (
            typeof dependencyVersion !== "string" ||
            parseSemanticVersion(dependencyVersion) === undefined
          ) {
            diagnostics.push(
              lockfileDiagnostic(
                "E3057",
                `依赖 ${dependencyName} 的锁定版本非法：${String(dependencyVersion)}`,
                file
              )
            )
            packageValid = false
            continue
          }

          if (
            typeof name === "string" &&
            dependencyName === name
          ) {
            diagnostics.push(
              lockfileDiagnostic(
                "E3059",
                `包不能依赖自身：${name}`,
                file
              )
            )
            packageValid = false
            continue
          }

          dependencies[dependencyName] = dependencyVersion
        }
      }

      if (
        packageValid &&
        typeof name === "string" &&
        typeof version === "string" &&
        typeof source === "string" &&
        typeof checksum === "string"
      ) {
        packages.push({
          name,
          version,
          source,
          checksum,
          dependencies
        })
      }
    }
  }

  if (diagnostics.length > 0) {
    return {
      ok: false,
      diagnostics
    }
  }

  return {
    ok: true,
    lockfile: {
      schemaVersion: 1,
      packages
    },
    diagnostics: []
  }
}

function sortedDependencies(
  dependencies: Readonly<Record<string, string>>
): Record<string, string> {
  const result: Record<string, string> = {}
  for (const name of Object.keys(dependencies).sort(compareStrings)) {
    result[name] = dependencies[name]
  }
  return result
}

export function formatLockfile(
  lockfile: PackageLockfile
): string {
  const packages = [...lockfile.packages]
    .sort((left, right) => compareStrings(left.name, right.name))
    .map((entry) => ({
      name: entry.name,
      version: entry.version,
      source: entry.source,
      checksum: entry.checksum,
      dependencies: sortedDependencies(entry.dependencies)
    }))

  return `${JSON.stringify({
    schema_version: 1,
    packages
  }, null, 2)}\n`
}

function lockedVersion(
  value: string
): SemanticVersion | undefined {
  return parseSemanticVersion(value)
}

export function validateLockfileAgainstManifest(
  lockfile: PackageLockfile,
  manifest: PackageManifest,
  file: string
): Diagnostic[] {
  const diagnostics: Diagnostic[] = []
  const packagesByName = new Map<string, LockedPackage>()

  for (const entry of lockfile.packages) {
    if (packagesByName.has(entry.name)) {
      diagnostics.push(
        lockfileDiagnostic(
          "E3059",
          `lockfile 重复记录包身份：${entry.name}`,
          file
        )
      )
      continue
    }
    packagesByName.set(entry.name, entry)
  }

  if (diagnostics.length > 0) {
    return diagnostics
  }

  let graphComplete = true
  for (const [name, constraintText] of Object.entries(
    manifest.dependencies
  )) {
    const constraint = parseVersionConstraint(constraintText)
    if (constraint === undefined) {
      diagnostics.push(
        lockfileDiagnostic(
          "E3058",
          `依赖 ${name} 的版本约束非法：${constraintText}`,
          file
        )
      )
      graphComplete = false
      continue
    }

    const locked = packagesByName.get(name)
    if (locked === undefined) {
      diagnostics.push(
        lockfileDiagnostic(
          "E3058",
          `lockfile 缺少清单依赖：${name}`,
          file
        )
      )
      graphComplete = false
      continue
    }

    const version = lockedVersion(locked.version)
    if (
      version === undefined ||
      !satisfiesVersionConstraint(version, constraint)
    ) {
      diagnostics.push(
        lockfileDiagnostic(
          "E3058",
          `锁定版本 ${name}@${locked.version} 不满足约束 ${constraintText}`,
          file
        )
      )
    }
  }

  const visited = new Set<string>()
  const queue = Object.keys(manifest.dependencies).sort(compareStrings)
  const reportedEdges = new Set<string>()

  while (queue.length > 0) {
    const name = queue.shift() as string
    if (visited.has(name)) {
      continue
    }

    const locked = packagesByName.get(name)
    if (locked === undefined) {
      continue
    }
    visited.add(name)

    for (const [dependencyName, dependencyVersion] of Object.entries(
      locked.dependencies
    )) {
      const edgeKey = `${name}->${dependencyName}`
      if (reportedEdges.has(edgeKey)) {
        continue
      }
      reportedEdges.add(edgeKey)

      const target = packagesByName.get(dependencyName)
      if (target === undefined) {
        diagnostics.push(
          lockfileDiagnostic(
            "E3059",
            `包 ${name} 的依赖 ${dependencyName} 未写入 lockfile`,
            file
          )
        )
        graphComplete = false
        continue
      }

      const expectedVersion = lockedVersion(dependencyVersion)
      const actualVersion = lockedVersion(target.version)
      if (
        expectedVersion === undefined ||
        actualVersion === undefined ||
        compareSemanticVersions(expectedVersion, actualVersion) !== 0
      ) {
        diagnostics.push(
          lockfileDiagnostic(
            "E3059",
            `包 ${name} 依赖 ${dependencyName}@${dependencyVersion}，` +
              `但 lockfile 锁定为 ${target.version}`,
            file
          )
        )
      }

      queue.push(dependencyName)
    }
  }

  if (graphComplete) {
    for (const entry of lockfile.packages) {
      if (!visited.has(entry.name)) {
        diagnostics.push(
          lockfileDiagnostic(
            "E3059",
            `lockfile 包含清单依赖图之外的包：${entry.name}`,
            file
          )
        )
      }
    }
  }

  return diagnostics
}
