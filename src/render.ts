import * as vscode from 'vscode'

import { ChunkRange, charAtVisualColumn } from './chunk.js'
import { Config } from './config.js'

const OVERLAY_STYLE =
  'none; display: inline-block; width: 0; white-space: pre; transform: translateX(-0.5ch);'

export interface DecorationSet {
  normal: vscode.TextEditorDecorationType
  error: vscode.TextEditorDecorationType
  dispose(): void
}

export function createDecorationSet(config: Config): DecorationSet {
  const create = (color: string): vscode.TextEditorDecorationType =>
    vscode.window.createTextEditorDecorationType({
      before: { color, textDecoration: OVERLAY_STYLE },
    })

  const normal = create(config.color)
  const error = create(config.errorColor)
  return {
    normal,
    error,
    dispose() {
      normal.dispose()
      error.dispose()
    },
  }
}

function connector(width: number, corner: string, line: string, arrow: string): string {
  if (width <= 1) {
    return corner
  }
  return corner + line.repeat(width - 2) + arrow
}

export function buildDecorations(
  editor: vscode.TextEditor,
  chunk: ChunkRange,
  config: Config,
  visibleStart: number,
  visibleEnd: number,
): vscode.DecorationOptions[] {
  const document = editor.document
  const tabSize = typeof editor.options.tabSize === 'number' ? editor.options.tabSize : 4
  const startCol = config.straight
    ? Math.max(Math.min(chunk.begIndent, chunk.endIndent), 0)
    : Math.max(Math.min(chunk.begIndent, chunk.endIndent) - tabSize, 0)
  const { chars } = config
  const options: vscode.DecorationOptions[] = []

  const add = (line: number, anchorCol: number, text: string): void => {
    if (line < visibleStart || line > visibleEnd) {
      return
    }
    const lineText = document.lineAt(line).text
    const col = Math.min(anchorCol, lineText.length)
    const padding = ' '.repeat(Math.max(0, anchorCol - col))
    const range = new vscode.Range(line, col, line, col)
    options.push({ range, renderOptions: { before: { contentText: padding + text } } })
  }

  if (!config.straight && chunk.begIndent > startCol) {
    add(
      chunk.startLine,
      startCol,
      connector(chunk.begIndent - startCol, chars.leftTop, chars.horizontalLine, chars.leftArrow),
    )
  }

  const from = Math.max(chunk.startLine + 1, visibleStart)
  const to = Math.min(chunk.endLine - 1, visibleEnd)
  for (let line = from; line <= to; line++) {
    const lineText = document.lineAt(line).text
    const at = charAtVisualColumn(lineText, startCol, tabSize)
    if (at !== undefined && at !== ' ' && at !== '\t') {
      continue
    }
    add(line, startCol, chars.verticalLine)
  }

  if (!config.straight && chunk.endIndent > startCol) {
    add(
      chunk.endLine,
      startCol,
      connector(
        chunk.endIndent - startCol,
        chars.leftBottom,
        chars.horizontalLine,
        chars.rightArrow,
      ),
    )
  }

  return options
}
