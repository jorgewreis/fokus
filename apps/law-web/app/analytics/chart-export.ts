import { todayInCourt } from '../../lib/dates';
/**
 * Exportação de gráfico em SVG e PNG (Etapa 4h). O arquivo leva o título do cartão, o gráfico e a legenda: sem a
 * legenda, as cores ficariam sem nome. As cores vêm de tokens CSS (`var(--law-chart-*)`), que não existem fora da
 * página; por isso cada elemento do clone recebe os valores já calculados pelo navegador.
 */

const STYLE_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'stop-color', 'stop-opacity'] as const;
const SVG_NS = 'http://www.w3.org/2000/svg';
const PAD = 16;
const TITLE_H = 28;
const LEGEND_ROW = 20;
const RENDER_TIMEOUT_MS = 8_000;

export interface ChartLegendItem { label: string; color: string | null }

const escapeXml = (text: string) => text.replace(/[<>&"']/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]!);
const transparent = (color: string) => color === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(color);
const COLOR_PROPS = new Set<string>(['fill', 'stroke', 'stop-color']);

let ink: CanvasRenderingContext2D | null | undefined;
/**
 * Cor calculada em sRGB. Os tokens do tema são pares light-dark() em oklch, e o navegador os calcula em lab();
 * o arquivo exportado sai da página e vai para editores que nem sempre leem lab(). Pintar um pixel normaliza.
 * Valores que não são cor (none, url(#...)) voltam como estão.
 */
function srgb(color: string): string {
  if (!/^(lab|lch|oklab|oklch|color)\(/.test(color)) return color;
  ink ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!ink) return color;
  ink.clearRect(0, 0, 1, 1);
  ink.fillStyle = '#000';
  ink.fillStyle = color;
  ink.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ink.getImageData(0, 0, 1, 1).data;
  return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round((a! / 255) * 1000) / 1000})`;
}

/** Copia para o clone os estilos calculados de cada elemento do original, na mesma ordem de árvore. */
function inlineStyles(source: Element, target: Element) {
  const computed = getComputedStyle(source);
  const style = STYLE_PROPS.map((prop) => {
    const value = computed.getPropertyValue(prop);
    return `${prop}:${COLOR_PROPS.has(prop) ? srgb(value) : value}`;
  }).join(';');
  target.setAttribute('style', style);
  target.removeAttribute('class');
  target.removeAttribute('tabindex');
  const from = Array.from(source.children);
  const to = Array.from(target.children);
  from.forEach((child, index) => { if (to[index]) inlineStyles(child, to[index]!); });
}

/** Itens de legenda do cartão: o texto de cada item e a cor da amostra, como aparecem na tela. */
export function legendOf(card: Element): ChartLegendItem[] {
  return Array.from(card.querySelectorAll('.analytics__legend li, .analytics__donut-list li')).map((item) => {
    const swatch = item.querySelector('i');
    const background = swatch ? srgb(getComputedStyle(swatch).backgroundColor) : '';
    const label = Array.from(item.childNodes).map((node) => node.textContent?.trim() ?? '').filter(Boolean).join(' ');
    return { label, color: background && !transparent(background) ? background : null };
  }).filter((item) => item.label);
}

/**
 * Cor de um token, já resolvida para o tema em uso. Ler a propriedade direto devolveria o texto do token
 * (`light-dark(...)`, ou a forma compilada dele), que não serve como atributo de SVG; um elemento de prova
 * devolve a cor calculada, que segue em sRGB para o arquivo.
 */
function token(name: string, fallback: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(${name}, ${fallback})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return srgb(color) || fallback;
}

/** Monta um SVG autônomo com título, gráfico e legenda. */
export function composeChartSvg(chart: SVGSVGElement, title: string, legend: ChartLegendItem[]): { markup: string; width: number; height: number } {
  const box = chart.getBoundingClientRect();
  const chartW = Math.ceil(box.width) || Number(chart.getAttribute('width')) || 320;
  const chartH = Math.ceil(box.height) || Number(chart.getAttribute('height')) || 200;
  const width = Math.max(chartW, 280) + PAD * 2;
  const height = PAD + TITLE_H + chartH + (legend.length ? PAD / 2 + legend.length * LEGEND_ROW : 0) + PAD;

  const clone = chart.cloneNode(true) as SVGSVGElement;
  inlineStyles(chart, clone);
  clone.setAttribute('x', String(PAD));
  clone.setAttribute('y', String(PAD + TITLE_H));
  clone.setAttribute('width', String(chartW));
  clone.setAttribute('height', String(chartH));
  for (const attribute of ['role', 'aria-label', 'aria-labelledby', 'aria-describedby', 'class', 'style']) clone.removeAttribute(attribute);

  const ink = token('--law-ink', '#1e1a26');
  const dash = token('--law-chart-comparison', '#8e88a0');
  // O fundo acompanha o tema: no escuro, o gráfico exportado mantém o contraste que tinha na tela.
  const ground = token('--law-surface', '#ffffff');
  // A família da fonte costuma vir com aspas ("Inter", sans-serif) e entra num atributo: precisa de escape.
  const font = escapeXml(`font-family:${getComputedStyle(chart).fontFamily || 'sans-serif'}`);
  const legendTop = PAD + TITLE_H + chartH + PAD / 2;
  const rows = legend.map((item, index) => {
    const y = legendTop + index * LEGEND_ROW;
    const swatch = item.color
      ? `<rect x="${PAD}" y="${y + 3}" width="12" height="12" rx="3" fill="${escapeXml(item.color)}"/>`
      : `<line x1="${PAD}" y1="${y + 9}" x2="${PAD + 12}" y2="${y + 9}" stroke="${dash}" stroke-width="2" stroke-dasharray="4 3"/>`;
    return `${swatch}<text x="${PAD + 20}" y="${y + 13}" fill="${ink}" style="${font};font-size:12px">${escapeXml(item.label)}</text>`;
  }).join('');

  const markup = `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<title>${escapeXml(title)}</title>`
    + `<rect width="100%" height="100%" fill="${ground}"/>`
    + `<text x="${PAD}" y="${PAD + 16}" fill="${ink}" style="${font};font-size:15px;font-weight:600">${escapeXml(title)}</text>`
    + new XMLSerializer().serializeToString(clone)
    + rows
    + '</svg>';
  return { markup, width, height };
}

/** Nome de arquivo seguro, sem acento nem espaço: "situacao-do-prazo-2026-12-13". */
export function chartFileName(title: string, now = new Date()): string {
  const slug = title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'grafico';
  return `${slug}-${todayInCourt(now)}`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadChartSvg(chart: SVGSVGElement, title: string, legend: ChartLegendItem[]) {
  const { markup } = composeChartSvg(chart, title, legend);
  download(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }), `${chartFileName(title)}.svg`);
}

/** PNG em dobro da resolução da tela, para ficar nítido em documento e apresentação. */
export async function downloadChartPng(chart: SVGSVGElement, title: string, legend: ChartLegendItem[], scale = 2) {
  const { markup, width, height } = composeChartSvg(chart, title, legend);
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    // Um SVG que o navegador não consegue desenhar pode não disparar nem load nem error. O limite vira aviso de falha.
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('svg_render_timeout')), RENDER_TIMEOUT_MS);
      image.onload = () => { clearTimeout(timer); resolve(); };
      image.onerror = () => { clearTimeout(timer); reject(new Error('svg_render_failed')); };
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas_unavailable');
    context.scale(scale, scale);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('png_encode_failed');
    download(blob, `${chartFileName(title)}.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}
