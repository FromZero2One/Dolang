import type { EnvHost } from "../core/vm.ts"

export interface EnvPermissionOptions {
  all: boolean
  names: readonly string[]
}

export function createEnvHost(
  options: EnvPermissionOptions
): EnvHost {
  const allowed = new Set(options.names)
  return {
    get(name) {
      if (!options.all && !allowed.has(name)) {
        return {
          ok: false,
          code: "permission_denied",
          message: `未授权读取环境变量：${name}`
        }
      }
      const value = process.env[name]
      if (value === undefined) {
        return {
          ok: false,
          code: "not_found",
          message: `环境变量不存在：${name}`
        }
      }
      return { ok: true, value }
    }
  }
}
