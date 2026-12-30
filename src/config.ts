import * as vscode from 'vscode'

export interface Chars {
  leftTop: string
  horizontalLine: string
  verticalLine: string
  leftBottom: string
  leftArrow: string
  rightArrow: string
}

export interface Config {
  enabled: boolean
  color: string
  errorColor: string
  chars: Chars
  straight: boolean
  delay: number
  maxFileSize: number
  excludeLanguages: string[]
}

export const DEFAULT_CHARS: Chars = {
  leftTop: '╭',
  horizontalLine: '─',
  verticalLine: '│',
  leftBottom: '╰',
  leftArrow: '─',
  rightArrow: '>',
}

export function getConfig(uri?: vscode.Uri): Config {
  const cfg = vscode.workspace.getConfiguration('hlchunk', uri)
  return {
    enabled: cfg.get<boolean>('enabled', true),
    color: cfg.get<string>('color', '#806d9c'),
    errorColor: cfg.get<string>('errorColor', '#c21f30'),
    chars: { ...DEFAULT_CHARS, ...cfg.get<Partial<Chars>>('chars', {}) },
    straight: cfg.get<boolean>('straight', false),
    delay: cfg.get<number>('delay', 40),
    maxFileSize: cfg.get<number>('maxFileSize', 1048576),
    excludeLanguages: cfg.get<string[]>('excludeLanguages', [
      'markdown',
      'plaintext',
      'log',
      'git-commit',
    ]),
  }
}
