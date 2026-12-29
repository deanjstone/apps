// The guard behind the turbo `test` cache. Reads `turbo run test --dry=json` on
// stdin and, for every workspace, scans its test code (test files, vitest config and the
// helpers under test/) for string literals that point at an existing file or directory
// outside the workspace. Each such file must be one of the task's hash inputs, or a cache
// hit could replay a pass for a tree where the thing the test reads has changed.
//
// A literal starting with `./` or `../` is read from the file's own directory (__dirname,
// import.meta.url, import.meta.glob); any other from the workspace and the repo root (a
// root the test joins itself). A leading `!` (a glob exclusion) is dropped. `${...}` in a template becomes `*`, so `../${app}/src/App.tsx`
// is checked as `../*/src/App.tsx`. A literal that would expand to a bare `*` under the
// root (a fully dynamic path) cannot be checked and is skipped.
//
// Also: a workspace dependency with no `build` script has nothing for `^build` to hash, so
// its source (`src/`) must be an input of every dependent (`<pkg>: depends on <dep>, whose
// src/ is not hashed`).
//
// Prints one line per violation: `<package>: <test file> reads <path>`. Exit 0 always;
// the bats test asserts the output is empty. Usage: node test-reads-outside-inputs.mjs < dry.json
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.argv[2] ?? process.cwd())
const dry = JSON.parse(readFileSync(0, 'utf8'))

const SCANNED = /(\.test\.[cm]?[jt]sx?|vitest\.config\.[cm]?[jt]s)$|[\\/]test[\\/][^\\/]+\.[cm]?[jt]sx?$/
const LITERAL = /(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g

const isPathLike = (text) => /[/.]/.test(text) && !/\s/.test(text) && !/^(https?:|node:|@|#)/.test(text)
const onlyDots = (text) => text.split('/').every((part) => part === '' || part === '.' || part === '..')

const exists = (file) => {
  try {
    return statSync(file)
  } catch {
    return undefined
  }
}

const SKIP_DIRS = new Set(['node_modules', 'dist', '.turbo', 'coverage', '.git', '.wrangler'])

// Every file under `dir`, node_modules and build output pruned.
const walk = (dir) => {
  const entry = exists(dir)
  if (!entry) return []
  if (!entry.isDirectory()) return [dir]
  return readdirSync(dir, { withFileTypes: true }).flatMap((child) =>
    SKIP_DIRS.has(child.name) ? [] : walk(path.join(dir, child.name)),
  )
}

// Every file a literal can mean from `base`, directories expanded to what is under them.
const expand = (base, literal) => {
  const pattern = literal.replace(/\$\{[^}]*\}/g, '*')
  if (onlyDots(pattern)) return []
  const target = path.resolve(base, pattern)
  const globAt = target.search(/[*?[{]/)
  if (globAt === -1) return walk(target)
  const prefix = target.slice(0, target.lastIndexOf(path.sep, globAt) + 1)
  if (prefix === root + path.sep || prefix === path.sep) return []
  return walk(prefix).filter((file) => path.matchesGlob(file, target) || path.matchesGlob(file, `${target}/**`))
}

const problems = []
const directories = new Map(dry.tasks.map((task) => [task.package, path.resolve(root, task.directory)]))
for (const task of dry.tasks.filter((t) => t.task === 'test')) {
  const workspace = path.resolve(root, task.directory)
  const inputs = new Set(Object.keys(task.inputs).map((key) => path.resolve(workspace, key)))
  const manifest = JSON.parse(readFileSync(path.join(workspace, 'package.json'), 'utf8'))
  for (const [name, range] of Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })) {
    const dependencyDir = directories.get(name)
    if (!String(range).startsWith('workspace:') || !dependencyDir) continue
    const dependencyManifest = JSON.parse(readFileSync(path.join(dependencyDir, 'package.json'), 'utf8'))
    if (dependencyManifest.scripts?.build) continue
    const hashed = [...inputs].some((input) => input.startsWith(path.join(dependencyDir, 'src') + path.sep))
    if (!hashed) problems.push(`${task.package}: depends on ${name}, whose src/ is not hashed`)
  }
  const sources = walk(workspace)
    .map((file) => path.relative(workspace, file))
    .filter((rel) => SCANNED.test(rel))
  for (const rel of sources) {
    const file = path.join(workspace, rel)
    const text = readFileSync(file, 'utf8')
    for (const [, , literal] of text.matchAll(LITERAL)) {
      const spelled = literal.replace(/^!/, '')
      if (!isPathLike(spelled) || spelled.startsWith('/')) continue
      const seen = new Set()
      const bases = /^\.\.?\//.test(spelled) ? [path.dirname(file)] : [workspace, root]
      for (const base of bases) {
        for (const hit of expand(base, spelled)) {
          const inside = hit === workspace || hit.startsWith(workspace + path.sep)
          if (inside || seen.has(hit) || hit.split(path.sep).includes('node_modules')) continue
          seen.add(hit)
          if (!inputs.has(hit)) problems.push(`${task.package}: ${rel} reads ${path.relative(root, hit)}`)
        }
      }
    }
  }
}
console.log([...new Set(problems)].sort().join('\n'))
