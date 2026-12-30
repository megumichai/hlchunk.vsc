import * as vscode from 'vscode'

import { clearChunkCache, findChunk } from './chunk.js'
import { Config, getConfig } from './config.js'
import { buildDecorations, createDecorationSet, DecorationSet } from './render.js'

let enabled = getConfig().enabled
let decorations: DecorationSet = createDecorationSet(getConfig())
let timer: NodeJS.Timeout | undefined
const fileSizes = new WeakMap<vscode.TextDocument, { version: number; bytes: number }>()

function getFileSize(document: vscode.TextDocument): number {
  const cached = fileSizes.get(document)
  if (cached && cached.version === document.version) {
    return cached.bytes
  }
  const bytes = Buffer.byteLength(document.getText(), 'utf8')
  fileSizes.set(document, { version: document.version, bytes })
  return bytes
}

function updateEditor(editor: vscode.TextEditor, config: Config): void {
  const document = editor.document
  if (
    !enabled ||
    !config.enabled ||
    config.excludeLanguages.includes(document.languageId) ||
    getFileSize(document) > config.maxFileSize
  ) {
    editor.setDecorations(decorations.normal, [])
    editor.setDecorations(decorations.error, [])
    return
  }

  let visibleStart = Number.POSITIVE_INFINITY
  let visibleEnd = -1
  for (const range of editor.visibleRanges) {
    visibleStart = Math.min(visibleStart, range.start.line)
    visibleEnd = Math.max(visibleEnd, range.end.line)
  }
  if (visibleEnd < 0) {
    return
  }

  const tabSize = typeof editor.options.tabSize === 'number' ? editor.options.tabSize : 4
  const chunk = findChunk(document, editor.selection.active.line, tabSize)
  const options = chunk ? buildDecorations(editor, chunk, config, visibleStart, visibleEnd) : []
  const error = chunk?.hasError ?? false
  editor.setDecorations(decorations.normal, error ? [] : options)
  editor.setDecorations(decorations.error, error ? options : [])
}

function updateAll(): void {
  for (const editor of vscode.window.visibleTextEditors) {
    updateEditor(editor, getConfig(editor.document.uri))
  }
}

function scheduleUpdate(): void {
  if (timer) {
    clearTimeout(timer)
    timer = undefined
  }
  const delay = getConfig().delay
  if (delay <= 0) {
    updateAll()
    return
  }
  timer = setTimeout(() => {
    timer = undefined
    updateAll()
  }, delay)
}

function clearAll(): void {
  for (const editor of vscode.window.visibleTextEditors) {
    editor.setDecorations(decorations.normal, [])
    editor.setDecorations(decorations.error, [])
  }
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    decorations,
    vscode.commands.registerCommand('hlchunk.enable', () => {
      enabled = true
      updateAll()
    }),
    vscode.commands.registerCommand('hlchunk.disable', () => {
      enabled = false
      clearAll()
    }),
    vscode.commands.registerCommand('hlchunk.toggle', () => {
      enabled = !enabled
      if (enabled) {
        updateAll()
      } else {
        clearAll()
      }
    }),
    vscode.window.onDidChangeActiveTextEditor(scheduleUpdate),
    vscode.window.onDidChangeTextEditorSelection(scheduleUpdate),
    vscode.window.onDidChangeTextEditorVisibleRanges(scheduleUpdate),
    vscode.workspace.onDidChangeTextDocument((event) => {
      clearChunkCache(event.document)
      scheduleUpdate()
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      clearChunkCache(document)
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('hlchunk')) {
        return
      }
      const config = getConfig()
      if (event.affectsConfiguration('hlchunk.enabled')) {
        enabled = config.enabled
      }
      decorations.dispose()
      decorations = createDecorationSet(config)
      updateAll()
    }),
  )

  updateAll()
}

export function deactivate(): void {
  if (timer) {
    clearTimeout(timer)
    timer = undefined
  }
  decorations.dispose()
}
