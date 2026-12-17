import { randomUUID } from "node:crypto"
import {
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs"
import { basename, dirname, join } from "node:path"
import { TextDecoder } from "node:util"
import type { Diagnostic } from "../core/diagnostics.ts"

export interface SourceFileReadSuccess {
  ok: true
  file: string
  text: string
  hadBom: boolean
}

export interface SourceFileReadFailure {
  ok: false
  diagnostic: Diagnostic
}

export type SourceFileReadResult =
  | SourceFileReadSuccess
  | SourceFileReadFailure

export interface SourceFileWriteSuccess {
  ok: true
}

export interface SourceFileWriteFailure {
  ok: false
  diagnostic: Diagnostic
}

export type SourceFileWriteResult =
  | SourceFileWriteSuccess
  | SourceFileWriteFailure

function readFailure(filePath: string, message: string): SourceFileReadFailure {
  return {
    ok: false,
    diagnostic: {
      code: "E5001",
      severity: "error",
      message,
      file: filePath,
      line: 1,
      column: 1,
      length: 0,
      hint: "确认路径存在、是普通文件且编码为 UTF-8"
    }
  }
}

export function readSourceFile(filePath: string): SourceFileReadResult {
  let stats
  try {
    stats = statSync(filePath)
  } catch {
    return readFailure(filePath, `文件不存在或不可读：${filePath}`)
  }

  if (!stats.isFile()) {
    return readFailure(filePath, `路径不是普通文件：${filePath}`)
  }

  let buffer: Buffer
  try {
    buffer = readFileSync(filePath)
  } catch {
    return readFailure(filePath, `文件不可读：${filePath}`)
  }

  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer)
  } catch {
    return readFailure(filePath, `文件不是有效的 UTF-8 编码：${filePath}`)
  }

  const hadBom =
    buffer.length >= 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf
  if (hadBom) {
    text = text.startsWith("\uFEFF")
      ? text.slice(1)
      : text
  }

  return {
    ok: true,
    file: filePath,
    text,
    hadBom
  }
}

function writeFailure(
  filePath: string,
  message: string
): SourceFileWriteFailure {
  return {
    ok: false,
    diagnostic: {
      code: "E5001",
      severity: "error",
      message,
      file: filePath,
      line: 1,
      column: 1,
      length: 0,
      hint: "确认文件可写且目录存在"
    }
  }
}

export function writeSourceFileAtomic(
  filePath: string,
  text: string
): SourceFileWriteResult {
  const directory = dirname(filePath)
  const tempPath = join(
    directory,
    `.${basename(filePath)}.${process.pid}.${randomUUID()}.tmp`
  )

  try {
    writeFileSync(tempPath, text, "utf8")
    renameSync(tempPath, filePath)
    return { ok: true }
  } catch {
    try {
      unlinkSync(tempPath)
    } catch {
      // 临时文件可能尚未创建，忽略清理失败。
    }
    return writeFailure(
      filePath,
      `文件写入失败：${filePath}`
    )
  }
}
