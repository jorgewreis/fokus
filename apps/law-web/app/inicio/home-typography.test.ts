import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const APP = fileURLToPath(new URL('..', import.meta.url));
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? files(path) : /\.(css|scss|tsx?)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
});

describe('tipografia do painel de Início (REI-889)', () => {
  it('carrega as fontes do próprio pacote, sem servidor externo de fontes', () => {
    const external = files(APP).filter((file) => /fonts\.(googleapis|gstatic)\.com|@import\s+url\(\s*['"]?https?:/i.test(readFileSync(file, 'utf8')));
    expect(external.map((file) => file.slice(APP.length))).toEqual([]);
    expect(readFileSync(join(APP, 'layout.tsx'), 'utf8')).toContain("import './fonts.css'");
    const fonts = readFileSync(join(APP, 'fonts.css'), 'utf8');
    for (const font of ['bebas-neue', 'google-sans', 'jetbrains-mono']) expect(fonts).toContain(`@fontsource/${font}/files/`);
  });

  it('usa só as três famílias aprovadas', () => {
    const typography = readFileSync(join(APP, 'typography.css'), 'utf8');
    expect(typography).toContain('--law-font-display: "Bebas Neue"');
    expect(typography).toContain('--law-font-text: "Google Sans"');
    expect(typography).toContain('--law-font-mono: "JetBrains Mono"');
    const home = readFileSync(join(APP, 'inicio', 'home.css'), 'utf8');
    const families = [...home.matchAll(/font-family:\s*([^;]+);/g)].map((match) => match[1].trim()).filter((value) => value !== 'inherit');
    expect(families.filter((value) => !/^var\(--law-font-(display|text|mono)\)$/.test(value))).toEqual([]);
  });

  it('não deixa rótulo do painel abaixo de 12px', () => {
    const home = readFileSync(join(APP, 'inicio', 'home.css'), 'utf8');
    const small = [...home.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].filter((match) => Number(match[1]) < 12).map((match) => match[0]);
    expect(small).toEqual([]);
  });

  it('aplica a escala de destaque (46, 25 e 56px) só no painel de Início', () => {
    const typography = readFileSync(join(APP, 'typography.css'), 'utf8');
    expect(typography).toContain('--law-fs-page-title-lg: 46px');
    expect(typography).toContain('--law-fs-card-title-lg: 25px');
    expect(typography).toContain('--law-fs-number-hero: 56px');
    const home = readFileSync(join(APP, 'inicio', 'home.css'), 'utf8');
    expect(home).toContain('var(--law-fs-page-title-lg)');
    expect(home).toContain('var(--law-fs-card-title-lg)');
    expect(home).toContain('var(--law-fs-number-hero)');
  });
});
