import * as vscode from 'vscode'

export interface ChunkRange {
  startLine: number
  endLine: number
  begIndent: number
  endIndent: number
  hasError: boolean
}

interface Pair {
  char: string
  openLine: number
  openCol: number
  closeLine: number
  closeCol: number
  unmatched: boolean
}

interface ArrowToken {
  line: number
  char: number
}

interface ScanResult {
  pairs: Pair[]
  arrows: ArrowToken[]
  arrowRanges: ChunkRange[]
  indents: number[]
  blank: boolean[]
}

const INDENT_LANGUAGES = new Set([
  'python',
  'yaml',
  'ruby',
  'coffeescript',
  'julia',
  'nim',
  'elm',
  'fsharp',
  'livescript',
  'makefile',
  'dockerfile',
  'perl',
  'r',
  'tcl',
  'abap',
  'cobol',
  'vb',
  'vbscript',
  'haskell',
])

const HASH_COMMENT_LANGUAGES = new Set([
  'python',
  'yaml',
  'ruby',
  'bash',
  'shellscript',
  'perl',
  'r',
  'toml',
  'julia',
  'makefile',
  'dockerfile',
  'powershell',
  'ini',
  'tcl',
])

const DASH_COMMENT_LANGUAGES = new Set(['sql', 'lua', 'haskell', 'elm', 'ada', 'elixir', 'apex'])
const PERCENT_COMMENT_LANGUAGES = new Set(['matlab', 'erlang', 'latex', 'tex'])
const SEMI_COMMENT_LANGUAGES = new Set(['lisp', 'scheme', 'clojure', 'asm', 'ini'])

const BLOCK_COMMENT_LANGUAGES = new Set([
  'c',
  'cpp',
  'csharp',
  'java',
  'javascript',
  'javascriptreact',
  'typescript',
  'typescriptreact',
  'go',
  'rust',
  'kotlin',
  'swift',
  'php',
  'scala',
  'css',
  'scss',
  'less',
  'jsonc',
  'sql',
  'groovy',
  'dart',
  'solidity',
  'zig',
  'vue',
])

const REGEX_LANGUAGES = new Set(['javascript', 'javascriptreact', 'typescript', 'typescriptreact'])

const CLOSERS: Record<string, string> = { '}': '{', ']': '[', ')': '(' }

export function visualIndent(line: string, tabSize: number): number {
  let col = 0
  for (let i = 0; i < line.length; i++) {
    if (line[i] === ' ') {
      col++
    } else if (line[i] === '\t') {
      col += tabSize - (col % tabSize)
    } else {
      break
    }
  }
  return col
}

export function charAtVisualColumn(
  line: string,
  column: number,
  tabSize: number,
): string | undefined {
  let visual = 0
  for (let i = 0; i < line.length; i++) {
    if (visual >= column) {
      return line[i]
    }
    visual += line[i] === '\t' ? tabSize - (visual % tabSize) : 1
  }
  return undefined
}

export function columnToCharIndex(line: string, column: number, tabSize: number): number {
  let visual = 0
  let i = 0
  while (i < line.length && visual < column) {
    visual += line[i] === '\t' ? tabSize - (visual % tabSize) : 1
    i++
  }
  return i
}

function lineCommentMarker(languageId: string): string | undefined {
  if (HASH_COMMENT_LANGUAGES.has(languageId)) {
    return '#'
  }
  if (DASH_COMMENT_LANGUAGES.has(languageId)) {
    return '--'
  }
  if (PERCENT_COMMENT_LANGUAGES.has(languageId)) {
    return '%'
  }
  if (SEMI_COMMENT_LANGUAGES.has(languageId)) {
    return ';'
  }
  if (BLOCK_COMMENT_LANGUAGES.has(languageId)) {
    return '//'
  }
  return undefined
}

type ScannerState =
  | { kind: 'normal' }
  | { kind: 'lineComment' }
  | { kind: 'blockComment' }
  | { kind: 'string'; quote: string; triple: boolean }
  | { kind: 'regex'; inClass: boolean }

function scanDocument(document: vscode.TextDocument, tabSize: number): ScanResult {
  const lineCount = document.lineCount
  const pairs: Pair[] = []
  const arrows: ArrowToken[] = []
  const stack: Pair[] = []
  const indents = Array.from({ length: lineCount }, () => 0)
  const blank = Array.from({ length: lineCount }, () => false)
  const languageId = document.languageId
  const lineComment = lineCommentMarker(languageId)
  const blockComments = BLOCK_COMMENT_LANGUAGES.has(languageId)
  const regexLiterals = REGEX_LANGUAGES.has(languageId)
  let state: ScannerState = { kind: 'normal' }
  let regexAllowed = true

  for (let line = 0; line < lineCount; line++) {
    const text = document.lineAt(line).text
    blank[line] = text.trim().length === 0
    indents[line] = blank[line] ? Number.POSITIVE_INFINITY : visualIndent(text, tabSize)

    if (state.kind === 'lineComment') {
      state = { kind: 'normal' }
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i]

      if (state.kind === 'lineComment') {
        continue
      }
      if (state.kind === 'blockComment') {
        if (ch === '*' && text[i + 1] === '/') {
          state = { kind: 'normal' }
          i++
        }
        continue
      }
      if (state.kind === 'string') {
        if (state.triple) {
          if (text.startsWith(state.quote.repeat(3), i)) {
            state = { kind: 'normal' }
            i += 2
          }
        } else if (ch === '\\') {
          i++
        } else if (ch === state.quote) {
          state = { kind: 'normal' }
        }
        regexAllowed = false
        continue
      }
      if (state.kind === 'regex') {
        if (ch === '\\') {
          i++
        } else if (ch === '[') {
          state.inClass = true
        } else if (ch === ']') {
          state.inClass = false
        } else if (ch === '/' && !state.inClass) {
          state = { kind: 'normal' }
        }
        regexAllowed = false
        continue
      }

      if (blockComments && ch === '/' && text[i + 1] === '*') {
        state = { kind: 'blockComment' }
        i++
        continue
      }
      if (lineComment && text.startsWith(lineComment, i)) {
        state = { kind: 'lineComment' }
        i += lineComment.length - 1
        continue
      }
      if (regexLiterals && ch === '/' && regexAllowed) {
        state = { kind: 'regex', inClass: false }
        continue
      }
      if (
        ch === '"' ||
        ch === "'" ||
        (ch === '`' &&
          (languageId === 'typescript' ||
            languageId === 'javascript' ||
            languageId === 'typescriptreact' ||
            languageId === 'javascriptreact'))
      ) {
        const triple = languageId === 'python' && text.startsWith(ch.repeat(3), i)
        state = { kind: 'string', quote: ch, triple }
        if (triple) {
          i += 2
        }
        regexAllowed = false
        continue
      }

      if (text.startsWith('=>', i)) {
        arrows.push({ line, char: i })
        i++
        regexAllowed = true
        continue
      }
      if (ch === '{' || ch === '[' || ch === '(') {
        const pair: Pair = {
          char: ch,
          openLine: line,
          openCol: i,
          closeLine: -1,
          closeCol: -1,
          unmatched: false,
        }
        stack.push(pair)
        pairs.push(pair)
        regexAllowed = true
        continue
      }
      if (CLOSERS[ch]) {
        const expected = CLOSERS[ch]
        let matchIndex = -1
        for (let j = stack.length - 1; j >= 0; j--) {
          if (stack[j].char === expected) {
            matchIndex = j
            break
          }
        }
        if (matchIndex >= 0) {
          for (let j = matchIndex + 1; j < stack.length; j++) {
            stack[j].unmatched = true
          }
          const pair = stack[matchIndex]
          pair.closeLine = line
          pair.closeCol = i
          stack.length = matchIndex
        }
        regexAllowed = false
        continue
      }

      if (!/\s/.test(ch)) {
        regexAllowed =
          /[=(,:;!?&|[{+\-*%^~<>]/.test(ch) ||
          /^(return|throw|case|yield|await|of|in|typeof|void|delete|new|else|do)$/.test(
            text.slice(Math.max(0, i - 6), i).trim(),
          )
      }
    }
  }

  for (const pair of stack) {
    pair.closeLine = lineCount - 1
    pair.unmatched = true
  }

  return {
    pairs,
    arrows,
    arrowRanges: buildArrowRanges(document, pairs, arrows, indents, blank),
    indents,
    blank,
  }
}

function findBodyStart(
  document: vscode.TextDocument,
  line: number,
  col: number,
): { line: number; col: number; char: string } | undefined {
  for (let l = line; l < document.lineCount; l++) {
    const text = document.lineAt(l).text
    let c = l === line ? col : 0
    while (c < text.length && (text[c] === ' ' || text[c] === '\t')) {
      c++
    }
    if (c < text.length) {
      return { line: l, col: c, char: text[c] }
    }
  }
  return undefined
}

function buildArrowRanges(
  document: vscode.TextDocument,
  pairs: Pair[],
  arrows: ArrowToken[],
  indents: number[],
  blank: boolean[],
): ChunkRange[] {
  if (arrows.length === 0) {
    return []
  }
  const pairByOpen = new Map<string, Pair>()
  const pairByClose = new Map<string, Pair>()
  for (const pair of pairs) {
    pairByOpen.set(`${pair.openLine}:${pair.openCol}`, pair)
    pairByClose.set(`${pair.closeLine}:${pair.closeCol}`, pair)
  }

  const ranges: ChunkRange[] = []
  for (const arrow of arrows) {
    const body = findBodyStart(document, arrow.line, arrow.char + 2)
    if (!body) {
      continue
    }
    let endLine = -1
    let hasError = false
    if (body.char === '{' || body.char === '(' || body.char === '[') {
      const pair = pairByOpen.get(`${body.line}:${body.col}`)
      if (pair) {
        endLine = pair.closeLine
        hasError = pair.unmatched
      }
    } else {
      const arrowIndent = indents[arrow.line]
      const relevant = pairs.filter(
        (pair) => !pair.unmatched && pair.openLine >= arrow.line && pair.closeLine > pair.openLine,
      )
      endLine = body.line
      for (let j = body.line; j < document.lineCount; j++) {
        let outer: Pair | undefined
        for (const pair of relevant) {
          if (
            pair.openLine <= j &&
            j <= pair.closeLine &&
            (!outer || pair.closeLine > outer.closeLine)
          ) {
            outer = pair
          }
        }
        if (outer) {
          endLine = outer.closeLine
          j = outer.closeLine
        } else {
          endLine = j
        }
        if (document.lineAt(endLine).text.trim().endsWith(';')) {
          break
        }
        let next = endLine + 1
        while (next < document.lineCount && blank[next]) {
          next++
        }
        if (
          next >= document.lineCount ||
          (Number.isFinite(arrowIndent) && indents[next] <= arrowIndent)
        ) {
          break
        }
      }
    }
    if (endLine < 0) {
      continue
    }

    let startLine = arrow.line
    const prefix = document.lineAt(arrow.line).text.slice(0, arrow.char).trimEnd()
    if (prefix.endsWith(')')) {
      const paren = pairByClose.get(`${arrow.line}:${prefix.length - 1}`)
      if (paren && paren.openLine < startLine) {
        startLine = paren.openLine
      }
    }
    if (endLine <= startLine) {
      continue
    }
    ranges.push({
      startLine,
      endLine,
      begIndent: indents[startLine],
      endIndent: indents[endLine],
      hasError,
    })
  }
  return ranges
}

const cache = new WeakMap<vscode.TextDocument, { version: number; result: ScanResult }>()

function getScanResult(document: vscode.TextDocument, tabSize: number): ScanResult {
  const cached = cache.get(document)
  if (cached && cached.version === document.version) {
    return cached.result
  }
  const result = scanDocument(document, tabSize)
  cache.set(document, { version: document.version, result })
  return result
}

export function clearChunkCache(document: vscode.TextDocument): void {
  cache.delete(document)
}

function isBlockHeader(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) {
    return false
  }
  return (
    /:\s*(#.*)?$/.test(trimmed) ||
    /^\s*(def|class|if|elif|else|for|while|try|except|finally|with|do|begin|case)\b/.test(trimmed)
  )
}

function findIndentChunk(
  document: vscode.TextDocument,
  scan: ScanResult,
  cursorLine: number,
): ChunkRange | undefined {
  const cursorIndent = scan.indents[cursorLine]
  if (!Number.isFinite(cursorIndent)) {
    return undefined
  }

  let header = -1
  if (isBlockHeader(document.lineAt(cursorLine).text)) {
    header = cursorLine
  } else {
    for (let i = cursorLine - 1; i >= 0; i--) {
      if (scan.indents[i] < cursorIndent) {
        header = i
        break
      }
    }
  }
  if (header < 0) {
    return undefined
  }

  const blockIndent = scan.indents[header]
  if (!Number.isFinite(blockIndent)) {
    return undefined
  }

  let endLine = header
  for (let i = header + 1; i < document.lineCount; i++) {
    if (scan.blank[i]) {
      continue
    }
    if (scan.indents[i] > blockIndent) {
      endLine = i
    } else {
      break
    }
  }
  if (endLine <= header) {
    return undefined
  }

  return {
    startLine: header,
    endLine,
    begIndent: blockIndent,
    endIndent: scan.indents[endLine],
    hasError: false,
  }
}

function findBraceChunks(
  document: vscode.TextDocument,
  scan: ScanResult,
  cursorLine: number,
  tabSize: number,
): ChunkRange[] {
  const result: ChunkRange[] = []
  for (const pair of scan.pairs) {
    const endLine = pair.closeLine
    if (pair.openLine <= cursorLine && endLine >= cursorLine && endLine > pair.openLine) {
      result.push({
        startLine: pair.openLine,
        endLine,
        begIndent: visualIndent(document.lineAt(pair.openLine).text, tabSize),
        endIndent: visualIndent(document.lineAt(endLine).text, tabSize),
        hasError: pair.unmatched,
      })
    }
  }
  return result
}

function pickInnermost(candidates: ChunkRange[]): ChunkRange | undefined {
  let best: ChunkRange | undefined
  for (const candidate of candidates) {
    if (
      !best ||
      candidate.startLine > best.startLine ||
      (candidate.startLine === best.startLine && candidate.endLine < best.endLine)
    ) {
      best = candidate
    }
  }
  return best
}

export function findChunk(
  document: vscode.TextDocument,
  cursorLine: number,
  tabSize: number,
): ChunkRange | undefined {
  const scan = getScanResult(document, tabSize)
  const block = pickInnermost([
    ...findBraceChunks(document, scan, cursorLine, tabSize),
    ...scan.arrowRanges.filter(
      (range) => range.startLine <= cursorLine && cursorLine <= range.endLine,
    ),
  ])
  if (INDENT_LANGUAGES.has(document.languageId)) {
    return findIndentChunk(document, scan, cursorLine) ?? block
  }
  return block ?? findIndentChunk(document, scan, cursorLine)
}
