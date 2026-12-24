import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUTTON_GROUPS } from '@fokus/ui';

// Trava do padrão de botões (REI-930): todo botão com texto diz o que faz, e a cor sai daí. Ver docs/design/botoes.md.
const root = fileURLToPath(new URL('.', import.meta.url));
const actions = Object.values(BUTTON_GROUPS).flat() as string[];
const css = readFileSync(join(root, 'buttons.css'), 'utf8');
const files = (readdirSync(root, { recursive: true }) as string[]).filter((name) => name.endsWith('.tsx') && !name.includes('.test.')).map((name) => join(root, name));

/** Abertura de cada marcação pedida, até o `>` que a fecha (fora de chaves). */
function openings(source: string, tag: string): Array<{ line: number; head: string }> {
  return [...source.matchAll(new RegExp(`<${tag}\\b`, 'g'))].map((match) => {
    let index = match.index + match[0].length;
    for (let depth = 0; index < source.length; index += 1) {
      const char = source[index];
      if (char === '{') depth += 1;
      else if (char === '}') depth -= 1;
      else if (char === '>' && depth === 0 && source[index - 1] !== '=') break;
    }
    return { line: source.slice(0, match.index).split('\n').length, head: source.slice(match.index, index) };
  });
}

describe('botões por tipo de ação', () => {
  it('todo Button declara a ação; sem ela, só o botão de ícone com nome acessível', () => {
    const missing = files.flatMap((file) => openings(readFileSync(file, 'utf8'), 'Button')
      .filter(({ head }) => !/\saction=/.test(head) && !/\saria-label=/.test(head)).map(({ line }) => `${relative(root, file)}:${line}`));
    expect(missing).toEqual([]);
  });

  it('quem usa fs-btn direto escreve junto a classe da ação', () => {
    const missing = files.flatMap((file) => readFileSync(file, 'utf8').split('\n')
      .flatMap((text, index) => (/["'`\s]fs-btn(?!-|\s+act-)/.test(text) ? [`${relative(root, file)}:${index + 1}`] : [])));
    expect(missing).toEqual([]);
  });

  it('só existem ações conhecidas, e cada uma tem cor e, menos o ajuste, ícone', () => {
    const used = new Set(files.flatMap((file) => [...readFileSync(file, 'utf8').matchAll(/fs-btn act-([a-z-]+)/g)].map((match) => match[1]!)));
    expect([...used].filter((action) => action !== '' && !actions.includes(action) && action !== 'sm')).toEqual([]);
    for (const action of actions) {
      expect(css, action).toMatch(new RegExp(`\\.fs-btn(?::is\\([^)]*)?\\.act-${action}\\b[^{]*\\{ --act|\\.fs-btn:is\\([^)]*\\.act-${action}\\b[^{]*\\{ --act`));
      if (action !== 'step') expect(css, action).toMatch(new RegExp(`\\.act-${action}(?:, \\.act-[a-z-]+)* \\{ --act-icon`));
    }
  });
});
