export interface Span {
  file: string
  line: number
  column: number
  length: number
}

export interface SourcePosition {
  /** JavaScript 字符串下标，用于切片。 */
  offset: number
  /** Unicode 码点偏移，用于计算规范要求的 span 长度。 */
  codePointOffset: number
  line: number
  column: number
}

export function countCodePoints(text: string): number {
  let count = 0
  for (const _ of text) {
    count += 1
  }
  return count
}

export function makeSpan(
  file: string,
  start: SourcePosition,
  end: SourcePosition
): Span {
  const length = end.codePointOffset - start.codePointOffset
  return {
    file,
    line: start.line,
    column: start.column,
    length: length < 0 ? 0 : length
  }
}
