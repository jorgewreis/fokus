/**
 * Gera `apps/law-api/openapi.json` da composição real das rotas, sem banco: `npm run openapi:law-api`.
 * O teste test/openapi.test.ts falha quando o arquivo versionado difere do que as rotas declaram.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildOpenApiDocument } from '../src/openapi-document.js';

const target = fileURLToPath(new URL('../openapi.json', import.meta.url));
const document = await buildOpenApiDocument();
writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
console.log(`openapi.json: ${Object.keys(document.paths ?? {}).length} caminhos gravados em ${target}`);
