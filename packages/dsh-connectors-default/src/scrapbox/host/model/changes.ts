import type {
  RawChange,
  RawDeleteChange,
  RawInsertChange,
  RawUpdateChange,
  ScrapboxLine,
} from "../scrapbox/answers"

export function bodyLines(value: string | undefined): readonly string[] {
  if (value === undefined || value === "") return []
  return value.split(/\r?\n/)
}

export function textLines(value: string): readonly string[] {
  return value.split(/\r?\n/)
}

export function changeCounts(changes: readonly RawChange[]): {
  readonly added: number
  readonly updated: number
  readonly removed: number
} {
  let added = 0
  let updated = 0
  let removed = 0
  for (const change of changes) {
    if ("deleted" in change) continue
    if ("_insert" in change) added += 1
    else if ("_update" in change) updated += 1
    else removed += 1
  }
  return { added, updated, removed }
}

function matchesOf(
  base: readonly ScrapboxLine[],
  next: readonly string[],
): readonly (readonly [number, number])[] {
  const rows = base.length
  const columns = next.length
  const table: number[][] = Array.from({ length: rows + 1 }, () =>
    Array.from({ length: columns + 1 }, () => 0),
  )
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      table[row][column] =
        base[row].text === next[column]
          ? table[row + 1][column + 1] + 1
          : Math.max(table[row + 1][column], table[row][column + 1])
    }
  }
  const matches: (readonly [number, number])[] = []
  let row = 0
  let column = 0
  while (row < rows && column < columns) {
    if (base[row].text === next[column]) {
      matches.push([row, column])
      row += 1
      column += 1
    } else if (table[row + 1][column] >= table[row][column + 1]) {
      row += 1
    } else {
      column += 1
    }
  }
  matches.push([rows, columns])
  return matches
}

export function computeChanges(
  base: readonly ScrapboxLine[],
  next: readonly string[],
  newLineId: () => string,
): readonly RawChange[] {
  const changes: RawChange[] = []
  let previousBase = -1
  let previousNext = -1
  for (const [baseMatch, nextMatch] of matchesOf(base, next)) {
    const baseGap = base.slice(previousBase + 1, baseMatch)
    const nextGap = next.slice(previousNext + 1, nextMatch)
    const paired = Math.min(baseGap.length, nextGap.length)
    for (let index = 0; index < paired; index += 1) {
      const change: RawUpdateChange = {
        _update: baseGap[index].id,
        lines: { text: nextGap[index] },
      }
      changes.push(change)
    }
    for (let index = paired; index < baseGap.length; index += 1) {
      const change: RawDeleteChange = { _delete: baseGap[index].id }
      changes.push(change)
    }
    const anchor = baseMatch < base.length ? base[baseMatch].id : "_end"
    for (let index = paired; index < nextGap.length; index += 1) {
      const change: RawInsertChange = {
        _insert: anchor,
        lines: { id: newLineId(), text: nextGap[index] },
      }
      changes.push(change)
    }
    previousBase = baseMatch
    previousNext = nextMatch
  }
  return changes
}

export function newPageChanges(
  title: string,
  body: readonly string[],
  newLineId: () => string,
): readonly RawChange[] {
  return computeChanges([], [title, ...body], newLineId)
}

export function appendChanges(
  lines: readonly string[],
  newLineId: () => string,
): readonly RawChange[] {
  return lines.map(
    (text): RawInsertChange => ({
      _insert: "_end",
      lines: { id: newLineId(), text },
    }),
  )
}

export function insertAfterChanges(
  pageLines: readonly ScrapboxLine[],
  after: number,
  lines: readonly string[],
  newLineId: () => string,
): readonly RawChange[] {
  if (!Number.isSafeInteger(after) || after < 1 || after > pageLines.length) {
    throw new Error(`after must be from 1 to ${pageLines.length}, the page's line count`)
  }
  const anchor = after === pageLines.length ? "_end" : pageLines[after].id
  return lines.map(
    (text): RawInsertChange => ({
      _insert: anchor,
      lines: { id: newLineId(), text },
    }),
  )
}

export function replaceBodyChanges(
  pageLines: readonly ScrapboxLine[],
  body: readonly string[],
  newLineId: () => string,
): readonly RawChange[] {
  const title = pageLines[0]?.text ?? ""
  return computeChanges(pageLines, [title, ...body], newLineId)
}
