import { runComplete } from './run-complete'

const result = runComplete(process.argv.slice(2), process.env.INIT_CWD ?? process.cwd())
process.stdout.write(result.stdout)
process.stderr.write(result.stderr)
process.exitCode = result.exitCode
