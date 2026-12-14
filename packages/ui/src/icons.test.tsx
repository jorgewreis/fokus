import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Icon, iconNames } from './icons';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name.startsWith('.') ? [] : sources(path);
  return /\.(tsx?|css)$/.test(entry.name) ? [path] : [];
});

describe('Icon', () => {
  it('draws every icon as an inline svg that follows the text color and stays hidden from assistive technology', () => {
    for (const name of iconNames) {
      const html = renderToStaticMarkup(<Icon name={name} />);
      expect(html, name).toMatch(/^<svg class="law-icon" data-icon="[\w-]+" /);
      expect(html, name).toContain('stroke="currentColor"');
      expect(html, name).toContain('aria-hidden="true"');
      expect(html, name).toMatch(/<(path|circle|rect|line|polyline)\b/);
    }
  });

  it('marks the tone and the heavier stroke only when asked', () => {
    expect(renderToStaticMarkup(<Icon name="calendar-x-2" tone="danger" strong />)).toMatch(/data-tone="danger".*stroke-width="2.75"/);
    expect(renderToStaticMarkup(<Icon name="search" />)).not.toContain('data-tone');
  });

  it('leaves no PNG icon behind in the app or the UI package', () => {
    const left = [join(ROOT, 'apps/law-web/app'), join(ROOT, 'packages/ui/src')].flatMap(sources)
      .filter((file) => !file.endsWith('icons.test.tsx'))
      .filter((file) => /icons\/streamline|Streamline-Ultimate|stream-icon/.test(readFileSync(file, 'utf8')));
    expect(left).toEqual([]);
  });
});
