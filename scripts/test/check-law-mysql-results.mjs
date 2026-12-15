import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [report, ...specs] = process.argv.slice(2);
const { testResults } = JSON.parse(readFileSync(report, 'utf8'));
const results = new Map(testResults.map((suite) => [resolve(suite.name), suite.assertionResults]));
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
