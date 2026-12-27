// Contraste WCAG dos tokens do backoffice nos dois temas (REI-792, etapa 6).
//
// Lê a paleta (base/colors.css), os tokens do admin (themes/theme.css, cada um em
// light-dark(claro, escuro)) e os padrões claros do Fokus Styles (fokus.css) que o admin
// herda, resolve cada par texto/fundo nos dois temas e falha se algum ficar abaixo do
// mínimo: 4,5:1 para texto, 3:1 para texto grande e para limites de componente e foco.
// Fundos translúcidos são compostos sobre a superfície indicada no par. O anel de foco é
// âmbar de 3px com contorno de 1px (--bo-focus-keyline): basta um dos dois atingir 3:1
// contra o fundo, como nas regras de foco de list-page.css e dialog.css.
//
// Uso: node tools/check-backoffice-theme-contrast.mjs [--markdown]
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFile(resolve(root, path), 'utf8');
const [colorsCss, themeCss, fokusCss] = await Promise.all([
    read('public/backoffice/assets/css/base/colors.css'),
    read('public/backoffice/assets/css/themes/theme.css'),
    read('public/assets/css/shared/fokus.css'),
]);

// Valor de uma declaração, respeitando parênteses aninhados.
const declarations = (css) => {
    const map = new Map();
    for (const match of css.matchAll(/(--[a-z0-9-]+)\s*:\s*/g)) {
        let depth = 0;
        let end = match.index + match[0].length;
        for (; end < css.length; end++) {
            const char = css[end];
            if (char === '(') depth++;
            else if (char === ')') depth--;
            else if ((char === ';' || char === '}') && depth === 0) break;
        }
        if (!map.has(match[1])) map.set(match[1], css.slice(match.index + match[0].length, end).trim());
    }
    return map;
};
const palette = declarations(colorsCss);
const fokusDefaults = declarations(fokusCss);
// Só o bloco html[data-role="admin"] { ... } (o primeiro) e o de tokens do Fokus Styles.
const adminBlock = (selector) => {
    const start = themeCss.indexOf(selector);
    if (start < 0) throw new Error(`Bloco não encontrado em theme.css: ${selector}`);
    const open = themeCss.indexOf('{', start);
    return themeCss.slice(open + 1, themeCss.indexOf('\n        }', open));
};
const admin = new Map([
    ...declarations(adminBlock('html[data-role="admin"] {')),
    ...declarations(adminBlock('html[data-role="admin"],\n        html[data-role="admin"] [data-fs-theme] {')),
]);
const adminDark = declarations(adminBlock('html[data-role="admin"][data-theme="dark"],\n        html[data-role="admin"][data-theme="dark"] [data-fs-theme] {'));

// Divide argumentos no nível superior: "a, b(c, d)" -> ["a", "b(c, d)"].
const splitArgs = (text) => {
    const parts = [];
    let depth = 0;
    let current = '';
    for (const char of text) {
        if (char === '(') depth++;
        if (char === ')') depth--;
        if (char === ',' && depth === 0) { parts.push(current.trim()); current = ''; } else current += char;
    }
    parts.push(current.trim());
    return parts;
};
const inner = (text, name) => text.slice(name.length + 1, text.lastIndexOf(')'));

const fromHex = (hex) => {
    let h = hex.slice(1);
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 };
};
const number = (part, scale = 1) => (part.endsWith('%') ? parseFloat(part) / 100 : parseFloat(part) / scale);
const fromRgb = (text) => {
    const body = text.slice(text.indexOf('(') + 1, text.lastIndexOf(')'));
    const [channels, alpha] = body.includes('/') ? body.split('/') : [body, undefined];
    const parts = channels.includes(',') ? channels.split(',').map((p) => p.trim()) : channels.trim().split(/\s+/);
    const a = parts.length === 4 ? parts.pop() : alpha?.trim();
    const [r, g, b] = parts.map((p) => number(p, 255));
    return { r, g, b, a: a === undefined ? 1 : number(a) };
};
const fromOklch = (text) => {
    const body = text.slice(text.indexOf('(') + 1, text.lastIndexOf(')'));
    const [channels, alpha] = body.split('/');
    const [L, C, H] = channels.trim().split(/\s+/).map((p, i) => (i === 0 && p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p)));
    const hr = (H * Math.PI) / 180;
    const A = C * Math.cos(hr);
    const B = C * Math.sin(hr);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const linear = [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    const gamma = (c) => { const v = Math.min(1, Math.max(0, c)); return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055; };
    const [r, g, b] = linear.map(gamma);
    return { r, g, b, a: alpha === undefined ? 1 : number(alpha.trim()) };
};
// color-mix(in srgb, X p%, Y): interpolação com alfa pré-multiplicado.
const mix = (a, p, b) => {
    const q = 1 - p;
    const alpha = a.a * p + b.a * q;
    if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
    const channel = (k) => (a[k] * a.a * p + b[k] * b.a * q) / alpha;
    return { r: channel('r'), g: channel('g'), b: channel('b'), a: alpha };
};

function color(text, theme, seen = []) {
    text = text.trim();
    if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    if (text.startsWith('#')) return fromHex(text);
    if (/^rgba?\(/.test(text)) return fromRgb(text);
    if (text.startsWith('oklch(')) return fromOklch(text);
    if (text.startsWith('light-dark(')) {
        const [light, dark] = splitArgs(inner(text, 'light-dark'));
        return color(theme === 'light' ? light : dark, theme, seen);
    }
    if (text.startsWith('color-mix(')) {
        const [, first, second] = splitArgs(inner(text, 'color-mix'));
        const [, colorA, pctA] = /^(.*?)\s+([\d.]+)%$/.exec(first) || [null, first, '50'];
        return mix(color(colorA, theme, seen), parseFloat(pctA) / 100, color(second, theme, seen));
    }
    if (text.startsWith('var(')) {
        const [name] = splitArgs(inner(text, 'var'));
        return color(token(name, theme, seen), theme, [...seen, name]);
    }
    throw new Error(`Cor não reconhecida: ${text}`);
}
function token(name, theme, seen = []) {
    if (seen.includes(name)) throw new Error(`Ciclo de tokens: ${[...seen, name].join(' -> ')}`);
    if (theme === 'dark' && adminDark.has(name)) return adminDark.get(name);
    for (const source of [admin, palette, fokusDefaults]) if (source.has(name)) return source.get(name);
    throw new Error(`Token não definido: ${name}`);
}

const over = (top, bottom) => {
    const a = top.a + bottom.a * (1 - top.a);
    const channel = (k) => (top[k] * top.a + bottom[k] * bottom.a * (1 - top.a)) / a;
    return { r: channel('r'), g: channel('g'), b: channel('b'), a };
};
const luminance = ({ r, g, b }) => {
    const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (fg, bg) => {
    const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};
const hex = ({ r, g, b }) => '#' + [r, g, b].map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('');

const TEXT = 4.5;
const LARGE = 3;
const UI = 3;
const v = (name) => `var(${name})`;
// [uso, frente, fundo, mínimo, base opcional para fundo translúcido]
const pairs = [
    ['Texto principal na tela', v('--bo-ink'), v('--bo-canvas'), TEXT],
    // O fundo da página é um degradê: o ponto mais forte dele também precisa sustentar o texto.
    ['Texto principal no ponto mais forte do fundo', v('--bo-ink'), v('--bo-wash'), TEXT],
    ['Descrição da página no ponto mais forte do fundo', v('--bo-ink-soft'), v('--bo-wash'), TEXT],
    ['Texto principal na superfície', v('--bo-ink'), v('--bo-surface'), TEXT],
    ['Texto principal em linha sob o ponteiro', v('--bo-ink'), v('--bo-surface-subtle'), TEXT],
    ['Texto de ênfase no cabeçalho', v('--bo-ink-emphasis'), v('--bo-header'), TEXT],
    ['Texto de corpo na superfície', v('--bo-ink-body'), v('--bo-surface'), TEXT],
    ['Texto secundário (ink-soft) na superfície', v('--bo-ink-soft'), v('--bo-surface'), TEXT],
    ['Texto secundário (ink-soft) no fundo da lista', v('--bo-ink-soft'), v('--bo-canvas-alt'), TEXT],
    ['Texto apagado (ink-muted) na superfície', v('--bo-ink-muted'), v('--bo-surface'), TEXT],
    ['Texto apagado (ink-muted) em superfície suave', v('--bo-ink-muted'), v('--bo-surface-subtle'), TEXT],
    ['Texto sutil (ink-subtle) na superfície', v('--bo-ink-subtle'), v('--bo-surface'), TEXT],
    ['Texto sutil (ink-subtle) no cabeçalho', v('--bo-ink-subtle'), v('--bo-header'), TEXT],
    ['Cartão de métrica: legenda (ink-muted)', v('--bo-ink-muted'), v('--bo-surface-subtle'), TEXT],
    ['Cartão de métrica: valor', v('--bo-ink-emphasis'), v('--bo-surface-subtle'), TEXT],
    ['Título neutro no painel', v('--bo-ink-neutral'), v('--bo-canvas'), TEXT],
    ['Título neutro em cartão', v('--bo-ink-neutral'), v('--bo-surface-raised'), TEXT],
    ['Subtítulo neutro no painel', v('--bo-ink-neutral-soft'), v('--bo-canvas'), TEXT],
    ['Subtítulo neutro em cartão', v('--bo-ink-neutral-soft'), v('--bo-surface-raised'), TEXT],
    ['Texto cinza legado em fundo cinza', v('--bo-ink-gray'), v('--bo-surface-gray'), TEXT],
    ['Acento âmbar como texto na tela', v('--bo-accent'), v('--bo-canvas'), TEXT],
    ['Acento âmbar forte como texto na superfície', v('--bo-accent-strong'), v('--bo-surface'), TEXT],
    ['Avatar: iniciais sobre âmbar', v('--bo-on-primary'), v('--bo-primary'), TEXT],
    ['Selo neutro', v('--bo-badge-neutral-ink'), v('--bo-badge-neutral-bg'), TEXT],
    ['Botão primário: texto', v('--bo-on-primary'), v('--bo-primary'), TEXT],
    ['Botão primário: limite contra a superfície', v('--bo-primary'), v('--bo-surface'), UI],
    ['Botão secundário: texto', v('--bo-on-secondary'), v('--bo-secondary'), TEXT],
    ['Passo selecionado: texto sobre âmbar', v('--bo-on-accent'), v('--color-secondary'), TEXT],
    ['Linha de controle (campo) na superfície', v('--bo-control-line'), v('--bo-surface'), UI],
    ['Linha de controle (campo) em superfície suave', v('--bo-control-line'), v('--bo-surface-subtle'), UI],
    ['Foco (âmbar ou contorno) na superfície', [v('--bo-focus'), v('--bo-focus-keyline')], v('--bo-surface'), UI],
    ['Foco (âmbar ou contorno) na tela', [v('--bo-focus'), v('--bo-focus-keyline')], v('--bo-canvas'), UI],
    ['Foco (âmbar ou contorno) em superfície suave', [v('--bo-focus'), v('--bo-focus-keyline')], v('--bo-surface-subtle'), UI],
    ['Foco (âmbar ou contorno) na navegação', [v('--bo-focus'), v('--bo-focus-keyline')], v('--bo-sidebar-panel'), UI],
    ['Contorno do anel contra o âmbar', v('--bo-focus-keyline'), v('--bo-focus'), UI],
    ['Foco do cabeçalho (fs-focus-color) na superfície', v('--fs-color-primary'), v('--bo-header'), UI],
    ['Linha do gráfico na superfície', v('--bo-accent'), v('--bo-surface'), UI],
    ['Navegação: área aberta', v('--bo-sidebar-on-active'), v('--bo-sidebar-active'), TEXT],
    ['Navegação: nome do sistema', v('--bo-sidebar-ink'), v('--bo-sidebar-panel'), TEXT],
    ['Navegação: link do menu', v('--bo-sidebar-ink-soft'), v('--bo-sidebar-panel'), TEXT],
    ['Navegação: texto de apoio', v('--bo-sidebar-ink-muted'), v('--bo-sidebar-panel'), TEXT],
    ['Navegação: link sob o ponteiro', v('--bo-sidebar-ink'), 'color-mix(in srgb, var(--bo-neon) 16%, transparent)', TEXT, v('--bo-sidebar-panel')],
    ['Navegação: item ativo', v('--bo-sidebar-on-active'), v('--bo-sidebar-active'), TEXT],
    ['Sucesso: selo de status', v('--bo-success-ink'), v('--bo-success-bg'), TEXT],
    ['Sucesso: aviso de formulário', v('--bo-success-ink-2'), 'color-mix(in srgb, var(--bo-success-fill) 9%, var(--bo-surface))', TEXT],
    ['Sucesso: status de assinatura (painel)', v('--bo-success-ink-3'), v('--bo-success-bg-2'), TEXT],
    ['Atenção: selo de status', v('--bo-warning-ink'), v('--bo-warning-bg'), TEXT],
    ['Atenção: aviso de formulário', v('--bo-warning-ink-2'), v('--bo-warning-bg-4'), TEXT],
    ['Atenção: status de assinatura (painel)', v('--bo-warning-ink-3'), v('--bo-warning-bg-2'), TEXT],
    ['Atenção: retorno de campo', v('--form-feedback-warning-text'), v('--form-feedback-warning-background'), TEXT],
    ['Erro: selo de status e caixa de erro', v('--bo-danger-ink'), v('--bo-danger-bg'), TEXT],
    ['Erro: status de assinatura (painel)', v('--bo-danger-ink-2'), v('--bo-danger-bg-2'), TEXT],
    ['Erro: Sair no menu da conta', v('--bo-danger-ink-3'), v('--bo-surface'), TEXT],
    ['Erro: Sair sob o ponteiro', v('--bo-danger-ink-3'), v('--bo-danger-bg-3'), TEXT],
    ['Erro: retorno de campo', v('--form-feedback-error-text'), v('--form-feedback-error-background'), TEXT],
    ['Informação: selo de status', v('--bo-info-ink'), v('--bo-info-bg'), TEXT],
    ['Informação: aviso de formulário', v('--bo-info-ink-2'), v('--bo-info-bg'), TEXT],
    ['Diálogo: título', v('--bo-ink'), v('--bo-surface'), TEXT],
    ['Diálogo: borda de perigo', v('--bo-danger-fill'), v('--bo-surface'), UI],
    ['Diálogo: borda padrão (âmbar)', v('--bo-accent-strong'), v('--bo-surface'), UI],
    ['Gaveta: rótulo em superfície suave', v('--bo-ink-muted'), v('--bo-surface-subtle'), TEXT],
    ['Marcador de atividade: criação', v('--bo-success-fill-2'), v('--bo-surface'), UI],
    ['Marcador de atividade: pausa', v('--bo-warning-fill-2'), v('--bo-surface'), UI],
    ['Marcador de atividade: exclusão', v('--bo-danger-fill-2'), v('--bo-surface'), UI],
    ['Fokus Styles: alerta primário', v('--fs-alert-primary-text'), v('--fs-alert-primary-bg'), TEXT],
    ['Fokus Styles: alerta secundário', v('--fs-alert-secondary-text'), v('--fs-alert-secondary-bg'), TEXT],
    ['Fokus Styles: alerta de informação', v('--fs-alert-info-text'), v('--fs-alert-info-bg'), TEXT],
    ['Fokus Styles: alerta de sucesso', v('--fs-alert-success-text'), v('--fs-alert-success-bg'), TEXT],
    ['Fokus Styles: alerta de atenção', v('--fs-alert-warning-text'), v('--fs-alert-warning-bg'), TEXT],
    ['Fokus Styles: alerta de erro', v('--fs-alert-danger-text'), v('--fs-alert-danger-bg'), TEXT],
    ['Fokus Styles: dica (tooltip)', v('--fs-tooltip-text'), v('--fs-tooltip-bg'), TEXT],
    ['Fokus Styles: botão de perigo', v('--fs-color-on-danger'), v('--fs-color-danger'), TEXT],
];
// fs-badge-soft-*: texto = tom 45% + texto; fundo = tom 14% sobre a superfície do cartão.
// No admin os tons vêm de --bo-badge-soft-* (theme.css); fora dele, do Fokus Styles.
for (const tone of ['primary', 'secondary', 'success', 'warning', 'danger', 'info']) {
    const base = admin.has(`--bo-badge-soft-${tone}`) ? v(`--bo-badge-soft-${tone}`) : v(`--fs-color-${tone}`);
    pairs.push([`Selo fs-badge-soft-${tone}`, `color-mix(in srgb, ${base} 45%, var(--fs-color-text))`, `color-mix(in srgb, ${base} 14%, transparent)`, TEXT, v('--bo-surface')]);
}

const rows = [];
let failures = 0;
for (const [label, fg, bg, min, base] of pairs) {
    const result = { label, min };
    for (const theme of ['light', 'dark']) {
        const surface = base ? color(base, theme) : { r: 1, g: 1, b: 1, a: 1 };
        const back = over(color(bg, theme), surface);
        const candidates = (Array.isArray(fg) ? fg : [fg]).map((text) => over(color(text, theme), back));
        const front = candidates.reduce((best, item) => (ratio(item, back) > ratio(best, back) ? item : best));
        const value = ratio(front, back);
        result[theme] = { value, fg: hex(front), bg: hex(back), ok: value >= min };
        if (value < min) failures++;
    }
    rows.push(result);
}

const markdown = process.argv.includes('--markdown');
const format = (cell) => `${cell.value.toFixed(2)}:1 ${cell.ok ? '' : 'FALHA '}(${cell.fg} / ${cell.bg})`;
if (markdown) {
    console.log('| Uso | Mínimo | Claro | Escuro |');
    console.log('| --- | --- | --- | --- |');
    for (const row of rows) console.log(`| ${row.label} | ${row.min}:1 | ${format(row.light)} | ${format(row.dark)} |`);
} else {
    for (const row of rows) console.log(`${row.light.ok && row.dark.ok ? 'ok   ' : 'FALHA'} ${row.label.padEnd(52)} mín ${String(row.min).padEnd(3)} claro ${format(row.light).padEnd(32)} escuro ${format(row.dark)}`);
}
if (failures) {
    console.error(`\n${failures} combinação(ões) abaixo do mínimo WCAG AA.`);
    process.exitCode = 1;
} else {
    console.log(`\n${rows.length} pares de tokens atendem ao WCAG AA nos temas claro e escuro.`);
}
