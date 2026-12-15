import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

// O relatório pode ser um JSON do Vitest ou uma pasta com um JSON por suíte (o runner roda cada uma em processo próprio).
const [report, ...specs] = process.argv.slice(2);
const reports = statSync(report).isDirectory()
  ? readdirSync(report).filter((name) => name.endsWith('.json')).map((name) => join(report, name))
  : [report];
const results = new Map(reports.flatMap((file) => JSON.parse(readFileSync(file, 'utf8')).testResults)
  .map((suite) => [resolve(suite.name), suite.assertionResults]));
const omitted = [];
for (const spec of specs) {
  const assertions = results.get(resolve('apps/law-api', spec)) ?? [];
  const passed = assertions.filter((result) => result.status === 'passed').length;
  const failed = assertions.filter((result) => result.status === 'failed').length;
  const skipped = assertions.length - passed - failed;
  console.log(`${spec}: ${passed} passaram, ${failed} falharam, ${skipped} ignorados`);
  if (passed + failed === 0) omitted.push(spec);
}
if (omitted.length > 0) {
  console.error(`Specs sem cenários executados: ${omitted.join(', ')}`);
  process.exitCode = 1;
}
