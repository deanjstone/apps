// Evaluates one job's job-level `if:` from .github/workflows/ci.yml against a context
// given as JSON (argv[3]: {github, needs, cancelled}) and prints "true" or "false".
// The expressions use only operators, contains(), join(), cancelled() and property
// reads, so they run as JavaScript once `commits.*.id` is spelled as a map. Handles a
// folded `if: >-` block and a one-line `if: ${{ … }}`. Not a general Actions evaluator.
import { readFileSync } from 'node:fs'

const [workflowPath, jobName, contextJson] = process.argv.slice(2)
const text = readFileSync(workflowPath, 'utf8')
const job = text.split(new RegExp(`^ {2}${jobName}:\\n`, 'm'))[1]?.split(/^ {2}[a-z-]+:\n/m)[0]
const folded = job?.match(/^ {4}if: >-\n((?: {6}.*\n)+)/m)
const oneLine = job?.match(/^ {4}if: \$\{\{ (.*) \}\}$/m)
const raw = folded ? folded[1] : oneLine?.[1]
if (!raw) {
  console.error(`the ${jobName} job has no job-level \`if:\``)
  process.exit(2)
}
const expression = raw
  .split('\n')
  .map((line) => line.trim())
  .join(' ')
  .replaceAll('github.event.commits.*.id', 'github.event.commits.map((commit) => commit.id)')
  .replace(/\.(deploy-[a-z]+)/g, '["$1"]')

const contains = (haystack, needle) => String(haystack).toLowerCase().includes(String(needle).toLowerCase())
const join = (items, separator = ',') => items.join(separator)
const { github, needs = {}, cancelled: wasCancelled = false } = JSON.parse(contextJson)
const cancelled = () => wasCancelled
const result = new Function('github', 'needs', 'contains', 'join', 'cancelled', `return (${expression})`)(
  github,
  needs,
  contains,
  join,
  cancelled,
)
console.log(result ? 'true' : 'false')
