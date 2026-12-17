interface DiffLine {
  text: string
  hasNewline: boolean
}

type DiffOpType = "equal" | "delete" | "insert"

interface DiffOp {
  type: DiffOpType
  line: DiffLine
}

interface AnnotatedDiffOp extends DiffOp {
  oldLine: number
  newLine: number
}

interface HunkRange {
  start: number
  end: number
}

function splitLines(text: string): DiffLine[] {
  const lines: DiffLine[] = []
  let start = 0

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "\n") {
      lines.push({
        text: text.slice(start, index),
        hasNewline: true
      })
      start = index + 1
    }
  }

  if (start < text.length) {
    lines.push({
      text: text.slice(start),
      hasNewline: false
    })
  }

  return lines
}

function linesEqual(left: DiffLine, right: DiffLine): boolean {
  return (
    left.text === right.text &&
    left.hasNewline === right.hasNewline
  )
}

function computeDiffOps(
  oldLines: DiffLine[],
  newLines: DiffLine[]
): DiffOp[] {
  const oldCount = oldLines.length
  const newCount = newLines.length
  const lcs: Uint32Array[] = Array.from(
    { length: oldCount + 1 },
    () => new Uint32Array(newCount + 1)
  )

  for (
    let oldIndex = oldCount - 1;
    oldIndex >= 0;
    oldIndex -= 1
  ) {
    for (
      let newIndex = newCount - 1;
      newIndex >= 0;
      newIndex -= 1
    ) {
      if (linesEqual(oldLines[oldIndex], newLines[newIndex])) {
        lcs[oldIndex][newIndex] =
          lcs[oldIndex + 1][newIndex + 1] + 1
      } else {
        lcs[oldIndex][newIndex] = Math.max(
          lcs[oldIndex + 1][newIndex],
          lcs[oldIndex][newIndex + 1]
        )
      }
    }
  }

  const ops: DiffOp[] = []
  let oldIndex = 0
  let newIndex = 0

  while (oldIndex < oldCount && newIndex < newCount) {
    if (linesEqual(oldLines[oldIndex], newLines[newIndex])) {
      ops.push({
        type: "equal",
        line: oldLines[oldIndex]
      })
      oldIndex += 1
      newIndex += 1
      continue
    }

    if (
      lcs[oldIndex + 1][newIndex] >=
      lcs[oldIndex][newIndex + 1]
    ) {
      ops.push({
        type: "delete",
        line: oldLines[oldIndex]
      })
      oldIndex += 1
      continue
    }

    ops.push({
      type: "insert",
      line: newLines[newIndex]
    })
    newIndex += 1
  }

  while (oldIndex < oldCount) {
    ops.push({
      type: "delete",
      line: oldLines[oldIndex]
    })
    oldIndex += 1
  }

  while (newIndex < newCount) {
    ops.push({
      type: "insert",
      line: newLines[newIndex]
    })
    newIndex += 1
  }

  return ops
}

function annotateOps(ops: DiffOp[]): AnnotatedDiffOp[] {
  const annotated: AnnotatedDiffOp[] = []
  let oldLine = 1
  let newLine = 1

  for (const op of ops) {
    annotated.push({
      ...op,
      oldLine,
      newLine
    })

    if (op.type !== "insert") {
      oldLine += 1
    }
    if (op.type !== "delete") {
      newLine += 1
    }
  }

  return annotated
}

function buildHunkRanges(
  ops: AnnotatedDiffOp[]
): HunkRange[] {
  const ranges: HunkRange[] = []
  const context = 3

  for (
    let index = 0;
    index < ops.length;
    index += 1
  ) {
    if (ops[index].type === "equal") {
      continue
    }

    const start = Math.max(0, index - context)
    const end = Math.min(ops.length, index + context + 1)
    const previous = ranges[ranges.length - 1]

    if (previous !== undefined && start <= previous.end) {
      previous.end = Math.max(previous.end, end)
    } else {
      ranges.push({ start, end })
    }
  }

  return ranges
}

export function createUnifiedDiff(
  file: string,
  oldText: string,
  newText: string
): string {
  const oldLines = splitLines(oldText)
  const newLines = splitLines(newText)
  const ops = computeDiffOps(oldLines, newLines)
  const annotated = annotateOps(ops)
  const ranges = buildHunkRanges(annotated)

  if (ranges.length === 0) {
    return ""
  }

  const output = [`--- ${file}`, `+++ ${file}`]

  for (const range of ranges) {
    const hunk = annotated.slice(range.start, range.end)
    const oldCount = hunk.filter(
      (op) => op.type !== "insert"
    ).length
    const newCount = hunk.filter(
      (op) => op.type !== "delete"
    ).length
    let oldStart = hunk[0].oldLine
    let newStart = hunk[0].newLine

    if (oldCount === 0) {
      oldStart = Math.max(0, oldStart - 1)
    }
    if (newCount === 0) {
      newStart = Math.max(0, newStart - 1)
    }

    output.push(
      `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`
    )

    for (const op of hunk) {
      const prefix =
        op.type === "equal"
          ? " "
          : op.type === "delete"
            ? "-"
            : "+"
      output.push(`${prefix}${op.line.text}`)

      if (!op.line.hasNewline) {
        output.push("\\ No newline at end of file")
      }
    }
  }

  return `${output.join("\n")}\n`
}
