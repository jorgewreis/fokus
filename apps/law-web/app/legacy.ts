/**
 * Telas do site antigo da Vara (PHP) abertas dentro do Fokus Law, na Etapa 1 da migração gradual:
 * o Fokus é a casca e as telas PHP ainda não reescritas ficam reunidas no círculo "Antigo"
 * (decisão do Jorge, 10/12/2026), agrupadas pelas seções do menu antigo, num iframe de
 * `frame.php?page=<chave>` do site.
 *
 * A lista é fechada, como a do próprio frame.php: só estas chaves viram endereço, e o site continua
 * conferindo sessão e perfil a cada abertura. Sem a origem do site configurada, nada aparece.
 */

export type LegacyPage = {
  /** Chave do frame.php. */
  key: string;
  label: string;
  /** Seção do menu antigo, que vira o agrupamento dentro de "Antigo". */
  group: string;
};

/** Mesma ordem e mesmos nomes do menu do site (home.php), sem o Dashboard antigo (o painel de cada módulo o substitui, decisão do Jorge de 10/12/2026) e sem o item do próprio Fokus. */
export const legacyPages: readonly LegacyPage[] = [
  { key: 'cartasexpedidas', label: 'Cartas Expedidas', group: 'Cartório' },
  { key: 'cartasrecebidas', label: 'Cartas Recebidas', group: 'Cartório' },
  { key: 'editais', label: 'Editais', group: 'Cartório' },
  { key: 'medidasprotetivas', label: 'Medidas Protetivas', group: 'Cartório' },
  { key: 'guias', label: 'Guias', group: 'Cartório' },
  { key: 'oficioscartorio', label: 'Ofícios', group: 'Cartório' },
  { key: 'oficiosgabinete', label: 'Ofícios', group: 'Gabinete' },
  { key: 'reuspresos', label: 'Réus Presos', group: 'Gabinete' },
  { key: 'reuspresossubstituto', label: 'Réus Presos - Substituto', group: 'Gabinete' },
  { key: 'monitoramentogabinete', label: 'Monitoramento', group: 'Gabinete' },
  { key: 'salapauta', label: 'Pauta de Audiências', group: 'Sala de Audiências' },
  { key: 'salaata', label: 'Atas de Audiências', group: 'Sala de Audiências' },
  { key: 'salapaineldia', label: 'Painel do dia', group: 'Sala de Audiências' },
  { key: 'estudapauta', label: 'Pauta', group: 'Estudantes' },
  { key: 'estudapainel', label: 'Painel em tempo real', group: 'Estudantes' },
  { key: 'consultapartes', label: 'Consulta Partes', group: 'Consultas' },
  { key: 'consultaprocessos', label: 'Consulta Processos', group: 'Consultas' },
  { key: 'instituicoespublicas', label: 'Consulta Órgãos', group: 'Consultas' },
  { key: 'skills', label: 'Skills', group: 'Ferramentas' },
  { key: 'regrasalocacao', label: 'Regras de alocação', group: 'Ferramentas' },
  { key: 'usuarioslist', label: 'Usuários', group: 'Admin' },
  { key: 'feriadoslist', label: 'Feriados', group: 'Admin' },
];

const LEGACY_BASE = '/legado';

export function legacyHref(key: string): string {
  return `${LEGACY_BASE}/${key}`;
}

export function legacyPage(key: string): LegacyPage | null {
  return legacyPages.find((page) => page.key === key) ?? null;
}

/** A chave de uma rota /legado/<chave>, ou null fora dela. */
export function legacyKeyForPath(pathname: string): string | null {
  const match = /^\/legado\/([a-z0-9]+)\/?$/.exec(pathname);
  return match?.[1] ?? null;
}

/**
 * Origem do site da Vara (por exemplo https://dev.ios1vcrime.com.br). Só aceita https, ou http em
 * loopback para desenvolvimento; qualquer outro valor desliga os itens legados.
 */
export function parseLegacyOrigin(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export const legacyOrigin = parseLegacyOrigin(process.env.NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN);

export function legacyFrameUrl(origin: string, key: string): string {
  return `${origin}/frame.php?page=${encodeURIComponent(key)}`;
}

export type LegacyToast = { kind: 'success' | 'error' | 'info'; message: string };

/**
 * Tradução das mensagens que as telas PHP mandam à janela de cima. Hoje só o aviso (APP_TOAST, do
 * toast-helper.js do site) sai da tela; as demais mensagens são trocadas dentro do próprio site.
 * Mensagens de outra origem são ignoradas.
 */
export function readLegacyMessage(origin: string | null, event: { origin: string; data: unknown }): LegacyToast | null {
  if (!origin || event.origin !== origin) return null;
  const data = event.data as { type?: unknown; payload?: unknown } | null;
  if (!data || typeof data !== 'object' || data.type !== 'APP_TOAST') return null;
  const payload = typeof data.payload === 'string' ? { message: data.payload } : (data.payload as { type?: unknown; message?: unknown; title?: unknown } | null);
  if (!payload || typeof payload !== 'object') return null;
  const message = [payload.title, payload.message].filter((part): part is string => typeof part === 'string' && part.trim() !== '').join(': ').slice(0, 300);
  if (!message) return null;
  const kind = payload.type === 'success' ? 'success' : payload.type === 'error' || payload.type === 'danger' ? 'error' : 'info';
  return { kind, message };
}
