#!/usr/bin/env node

import { readFileSync } from "node:fs"
import { runCli } from "./app.ts"
import { startReplCli } from "./repl.ts"

function readStdinIfPiped(
  argv: readonly string[]
): string | undefined {
  if (argv[0] !== "run" && argv[0] !== "test") {
    return undefined
  }
  if (process.stdin.isTTY === true) {
    return undefined
  }
  try {
    return readFileSync(0, "utf8")
  } catch {
    return undefined
  }
}

const argv = process.argv.slice(2)

if (argv[0] === "repl") {
  process.exitCode = await startReplCli(argv)
} else {
  const result = runCli(argv, {
    stdin: readStdinIfPiped(argv)
  })

  if (result.stdout.length > 0) {
    process.stdout.write(result.stdout)
  }

  if (result.stderr.length > 0) {
    process.stderr.write(result.stderr)
  }

  process.exitCode = result.exitCode
}
