import { describe, expect, it } from 'vitest';
import { fineOf } from '../src/minimum-wage.js';
import { PENAL_CATALOG, years } from '../src/penal-catalog.js';
import { catalogWith } from '../src/penal-overrides.js';
import { articlesOf, decodePage, penaltyIn, penaltyOf, placeOf } from '../src/penal-text.js';
import { detectChanges, snapshotOf } from '../src/penal-watch.js';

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
