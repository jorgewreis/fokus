import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildOpenApiDocument } from '../src/openapi-document.js';
import { LAW_API_VERSION, OTHER_TAG, registerOpenApi, tagFor } from '../src/openapi.js';
import { registerSecurityHeaders } from '../src/observability.js';

describe('OpenAPI da law-api', () => {
  it('etiqueta cada rota pelo módulo, pelo recurso do espaço de trabalho ou do processo', () => {
    expect(tagFor('/people/:id')).toBe('Pessoas');
    expect(tagFor('/workspaces/:spaceId/expeditions/:expeditionId')).toBe('Expedições');
    expect(tagFor('/processes/:cnj/consultations')).toBe('Consultas aos tribunais');
    expect(tagFor('/processes')).toBe('Processos');
    expect(tagFor('/workspaces')).toBe('Espaço de trabalho');
    expect(tagFor('/health/live')).toBe('Saúde');
    expect(tagFor('/home/settings')).toBe('Início');
    expect(tagFor('/nada')).toBe(OTHER_TAG);
  });

  it('o openapi.json versionado é o que as rotas declaram (regrave com npm run openapi:law-api)', async () => {
    const document = await buildOpenApiDocument();
    expect(document.openapi).toBe('3.1.0');
    expect(document.info.version).toBe(LAW_API_VERSION);
    const paths = Object.keys(document.paths ?? {});
    expect(paths.length).toBeGreaterThan(100);
    expect(paths).toContain('/people');
    expect(paths).not.toContain('/openapi.json');
    // Toda operação tem uma etiqueta de módulo declarada; nenhuma cai em "Outros" (acrescente o prefixo em TAGS).
    const declared = new Set((document.tags ?? []).map((tag) => tag.name));
    const untagged: string[] = [];
    for (const [url, path] of Object.entries(document.paths ?? {})) {
      for (const [method, operation] of Object.entries(path ?? {})) {
        if (typeof operation !== 'object' || operation === null || !('tags' in operation)) continue;
        const tags = operation.tags ?? [];
        if (tags.length !== 1 || !declared.has(tags[0]) || tags[0] === OTHER_TAG) untagged.push(`${method.toUpperCase()} ${url}`);
      }
    }
    expect(untagged).toEqual([]);
    const committed = JSON.parse(readFileSync(fileURLToPath(new URL('../openapi.json', import.meta.url)), 'utf8')) as unknown;
    expect(committed).toEqual(JSON.parse(JSON.stringify(document)));
  });

  it('com LAW_API_DOCS ligado serve o documento e a referência sem sessão, com CSP própria; desligado, nada', async () => {
    const on = Fastify();
    registerSecurityHeaders(on);
    await registerOpenApi(on, { serveDocs: true });
    on.get('/people', { config: { permission: 'person.read' } }, async () => []);
    await on.ready();
    const spec = await on.inject('/openapi.json');
    expect(spec.statusCode).toBe(200);
    expect(spec.json()).toMatchObject({ openapi: '3.1.0', paths: { '/people': { get: { tags: ['Pessoas'] } } } });
    expect(Object.keys(spec.json().paths)).toEqual(['/people']);
    expect(spec.headers['content-security-policy']).toContain("script-src 'self' 'unsafe-inline'");
    expect((await on.inject('/docs')).statusCode).toBe(301);
    const docs = await on.inject('/docs/');
    expect(docs.statusCode).toBe(200);
    expect(docs.headers['content-type']).toContain('text/html');
    expect(on.printRoutes()).toContain('openapi.json');
    await on.close();

    const off = Fastify();
    await registerOpenApi(off, { serveDocs: false });
    await off.ready();
    expect((await off.inject('/openapi.json')).statusCode).toBe(404);
    expect((await off.inject('/docs')).statusCode).toBe(404);
    await off.close();
  });
});
