import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
  writeSync
} from "node:fs"
import {
  basename,
  dirname,
  join,
  resolve,
  sep
} from "node:path"
import { TextDecoder } from "node:util"
import type {
  FileHost,
  FileHostResult
} from "../core/vm.ts"

export interface FsPermissionOptions {
  readAll: boolean
  readPaths: readonly string[]
  writeAll: boolean
  writePaths: readonly string[]
}

interface AllowedPath {
  path: string
  isDirectory: boolean
}

interface PermissionPolicy {
  all: boolean
  paths: readonly AllowedPath[]
}

const UTF8_DECODER = new TextDecoder("utf-8", {
  fatal: true,
  ignoreBOM: true
})

// 目标可能尚不存在：对最近存在的祖先做 realpath，再拼回剩余段，
// 这样授权目录内的符号链接无法把访问带到目录外。
function canonicalizePath(path: string): string {
  const absolute = resolve(path)
  let current = absolute
  const remainder: string[] = []
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) {
      break
    }
    remainder.unshift(basename(current))
    current = parent
  }
  let real = current
  try {
    real = realpathSync(current)
  } catch {
    real = current
  }
  return remainder.length === 0
    ? real
    : join(real, ...remainder)
}

function createPolicy(
  all: boolean,
  paths: readonly string[]
): PermissionPolicy {
  const allowed: AllowedPath[] = paths.map((path) => {
    const canonical = canonicalizePath(path)
    let isDirectory = false
    try {
      isDirectory = statSync(canonical).isDirectory()
    } catch {
      isDirectory = false
    }
    return {
      path: canonical,
      isDirectory
    }
  })
  return { all, paths: allowed }
}

function isInsideDirectory(
  target: string,
  directory: string
): boolean {
  const prefix = directory.endsWith(sep)
    ? directory
    : `${directory}${sep}`
  return target.startsWith(prefix)
}

function isAllowed(
  target: string,
  policy: PermissionPolicy
): boolean {
  if (policy.all) {
    return true
  }
  for (const allowed of policy.paths) {
    if (target === allowed.path) {
      return true
    }
    if (
      allowed.isDirectory &&
      isInsideDirectory(target, allowed.path)
    ) {
      return true
    }
  }
  return false
}

function permissionDenied<T>(
  path: string
): FileHostResult<T> {
  return {
    ok: false,
    kind: "error",
    code: "permission_denied",
    message: `没有访问权限：${path}`
  }
}

function mapFsError<T>(
  error: unknown,
  path: string
): FileHostResult<T> {
  const code =
    error !== null &&
    typeof error === "object" &&
    "code" in error
      ? String(
          (error as { code?: unknown }).code ?? ""
        )
      : ""
  if (code === "ENOENT") {
    return {
      ok: false,
      kind: "error",
      code: "not_found",
      message: `文件不存在：${path}`
    }
  }
  if (code === "EACCES" || code === "EPERM") {
    return {
      ok: false,
      kind: "error",
      code: "permission_denied",
      message: `操作系统拒绝访问：${path}`
    }
  }
  const detail =
    error instanceof Error
      ? error.message
      : String(error)
  return {
    ok: false,
    kind: "error",
    code: "io_error",
    message: `文件操作失败：${detail}`
  }
}

export function createFileHost(
  options: FsPermissionOptions
): FileHost {
  const readPolicy = createPolicy(
    options.readAll,
    options.readPaths
  )
  const writePolicy = createPolicy(
    options.writeAll,
    options.writePaths
  )
  const handles = new Map<number, number>()
  const closedHandles = new Set<number>()
  let nextHandle = 1

  function registerHandle(
    fd: number
  ): FileHostResult<number> {
    const handle = nextHandle
    nextHandle += 1
    handles.set(handle, fd)
    return { ok: true, value: handle }
  }

  function resolveAllowedPath(
    path: string,
    policy: PermissionPolicy
  ): string | undefined {
    const target = canonicalizePath(path)
    return isAllowed(target, policy)
      ? target
      : undefined
  }

  return {
    openRead(path) {
      const target = resolveAllowedPath(
        path,
        readPolicy
      )
      if (target === undefined) {
        return permissionDenied(path)
      }
      try {
        const fd = openSync(target, "r")
        return registerHandle(fd)
      } catch (error) {
        return mapFsError(error, path)
      }
    },
    openWrite(path) {
      const target = resolveAllowedPath(
        path,
        writePolicy
      )
      if (target === undefined) {
        return permissionDenied(path)
      }
      try {
        const fd = openSync(target, "w")
        return registerHandle(fd)
      } catch (error) {
        return mapFsError(error, path)
      }
    },
    readAll(handle) {
      const fd = handles.get(handle)
      if (fd === undefined) {
        return { ok: false, kind: "invalid_handle" }
      }
      let buffer: Buffer
      try {
        buffer = readFileSync(fd)
      } catch (error) {
        return mapFsError(error, "")
      }
      try {
        return {
          ok: true,
          value: UTF8_DECODER.decode(buffer)
        }
      } catch {
        return {
          ok: false,
          kind: "error",
          code: "invalid_utf8",
          message: "文件内容不是合法的 UTF-8"
        }
      }
    },
    writeAll(handle, text) {
      const fd = handles.get(handle)
      if (fd === undefined) {
        return { ok: false, kind: "invalid_handle" }
      }
      const buffer = Buffer.from(text, "utf8")
      try {
        let written = 0
        while (written < buffer.length) {
          written += writeSync(
            fd,
            buffer,
            written,
            buffer.length - written
          )
        }
        return { ok: true, value: written }
      } catch (error) {
        return mapFsError(error, "")
      }
    },
    close(handle) {
      const fd = handles.get(handle)
      if (fd === undefined) {
        if (closedHandles.has(handle)) {
          return { ok: true, value: true }
        }
        return { ok: false, kind: "invalid_handle" }
      }
      try {
        closeSync(fd)
      } catch (error) {
        return mapFsError(error, "")
      }
      handles.delete(handle)
      closedHandles.add(handle)
      return { ok: true, value: true }
    },
    exists(path) {
      const target = resolveAllowedPath(
        path,
        readPolicy
      )
      if (target === undefined) {
        return permissionDenied(path)
      }
      return {
        ok: true,
        value: existsSync(target)
      }
    }
  }
}
