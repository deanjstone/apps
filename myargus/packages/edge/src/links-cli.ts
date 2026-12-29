import { runLinks } from './run-links'

const result = runLinks(process.argv.slice(2), process.env.INIT_CWD ?? process.cwd())
process.stdout.write(result.stdout)
process.stderr.write(result.stderr)
process.exitCode = result.exitCode
