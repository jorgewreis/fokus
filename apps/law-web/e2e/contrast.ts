import type { Frame, Page } from '@playwright/test';

declare global {
  interface Window { lawRgb(color: string): string }
}

/**
 * Instala `window.lawRgb`, que devolve uma cor calculada como `rgb()`/`rgba()`. Os tokens do tema são pares
 * light-dark() com oklch, e o CSS compilado (Lightning CSS) os entrega em lab(): o navegador então calcula as
 * cores em lab(), e comparar com strings rgb() deixaria de funcionar. Pintar um pixel num canvas normaliza.
 */
export async function installRgb(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let ctx: CanvasRenderingContext2D | null = null;
    window.lawRgb = (color: string) => {
      ctx ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      if (!ctx) return color;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
    };
  });
}

export type ContrastProblem = { text: string; ratio: number; needed: number; color: string; background: string };

/**
 * Textos visíveis abaixo do contraste mínimo da WCAG (4,5:1; 3:1 para texto grande), com o fundo efetivo
 * calculado pela composição dos fundos translúcidos dos ancestrais. As cores são lidas pintando um pixel
 * num canvas, o que normaliza oklch()/lab() para sRGB. Onde um ancestral tem imagem de fundo (o degradê da
 * página), a composição para nele e usa a cor de --law-canvas. Ficam de fora textos esmaecidos de propósito
 * (opacidade < 1 num ancestral), escondidos de tecnologia assistiva, em controles desativados ou visíveis só
 * para leitor de tela.
 */
export function contrastProblems(target: Page | Frame): Promise<ContrastProblem[]> {
  return target.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const rgba = (color: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: number[], bottom: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);
    const lum = (c: number[]) => {
      const [r, g, b] = c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const probe = document.createElement('span');
    probe.style.color = 'var(--law-canvas)';
    document.body.append(probe);
    const canvasColor = rgba(getComputedStyle(probe).color);
    probe.remove();

    const background = (element: Element): number[] => {
      const layers: number[][] = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        const color = rgba(style.backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] >= 1) break;
        if (style.backgroundImage !== 'none') { layers.push(canvasColor); break; }
        if (!node.parentElement) layers.push(canvasColor);
      }
      return layers.reverse().reduce((acc, layer) => over(layer, acc), canvasColor);
    };
    const dimmed = (element: Element) => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        if (Number(getComputedStyle(node).opacity) < 1) return true;
        if (node.getAttribute('aria-hidden') === 'true' || (node as HTMLButtonElement).disabled) return true;
      }
      return false;
    };
    const problems: Array<{ text: string; ratio: number; needed: number; color: string; background: string }> = [];
    for (const element of document.querySelectorAll('body *')) {
      const text = [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent ?? '').join('').trim();
      if (!text || !(element as HTMLElement).checkVisibility?.({ visibilityProperty: true })) continue;
      if (['SCRIPT', 'STYLE', 'OPTION', 'TITLE'].includes(element.tagName) || dimmed(element)) continue;
      // Rótulo só para leitor de tela (.visually-hidden, 1×1 px): não há texto para ver.
      const box = element.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      const style = getComputedStyle(element);
      const ground = background(element);
      const ink = over(rgba(style.color), ground);
      const [high, low] = [lum(ink), lum(ground)].sort((a, b) => b - a);
      const ratio = (high + 0.05) / (low + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      const needed = large ? 3 : 4.5;
      if (ratio < needed) problems.push({ text: text.slice(0, 40), ratio: Math.round(ratio * 100) / 100, needed, color: style.color, background: `rgb(${ground.slice(0, 3).map(Math.round).join(' ')})` });
    }
    return problems;
  });
}
