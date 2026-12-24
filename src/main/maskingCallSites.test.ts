import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'

// "Hide patient names" depends on every screen call site masking what it shows, and there are no
// component tests. This reads the renderer's source instead: a path or file-name value may reach
// JSX text, `title`, `aria-label`, `alt` or `placeholder` only through `<Masked>` or a mask call.
// It judges values by their names, following local constants and `.map` parameters within a file;
// a value handed to another component under a neutral prop name (`label`) is not followed.

const RENDERER = resolve(__dirname, '../renderer/src')

const SHOWN_ATTRIBUTES = new Set(['title', 'aria-label', 'alt', 'placeholder'])
// Error text from the main process often carries a path, so `…error`/`err` values count too (F49).
const SENSITIVE_NAME = /(path|paths|filename|filenames|patientname|patientnames|foldername|foldernames|folder|folders|dir|dirs|directory|error|errors|err|playlistname|playlistnames|groupname|packagename|message|messages)$/i
const SENSITIVE_EXACT = new Set(['destination', 'dest', 'copyTo', 'suggestedCopyTo', 'discRoot', 'dicomRoot', 'dicomFallbackRoot', 'sourceLabel', 'skipped', 'localName', 'importedName'])
/** File names held under a neutral property name. */
const SENSITIVE_PROPERTY: Record<string, RegExp> = { 'components/Converter/index.tsx': /^(s|single)\.label$/ }
/**
 * Calls whose result is safe to show: anything named for masking, these wrappers around it, and
 * `folderNameProblem`, which answers with fixed messages.
 */
const MASKS = new Set(['shownSource', 'errorWithoutPaths', 'folderNameProblem'])
const YES_NO_METHODS = new Set(['includes', 'startsWith', 'endsWith', 'some', 'every', 'test', 'has', 'indexOf', 'findIndex'])
const CALLBACK_METHODS = new Set(['map', 'flatMap', 'filter', 'forEach'])

const MASKED_TREE = "From the store's `patients`, whose names are already masked (storeRules.ts, displayedPatients)."

/** Sites that are safe as they stand: `file: expression` and why. */
const ALLOWED: Record<string, string> = {
  'ProjectorWindow.tsx: headerText?.fileName': 'Masked in the main process before it reaches the projector (projectorHeader.ts, CR-6).',
  'components/FileListPanel.tsx: patient.name': MASKED_TREE,
  'components/Stage.tsx: patient?.name': MASKED_TREE,
  'components/Playlists/AddVideosModal.tsx: g.name': MASKED_TREE,
  'components/SidePanel/Search.tsx: patient.name': MASKED_TREE,
  'components/SidePanel/VideoNotes.tsx: g.name': MASKED_TREE,
}

// A yes/no flag such as `hidePatientNames` holds no name.
const isSensitive = (name: string): boolean => !/^(hide|show|has|is)[A-Z]/.test(name) && (SENSITIVE_NAME.test(name) || SENSITIVE_EXACT.has(name))

interface Leak {
  line: number
  expression: string
}

const calledName = (call: ts.CallExpression): string =>
  ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : ts.isIdentifier(call.expression) ? call.expression.text : ''

const isMaskCall = (call: ts.CallExpression): boolean => /mask/i.test(calledName(call)) || MASKS.has(calledName(call))

function contains(node: ts.Node, test: (n: ts.Node) => boolean): boolean {
  return test(node) || !!ts.forEachChild(node, (child) => contains(child, test) || undefined)
}

/** The declaration `id` refers to: a constant or parameter of an enclosing scope in the same file. */
function declarationOf(id: ts.Identifier): ts.VariableDeclaration | ts.ParameterDeclaration | null {
  const named = (name: ts.BindingName): boolean => ts.isIdentifier(name) && name.text === id.text
  for (let scope: ts.Node = id.parent; scope; scope = scope.parent) {
    if (ts.isFunctionLike(scope)) {
      const parameter = scope.parameters.find((p) => named(p.name))
      if (parameter) return parameter
    }
    if (ts.isBlock(scope) || ts.isSourceFile(scope)) {
      for (const statement of scope.statements) {
        if (!ts.isVariableStatement(statement)) continue
        const found = statement.declarationList.declarations.find((d) => named(d.name))
        if (found) return found
      }
    }
  }
  return null
}

/** What a function expression can give back. */
function returned(fn: ts.ArrowFunction | ts.FunctionExpression): ts.Expression[] {
  if (!ts.isBlock(fn.body)) return [fn.body]
  const out: ts.Expression[] = []
  const walk = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return
    if (ts.isReturnStatement(node) && node.expression) out.push(node.expression)
    ts.forEachChild(node, walk)
  }
  walk(fn.body)
  return out
}

/** The unmasked path or file-name values that `expression` would put on screen. */
function unmasked(expression: ts.Expression, file: string, seen: Set<ts.Node>): ts.Node[] {
  const of = (e: ts.Expression): ts.Node[] => unmasked(e, file, seen)

  if (ts.isParenthesizedExpression(expression) || ts.isNonNullExpression(expression) || ts.isAsExpression(expression) || ts.isAwaitExpression(expression)) {
    return of(expression.expression)
  }
  if (ts.isConditionalExpression(expression)) return [...of(expression.whenTrue), ...of(expression.whenFalse)]
  if (ts.isBinaryExpression(expression)) {
    const operator = expression.operatorToken.kind
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.CommaToken) return of(expression.right)
    if (
      operator === ts.SyntaxKind.BarBarToken ||
      operator === ts.SyntaxKind.QuestionQuestionToken ||
      operator === ts.SyntaxKind.PlusToken
    ) {
      return [...of(expression.left), ...of(expression.right)]
    }
    return []
  }
  if (ts.isTemplateExpression(expression)) return expression.templateSpans.flatMap((span) => of(span.expression))
  if (ts.isArrayLiteralExpression(expression)) return expression.elements.flatMap(of)
  if (ts.isElementAccessExpression(expression)) return of(expression.expression)
  if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) return returned(expression).flatMap(of)
  if (ts.isPropertyAccessExpression(expression)) {
    // `playlist.name`, `node.name`: a playlist, group or package name can hold a patient's (NT40).
    return expression.name.text === 'name' || isSensitive(expression.name.text) || SENSITIVE_PROPERTY[file]?.test(expression.getText()) ? [expression] : []
  }
  if (ts.isCallExpression(expression)) {
    if (isMaskCall(expression)) return []
    const method = calledName(expression)
    const out: ts.Node[] = []
    if (ts.isPropertyAccessExpression(expression.expression)) {
      if (YES_NO_METHODS.has(method)) return []
      // `list.map((x) => <li/>)` shows the elements (checked on their own), not the list.
      const rendersElements =
        CALLBACK_METHODS.has(method) && expression.arguments.some((a) => contains(a, (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)))
      if (!rendersElements) out.push(...of(expression.expression.expression))
    }
    return [...out, ...expression.arguments.flatMap(of)]
  }
  if (ts.isIdentifier(expression)) {
    const declaration = declarationOf(expression)
    if (declaration && !seen.has(declaration)) {
      seen.add(declaration)
      try {
        if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
          if (of(declaration.initializer).length > 0) return [expression]
          if (contains(declaration.initializer, (n) => ts.isCallExpression(n) && isMaskCall(n))) return []
          if (ts.isStringLiteralLike(declaration.initializer)) return []
        }
        if (ts.isParameter(declaration)) {
          const call = declaration.parent.parent
          if (
            ts.isCallExpression(call) &&
            ts.isPropertyAccessExpression(call.expression) &&
            CALLBACK_METHODS.has(call.expression.name.text) &&
            declaration.parent.parameters[0] === declaration &&
            of(call.expression.expression).length > 0
          ) {
            return [expression]
          }
        }
      } finally {
        seen.delete(declaration)
      }
    }
    return isSensitive(expression.text) ? [expression] : []
  }
  return []
}

/** Every unmasked value shown by the TSX in `source` (`file` is relative to the renderer's `src`). */
function findLeaks(file: string, source: string): Leak[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const leaks: Leak[] = []
  const report = (expression: ts.Expression): void => {
    for (const node of unmasked(expression, file, new Set())) {
      leaks.push({ line: tree.getLineAndCharacterOfPosition(expression.getStart()).line + 1, expression: node.getText() })
    }
  }
  const walk = (node: ts.Node): void => {
    if (ts.isJsxExpression(node) && node.expression) {
      const parent = node.parent
      const child = ts.isJsxElement(parent) || ts.isJsxFragment(parent)
      const shownAttribute = ts.isJsxAttribute(parent) && SHOWN_ATTRIBUTES.has(parent.name.getText())
      if (child || shownAttribute) report(node.expression)
    }
    ts.forEachChild(node, walk)
  }
  walk(tree)
  return leaks
}

const rendererFiles = (readdirSync(RENDERER, { recursive: true }) as string[])
  .map((name) => name.replace(/\\/g, '/'))
  .filter((name) => name.endsWith('.tsx'))

describe('patient-name masking at screen call sites', () => {
  it('shows no path or file name unmasked', () => {
    expect(rendererFiles.length).toBeGreaterThan(20)
    const used = new Set<string>()
    const found = rendererFiles.flatMap((file) =>
      findLeaks(file, readFileSync(join(RENDERER, file), 'utf8')).flatMap((leak) => {
        const key = `${file}: ${leak.expression}`
        if (!(key in ALLOWED)) return [`${file}:${leak.line} shows ${leak.expression} unmasked`]
        used.add(key)
        return []
      })
    )
    expect(found).toEqual([])
    // An entry that no longer matches anything would silently excuse the next one like it.
    expect(Object.keys(ALLOWED).filter((key) => !used.has(key))).toEqual([])
  })

  const check = (body: string): string[] => findLeaks('x.tsx', body).map((l) => `${l.line}:${l.expression}`)

  it('catches a bare value, naming its line', () => {
    expect(check('const a = (r) => (\n  <div>\n    {r.fileName}\n  </div>\n)')).toEqual(['3:r.fileName'])
  })

  it('catches the shown attributes, templates, fallbacks and method results', () => {
    for (const body of [
      '<b title={r.filePath} />',
      '<img alt={r.fileName} />',
      '<input placeholder={folderPath} />',
      '<b aria-label={`Open ${r.fileName}`} />',
      "<b>{r.folderPath ?? 'none'}</b>",
      "<b>{ok && job.outputPath.split('/').pop()}</b>",
      '<b>{baseName(r.filePath)}</b>',
      '<b>{c.patientName}</b>',
      '<b title={c.folderName} />',
      '<b>{folderNames[0]}</b>'
    ]) {
      expect(check(body), body).toHaveLength(1)
    }
  })

  it('catches playlist, group, package and message values (NT40)', () => {
    for (const body of [
      '<b>{playlist.name}</b>',
      '<b title={node.name ?? ""} />',
      '<b>Playing: {props.playlistName}</b>',
      '<b>{result.packageName}</b>',
      '<b>{groupName}</b>',
      '<b>{undoToast.message}</b>'
    ]) {
      expect(check(body), body).toHaveLength(1)
      expect(check(body.replace(/\{([^"].*?)\}(?=<| )/, '{mask($1)}')), `masked ${body}`).toHaveLength(0)
    }
  })

  it('follows local constants and list callbacks', () => {
    expect(check('function A(r) { const shown = r.fileName; return <b>{shown}</b> }')).toHaveLength(1)
    expect(check('const a = <ul>{s.recentExportFolders.slice(1).map((f) => <li key={f} title={f}>{f}</li>)}</ul>')).toHaveLength(2)
  })

  it('accepts masked values, and values that are only tested or not shown', () => {
    for (const body of [
      '<b><Masked text={r.fileName} /></b>',
      '<b title={mask(r.filePath)}>{maskForDisplay(r.fileName)}</b>',
      'function A(r) { const shown = mask(r.folderPath); return <b>{shown}</b> }',
      "<b>{r.filePath ? 'Chosen' : 'None'}</b>",
      '<b>{paths.length} {r.fileName === other && 1}</b>',
      '<img src={toFileUrl(r.filePath)} key={r.filePath} onClick={() => open(r.filePath)} />'
    ]) {
      expect(check(body), body).toEqual([])
    }
  })
})
