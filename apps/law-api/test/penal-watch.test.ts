import { describe, expect, it } from 'vitest';
import { fineOf } from '../src/minimum-wage.js';
import { PENAL_CATALOG, years } from '../src/penal-catalog.js';
import { catalogWith } from '../src/penal-overrides.js';
import { articlesOf, decodePage, penaltyIn, penaltyOf, placeOf } from '../src/penal-text.js';
import { detectChanges, failureReason, PenalWatchRecentError, registerPenalWatchRoutes, snapshotOf } from '../src/penal-watch.js';
import { buildRouteTestApp, syntheticAuthorization } from './helpers/route-app.js';

const month = 30;
describe('pena no texto da lei', () => {
  it.each([
    ['Pena - reclusão, de um a quatro anos, e multa.', years(1), years(4)], ['Pena - detenção, de 6 (seis) meses a 2 (dois) anos, e multa.', 6 * month, years(2)], ['Pena – reclusão de 24 (vinte e quatro) a 30 (trinta) anos', years(24), years(30)],
    ['Pena - prisão simples, de quinze dias a três meses, ou multa', 15, 3 * month], ['§ 3º Se da violência resulta: I – lesão corporal grave, a pena é de reclusão de 7 (sete) a 18 (dezoito) anos, e multa;', years(7), years(18)],
  ])('%s', (line, min, max) => expect(penaltyOf(line)).toEqual({ min, max }));
  it('fração, remissão e prazo que não é pena não viram pena', () => {
    for (const line of ['§ 2º A pena aumenta-se de 1/3 (um terço) até metade:', 'Aplica-se a pena em dobro', 'O juiz decidirá no prazo de 5 a 10 dias.', 'Pena - multa.']) expect(penaltyOf(line)).toBeNull();
  });
  it('todo dispositivo do catálogo tem lugar no texto, salvo o recorte que a lei não numera', () => {
    expect(PENAL_CATALOG.filter((item) => placeOf(item.device) === null).map((item) => item.code)).toEqual(['cp-288-associacao-armada', 'tortura-1-p-3-lesao', 'tortura-1-p-3-morte']);
  });
});

const page = (body: string) => `<html><head><style>p{}</style></head><body><p>CAPÍTULO II</p>${body}</body></html>`;
const theft = (penalty: string, extra = '') => `<p>Furto</p><p>Art. 155 - Subtrair, para si ou para outrem, coisa alheia m&oacute;vel:</p><p>Pena - reclus&atilde;o, de ${penalty}, e multa.</p>${extra}
  <p>&sect; 4&ordm; - A pena &eacute; de reclus&atilde;o de dois a oito anos, e multa, se o crime &eacute; cometido:</p><p>I - com destrui&ccedil;&atilde;o;</p>`;

describe('leitura da página', () => {
  it('ignora o que está riscado, inclusive com marcação mal fechada', () => {
    const text = articlesOf(page(`<p><strike>Art. 155 - Redação velha.</strike></p><p><span style="text-decoration: line-through">Pena - reclusão, de um a dois anos.<b></span></p>${theft('um a quatro anos')}`)).get('155')!;
    expect(text).not.toContain('velha'); expect(penaltyIn(text, 'art. 155, caput')).toEqual({ min: years(1), max: years(4) }); expect(penaltyIn(text, 'art. 155, § 4º')).toEqual({ min: years(2), max: years(8) });
    expect(penaltyIn(text, 'art. 155, § 1º')).toBeNull();
  });
  it('separa artigo com letra e fecha o artigo no título seguinte', () => {
    const text = articlesOf(page('<p>Art. 121-A. Matar mulher:</p><p>Pena – reclusão, de 20 (vinte) a 40 (quarenta) anos.</p><p>TÍTULO II</p><p>DOS CRIMES</p><p>Art. 1.024. Outro</p>'));
    expect([...text.keys()]).toEqual(['121-A', '1.024']); expect(text.get('121-A')).not.toContain('CRIMES');
  });
  it('palavra que abre o texto não vira letra do artigo', () => {
    expect([...articlesOf(page('<p>Art. 2º A pena:</p><p>Art. 5o O juiz</p><p>Art. 121 - A pena</p><p>Art. 1º-A. Texto</p><p>Art. 218–B Texto</p>')).keys()]).toEqual(['2', '5', '121', '1-A', '218-B']);
  });
  it('comentário, script e estilo saem inteiros, mesmo sem fechamento', () => {
    expect([...articlesOf(page('<!-- <p>Art. 7º Oculto</p> --><script>"<p>Art. 8º Oculto</p>"</script ><p>Art. 9º Texto</p><scr<script></script>ipt><p>Art. 10. Texto</p><!-- <p>Art. 11. Oculto</p>')).keys()]).toEqual(['9', '10']);
  });
  it('entende UTF-16 sem a marca de ordem dos bytes, como a página da Lei Maria da Penha', () => {
    // Trecho com a estrutura da página oficial lida em 28/12/2026: pena antiga riscada, travessão e a pena em vigor.
    const html = `<html><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-16LE"></head><body><p>Seção IV</p><p><a name="art24a"></a>Art. 24-A. Descumprir decisão judicial que defere medidas protetivas de urgência previstas nesta Lei:&nbsp;</p>
      <p><span style="color: black; text-decoration:line-through">Pena – detenção, de 3 (três) meses a 2 (dois) anos.</span></p><p>Pena – reclusão, de 2 (dois) a 5 (cinco) anos, e multa.</p></body></html>`;
    const little = new Uint8Array(new Uint16Array([...html].map((char) => char.charCodeAt(0))).buffer);
    const big = Uint8Array.from(little, (_, index) => little[index % 2 ? index - 1 : index + 1]!);
    for (const [bytes, type] of [[little, 'text/html'], [big, 'text/html'], [little, 'text/html; charset=ISO-8859-1']] as const) {
      const text = articlesOf(decodePage(bytes, type)).get('24-A')!;
      expect(text).toContain('Descumprir decisão judicial'); expect(penaltyIn(text, 'art. 24-A')).toEqual({ min: years(2), max: years(5) });
    }
    const current = PENAL_CATALOG.find((item) => item.code === 'mpenha-24-a')!.versions.at(-1)!;
    expect({ min: current.min, max: current.max }).toEqual({ min: years(2), max: years(5) });
    // Texto comum com um byte nulo perdido não vira UTF-16.
    expect(decodePage(Uint8Array.from([0x70, 0xe3, 0x6f, 0, 0x70, 0xe3, 0x6f]), 'text/html')).toContain('pão');
  });
  it('"nas mesmas penas incorre" vale a pena do caput; fração continua sem pena lida', () => {
    const text = articlesOf(page('<p>Art. 33. Importar drogas:</p><p>Pena - reclusão de 5 (cinco) a 15 (quinze) anos e pagamento de multa.</p><p>§ 1º Nas mesmas penas incorre quem:</p><p>I - importa matéria-prima;</p><p>§ 2º Induzir alguém ao uso:</p><p>Pena - detenção, de 1 (um) a 3 (três) anos.</p><p>§ 4º As penas poderão ser reduzidas de um sexto a dois terços.</p>')).get('33')!;
    expect(penaltyIn(text, 'art. 33, § 1º')).toEqual({ min: years(5), max: years(15) });
    expect(penaltyIn(text, 'art. 33, § 2º')).toEqual({ min: years(1), max: years(3) });
    expect(penaltyIn(text, 'art. 33, § 4º')).toBeNull();
  });
  it('entende Windows-1252, UTF-8 e UTF-16', () => {
    expect(decodePage(Uint8Array.from([0x70, 0xe3, 0x6f]), 'text/html')).toBe('pão'); expect(decodePage(new TextEncoder().encode('pão'), 'text/html; charset=utf-8')).toBe('pão');
    expect(decodePage(Uint8Array.from([0xff, 0xfe, 0x70, 0, 0xe3, 0, 0x6f, 0]), null).replace('\ufeff', '')).toBe('pão');
  });
});

describe('mudança na lei', () => {
  const read = (body: string) => articlesOf(page(body));
  const before = snapshotOf('cp', read(theft('um a seis anos')));
  it('na primeira leitura, só acusa pena diferente da do catálogo', () => {
    expect(detectChanges('cp', read(theft('um a seis anos')), null)).toEqual([]);
    expect(detectChanges('cp', read(theft('dois a seis anos')), null)).toMatchObject([{ article: '155', kind: 'penalty' }]);
  });
  it('pena nova, texto novo sem pena nova, e nota editorial que não conta', () => {
    expect(detectChanges('cp', read(theft('dois a sete anos')), before)).toMatchObject([{ article: '155', kind: 'penalty' }]);
    expect(detectChanges('cp', read(theft('um a seis anos', '<p>§ 9º Novo parágrafo.</p>')), before)).toMatchObject([{ article: '155', kind: 'text' }]);
    expect(detectChanges('cp', read(theft('um a seis anos', '<p>(Redação dada pela Lei nº 15.397, de 2026)</p>')), before)).toEqual([]);
  });
  it('artigo novo só interessa se trouxer pena; artigo revogado também avisa', () => {
    const added = theft('um a seis anos') + '<p>Art. 155-A. Fato novo:</p><p>Pena - detenção, de um a dois anos.</p><p>Art. 155-B. Sem pena.</p>';
    expect(detectChanges('cp', read(added), before)).toMatchObject([{ article: '155-A', kind: 'new' }]);
    expect(detectChanges('cp', read('<p>Art. 1º Outro.</p>'), before)).toMatchObject([{ article: '155', kind: 'text', after: null }]);
  });
  it('artigo novo passa a ser acompanhado, e a pena dele também pode mudar ou acabar', () => {
    const added = (penalty: string) => `${theft('um a seis anos')}<p>Art. 155-A. Fato novo:</p><p>Pena - detenção, de ${penalty}.</p>`;
    const known = snapshotOf('cp', read(added('um a dois anos')), before); const again = snapshotOf('cp', read(added('um a dois anos')), known);
    expect(detectChanges('cp', read(added('um a dois anos')), known)).toEqual([]);
    expect(detectChanges('cp', read(added('um a três anos')), again)).toMatchObject([{ article: '155-A', kind: 'penalty' }]);
    expect(detectChanges('cp', read(theft('um a seis anos')), again)).toMatchObject([{ article: '155-A', kind: 'text', after: null }]);
  });
  it('mudança em regra do cálculo é dita como tal', () => {
    const rule = snapshotOf('cp', read('<p>Art. 115 - São reduzidos de metade os prazos.</p>'));
    expect(detectChanges('cp', read('<p>Art. 115 - São reduzidos de um terço os prazos.</p>'), rule)).toMatchObject([{ article: '115', kind: 'rule' }]);
  });
});

describe('leitura pedida pela tela e motivo da falha', () => {
  it('diz o motivo em palavras simples, sem a mensagem crua do erro', () => {
    const failed = (name: string, code?: string) => failureReason(Object.assign(new Error('getaddrinfo interno 10.0.0.1'), { name, cause: code ? { code } : undefined }));
    expect(failed('TimeoutError')).toBe('o Planalto não respondeu a tempo');
    expect(failed('TypeError', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE')).toBe('o certificado do site do Planalto não pôde ser verificado');
    expect(failed('TypeError', 'ENOTFOUND')).toBe('o endereço do Planalto não foi encontrado');
    expect(failed('TypeError', 'ECONNRESET')).toBe('a conexão com o Planalto foi recusada ou interrompida');
    expect(failed('TypeError')).toBe('fonte inacessível');
  });
  it('só quem define os prazos pede a leitura; pedido repetido em seguida é recusado; o pedido fica na auditoria', async () => {
    const calls: Array<{ sql: string; values: unknown[] }> = []; let recent = false;
    const pool = { execute: async (sql: string, values: unknown[] = []) => { calls.push({ sql, values }); return [sql.trimStart().startsWith('SELECT') ? [] : { affectedRows: 1 }, []]; } };
    const watcher = { request: async () => { if (recent) throw new PenalWatchRecentError(); return '2026-12-28T23:00:00.000Z'; } };
    const build = async (permissions: Parameters<typeof syntheticAuthorization>[0]) => {
      const app = buildRouteTestApp({ authorization: syntheticAuthorization(permissions, { role: 'lead', roles: ['lead'] }) });
      registerPenalWatchRoutes(app, pool as never, async () => '2026-12-28', undefined, watcher as never);
      await app.ready();
      return app;
    };
    const reader = await build(['process.read']);
    expect((await reader.inject({ method: 'POST', url: '/penal-watch/check' })).statusCode).toBe(403);
    await reader.close();
    const lead = await build(['process.read', 'process.alerts.manage']);
    const accepted = await lead.inject({ method: 'POST', url: '/penal-watch/check' });
    expect(accepted.statusCode).toBe(202); expect(accepted.json()).toEqual({ requestedAt: '2026-12-28T23:00:00.000Z' });
    expect(calls.find((call) => call.sql.includes('INTO law_audit_events'))!.values[5]).toBe('unit.policy.penal_watch_requested');
    recent = true;
    const refused = await lead.inject({ method: 'POST', url: '/penal-watch/check' });
    expect(refused.statusCode).toBe(429); expect(refused.json()).toMatchObject({ error: 'penal_watch_recent' });
    await lead.close();
  });
});

describe('catálogo da unidade', () => {
  const confirmed = { code: 'cp-155', law: 'cp' as const, device: 'art. 155, caput', name: 'Furto simples', from: '2027-02-01', min: years(2), max: years(7), kind: 'reclusion' as const, by: 'Lei fictícia' };
  it('acrescenta a redação confirmada e o crime novo, sem mexer no catálogo do sistema', () => {
    const { find, list } = catalogWith([confirmed, { ...confirmed, code: 'cp-155-a', device: 'art. 155-A', name: 'Crime novo fictício' }]);
    expect(find('cp-155')!.versions.at(-1)).toMatchObject({ from: '2027-02-01', max: years(7) }); expect(find('cp-155-a')!.versions).toHaveLength(1);
    expect(list).toHaveLength(PENAL_CATALOG.length + 1); expect(PENAL_CATALOG.find((item) => item.code === 'cp-155')!.versions).toHaveLength(2);
  });
  it('redação confirmada que o sistema não traz continua valendo como histórica', () => {
    const versions = catalogWith([{ ...confirmed, from: '2026-01-10', max: years(3) }]).find('cp-155')!.versions;
    expect(versions.map((version) => version.from)).toEqual([...versions.map((version) => version.from)].sort()); expect(versions).toHaveLength(3); expect(versions.at(-1)!.max).toBe(years(6)); expect(versions[1]!.max).toBe(years(3));
  });
  it('na mesma vigência, prevalece a redação do sistema', () => expect(catalogWith([{ ...confirmed, from: '2026-05-04' }]).find('cp-155')!.versions.at(-1)!.max).toBe(years(6)));
});

it('depois do último ano da tabela, o salário mínimo falta, em vez de repetir o antigo', () => {
  expect(fineOf({ factOn: '2028-01-01', fineDays: 10, fineNumerator: 1, fineDenominator: 30 })).toMatchObject({ amountCents: null, missing: ['wage'] });
});
