import { runPlan } from './run'

const result = await runPlan(process.argv.slice(2), { env: process.env })
process.stdout.write(result.stdout)
process.stderr.write(result.stderr)
process.exitCode = result.exitCode
