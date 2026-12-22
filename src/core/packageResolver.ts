import type { Diagnostic } from "./diagnostics.ts"
import {
  compareSemanticVersions,
  parseSemanticVersion,
  parseVersionConstraint,
  satisfiesVersionConstraint
} from "./manifest.ts"
import type {
  PackageManifest,
  SemanticVersion,
  VersionConstraint
} from "./manifest.ts"
import {
  isValidRegistrySource,
  isValidSha256Checksum
} from "./lockfile.ts"
import type {
  LockedPackage,
  PackageLockfile
} from "./lockfile.ts"
import { isValidPackageName } from "./names.ts"

export interface PackageRelease {
  name: string
  version: string
  source: string
  checksum: string
  dependencies: Readonly<Record<string, string>>
}

export type PackageResolverResult =
  | {
      ok: true
      lockfile: PackageLockfile
      diagnostics: Diagnostic[]
    }
  | {
      ok: false
      diagnostics: Diagnostic[]
    }

interface Candidate {
  release: PackageRelease
  version: SemanticVersion
}

interface Requirement {
  constraint: VersionConstraint
  text: string
  requester: string
}

type ConstraintMap = Map<string, Requirement[]>

interface SolveFailure {
  constraints: ConstraintMap
  packageName: string
}

type SolveOutcome =
  | {
      ok: true
      selected: Map<string, Candidate>
    }
  | {
      ok: false
      failure: SolveFailure
    }

function resolverDiagnostic(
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

function cloneConstraints(
  constraints: ConstraintMap
): ConstraintMap {
  const result: ConstraintMap = new Map()
  for (const [name, requirements] of constraints) {
    result.set(name, [...requirements])
  }
  return result
}

function validateCatalog(
  catalog: readonly PackageRelease[],
  file: string
): {
  ok: true
  releasesByName: Map<string, Candidate[]>
} | {
  ok: false
  diagnostics: Diagnostic[]
} {
  const diagnostics: Diagnostic[] = []
  const releasesByName = new Map<string, Candidate[]>()
  const seenIdentities = new Set<string>()

  for (const release of catalog) {
    let valid = true

    if (!isValidPackageName(release.name)) {
      diagnostics.push(
        resolverDiagnostic(
          "E3057",
          `可用包目录包含非法包名：${release.name}`,
          file
        )
      )
      valid = false
    }

    const version = parseSemanticVersion(release.version)
    if (version === undefined) {
      diagnostics.push(
        resolverDiagnostic(
          "E3057",
          `可用包 ${release.name} 的版本非法：${release.version}`,
          file
        )
      )
      valid = false
    }

    if (!isValidRegistrySource(release.source)) {
      diagnostics.push(
        resolverDiagnostic(
          "E3057",
          `可用包 ${release.name}@${release.version} 的来源非法`,
          file
        )
      )
      valid = false
    }

    if (!isValidSha256Checksum(release.checksum)) {
      diagnostics.push(
        resolverDiagnostic(
          "E3057",
          `可用包 ${release.name}@${release.version} 的校验和非法`,
          file
        )
      )
      valid = false
    }

    for (const [dependencyName, constraintText] of Object.entries(
      release.dependencies
    )) {
      if (!isValidPackageName(dependencyName)) {
        diagnostics.push(
          resolverDiagnostic(
            "E3057",
            `可用包 ${release.name}@${release.version} 的依赖包名非法：${dependencyName}`,
            file
          )
        )
        valid = false
        continue
      }

      if (parseVersionConstraint(constraintText) === undefined) {
        diagnostics.push(
          resolverDiagnostic(
            "E3058",
            `可用包 ${release.name}@${release.version} 对 ${dependencyName} 的版本约束非法：${constraintText}`,
            file
          )
        )
        valid = false
        continue
      }

      if (dependencyName === release.name) {
        diagnostics.push(
          resolverDiagnostic(
            "E3059",
            `可用包不能依赖自身：${release.name}@${release.version}`,
            file
          )
        )
        valid = false
      }
    }

    if (!valid || version === undefined) {
      continue
    }

    const identity = `${release.name}@${release.version}`
    if (seenIdentities.has(identity)) {
      diagnostics.push(
        resolverDiagnostic(
          "E3059",
          `可用包目录重复记录包身份：${identity}`,
          file
        )
      )
      continue
    }
    seenIdentities.add(identity)

    const candidates = releasesByName.get(release.name) ?? []
    candidates.push({ release, version })
    releasesByName.set(release.name, candidates)
  }

  if (diagnostics.length > 0) {
    return {
      ok: false,
      diagnostics
    }
  }

  for (const candidates of releasesByName.values()) {
    candidates.sort((left, right) =>
      compareSemanticVersions(right.version, left.version)
    )
  }

  return {
    ok: true,
    releasesByName
  }
}

function solve(
  constraints: ConstraintMap,
  selected: Map<string, Candidate>,
  releasesByName: Map<string, Candidate[]>
): SolveOutcome {
  for (const [name, candidate] of selected) {
    const requirements = constraints.get(name) ?? []
    if (
      requirements.some(
        (requirement) =>
          !satisfiesVersionConstraint(
            candidate.version,
            requirement.constraint
          )
      )
    ) {
      return {
        ok: false,
        failure: {
          constraints,
          packageName: name
        }
      }
    }
  }

  const unresolved = [...constraints.keys()]
    .filter((name) => !selected.has(name))
    .sort(compareStrings)
  if (unresolved.length === 0) {
    return {
      ok: true,
      selected
    }
  }

  const name = unresolved[0]
  const requirements = constraints.get(name) ?? []
  const candidates = (releasesByName.get(name) ?? []).filter(
    (candidate) =>
      requirements.every((requirement) =>
        satisfiesVersionConstraint(
          candidate.version,
          requirement.constraint
        )
      )
  )

  if (candidates.length === 0) {
    return {
      ok: false,
      failure: {
        constraints,
        packageName: name
      }
    }
  }

  let lastFailure: SolveFailure | undefined
  for (const candidate of candidates) {
    const nextSelected = new Map(selected)
    nextSelected.set(name, candidate)
    const nextConstraints = cloneConstraints(constraints)
    let valid = true

    for (const [dependencyName, constraintText] of Object.entries(
      candidate.release.dependencies
    )) {
      const constraint = parseVersionConstraint(constraintText)
      if (constraint === undefined) {
        valid = false
        break
      }

      const dependencyRequirements =
        nextConstraints.get(dependencyName) ?? []
      dependencyRequirements.push({
        constraint,
        text: constraintText,
        requester:
          `${candidate.release.name}@${candidate.release.version}`
      })
      nextConstraints.set(
        dependencyName,
        dependencyRequirements
      )

      const selectedDependency =
        nextSelected.get(dependencyName)
      if (
        selectedDependency !== undefined &&
        !satisfiesVersionConstraint(
          selectedDependency.version,
          constraint
        )
      ) {
        lastFailure = {
          constraints: nextConstraints,
          packageName: dependencyName
        }
        valid = false
        break
      }
    }

    if (!valid) {
      continue
    }

    const result = solve(
      nextConstraints,
      nextSelected,
      releasesByName
    )
    if (result.ok) {
      return result
    }
    lastFailure = result.failure
  }

  return {
    ok: false,
    failure: lastFailure ?? {
      constraints,
      packageName: name
    }
  }
}

function resolutionDiagnostic(
  failure: SolveFailure,
  releasesByName: Map<string, Candidate[]>,
  file: string
): Diagnostic {
  const name = failure.packageName
  const requirements = failure.constraints.get(name) ?? []
  const releases = releasesByName.get(name) ?? []

  if (releases.length === 0) {
    return resolverDiagnostic(
      "E3058",
      `找不到依赖 ${name} 的可用版本`,
      file
    )
  }

  const hasSatisfyingRelease = releases.some((candidate) =>
    requirements.every((requirement) =>
      satisfiesVersionConstraint(
        candidate.version,
        requirement.constraint
      )
    )
  )

  if (requirements.length > 1 && !hasSatisfyingRelease) {
    const details = requirements
      .map(
        (requirement) =>
          `${requirement.requester} 要求 ${requirement.text}`
      )
      .join("；")
    return resolverDiagnostic(
      "E3059",
      `包 ${name} 的版本约束冲突：${details}`,
      file
    )
  }

  return resolverDiagnostic(
    "E3058",
    `没有满足依赖 ${name} 版本约束的可用版本`,
    file
  )
}

export function resolvePackageGraph(
  manifest: PackageManifest,
  catalog: readonly PackageRelease[],
  file: string
): PackageResolverResult {
  const validated = validateCatalog(catalog, file)
  if (!validated.ok) {
    return validated
  }

  const constraints: ConstraintMap = new Map()
  for (const [name, constraintText] of Object.entries(
    manifest.dependencies
  )) {
    if (!isValidPackageName(name)) {
      return {
        ok: false,
        diagnostics: [
          resolverDiagnostic(
            "E3057",
            `依赖包名非法：${name}`,
            file
          )
        ]
      }
    }

    if (name === manifest.name) {
      return {
        ok: false,
        diagnostics: [
          resolverDiagnostic(
            "E3059",
            `包不能依赖自身：${manifest.name}`,
            file
          )
        ]
      }
    }

    const constraint = parseVersionConstraint(constraintText)
    if (constraint === undefined) {
      return {
        ok: false,
        diagnostics: [
          resolverDiagnostic(
            "E3058",
            `依赖 ${name} 的版本约束非法：${constraintText}`,
            file
          )
        ]
      }
    }

    constraints.set(name, [
      {
        constraint,
        text: constraintText,
        requester: manifest.name
      }
    ])
  }

  const solved = solve(
    constraints,
    new Map(),
    validated.releasesByName
  )
  if (!solved.ok) {
    return {
      ok: false,
      diagnostics: [
        resolutionDiagnostic(
          solved.failure,
          validated.releasesByName,
          file
        )
      ]
    }
  }

  const packages: LockedPackage[] = []
  for (const candidate of solved.selected.values()) {
    const dependencies: Record<string, string> = {}
    for (const dependencyName of Object.keys(
      candidate.release.dependencies
    ).sort(compareStrings)) {
      const dependency = solved.selected.get(dependencyName)
      if (dependency === undefined) {
        return {
          ok: false,
          diagnostics: [
            resolverDiagnostic(
              "E3059",
              `依赖 ${dependencyName} 未被解析`,
              file
            )
          ]
        }
      }
      dependencies[dependencyName] = dependency.release.version
    }

    packages.push({
      name: candidate.release.name,
      version: candidate.release.version,
      source: candidate.release.source,
      checksum: candidate.release.checksum,
      dependencies
    })
  }

  packages.sort((left, right) =>
    compareStrings(left.name, right.name)
  )

  return {
    ok: true,
    lockfile: {
      schemaVersion: 1,
      packages
    },
    diagnostics: []
  }
}
