import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * REI-836: guarda estática do modelo global. O Law atende várias unidades, então (1) nenhuma consulta a tabela da
 * unidade sai sem o escopo da organização e (2) nenhum fuso, cidade ou deslocamento fixo da unidade piloto volta ao
 * código. É uma checagem de texto, não de SQL: um trecho que cita organization_id conta como filtrado, e os fragmentos
 * de escopo nomeados abaixo (constantes com organization_id e unit_id) contam como o próprio filtro.
 */
const sourceDir = fileURLToPath(new URL('../src/', import.meta.url));
const sources = readdirSync(sourceDir).filter((name) => name.endsWith('.ts')).map((name) => ({ name, text: readFileSync(join(sourceDir, name), 'utf8') }));

/** Tabelas sem organization_id: identidade, sessão, nonces e catálogos nacionais do CNJ. */
const GLOBAL_TABLES = ['law_sessions', 'law_support_sessions', 'law_consumed_oidc_tokens', 'law_internal_request_nonces', 'law_cnj_table_items', 'law_cnj_sync_runs', 'law_user_identity_links',
  // Execuções do arquivamento da auditoria (REI-839): job entre unidades, sem dado de unidade.
  'law_audit_archive_runs',
  // Contadores do limite de requisições (REI-845): chave em hash, sem unidade.
  'law_rate_limit_buckets',
  // Marca da correção única dos horários do DataJud, sem dado de unidade.
  'law_court_time_correction_runs',
  // Avisos do Cloud para a faixa do topo: da plataforma, com as unidades que os veem na própria linha.
  'law_platform_notices',
  // Leitura das leis penais no Planalto: o texto da lei é o mesmo para todas as unidades. A decisão de cada uma tem a sua tabela.
  'law_penal_sources', 'law_penal_changes',
  // Situação do modelo do WhatsApp na Meta: uma linha para toda a plataforma.
  'law_whatsapp_state'];
/** Fragmentos interpolados que carregam o escopo (WHERE organization_id = ? AND unit_id = ? ...). */
const SCOPE_FRAGMENTS = ['${byPerson}', '${where}', '${where.sql}'];
/** Rotinas que percorrem todas as unidades de propósito; cada uma localiza a linha pelo identificador próprio já reservado. */
const CROSS_UNIT: Array<{ file: string; pattern: RegExp; reason: string }> = [
  { file: 'central-snapshots.ts', pattern: /SELECT DISTINCT time_zone AS timeZone FROM law_units/, reason: 'fusos em uso, para agrupar o retrato diário' },
  { file: 'clock-correction.ts', pattern: /law_clock_correction_runs/, reason: 'marca única por banco da correção de horários (REI-940), sem dado de unidade' },
  { file: 'unit-time-zone.ts', pattern: /SELECT DISTINCT time_zone AS timeZone FROM law_units WHERE status = 'active'/, reason: 'fusos dos jobs diários' },
  { file: 'court-consultations.ts', pattern: /^\s*UPDATE\s+law_court_consultations\s+SET\s+(status|movement_claim_token|movement_status)/, reason: 'worker das consultas, pela reserva (claim_token)' },
  { file: 'people.ts', pattern: /^\s*SELECT person_id AS personId, person_nature AS nature/, reason: 'fragmento selectPerson, sempre seguido de byPerson ou do WHERE da unidade' },
  { file: 'messages.ts', pattern: /^\s*UPDATE\s+law_message_deliveries\s+SET\s+status/, reason: 'worker das entregas, pelo delivery_id reservado' },
  { file: 'notice-contact.ts', pattern: /^DELETE FROM law_message_contact_codes WHERE expires_at_ms <= \?/, reason: 'limpeza dos códigos vencidos do e-mail dos avisos' },
  { file: 'control-report-delivery.ts', pattern: /^SELECT \$\{queuedColumns\} FROM law_control_list_reports AS rp WHERE/, reason: 'envio interrompido e fim da guarda das relações; cada uma é atualizada com a unidade dela' },
  { file: 'whatsapp-webhook.ts', pattern: /^UPDATE law_message_deliveries SET status = 'sent', failure_code = NULL, finished_at = CURRENT_TIMESTAMP\(3\) WHERE delivery_id = \?/, reason: 'confirmação da Meta, pelo delivery_id' },
  { file: 'whatsapp.ts', pattern: /^DELETE FROM law_whatsapp_links WHERE expires_at_ms <= \?/, reason: 'limpeza dos pedidos de conexão vencidos' },
  { file: 'law-beta.ts', pattern: /^DELETE FROM law_beta_units$/, reason: 'cópia da lista do Cloud, regravada inteira a cada busca' },
];

function statements(): Array<{ file: string; sql: string }> {
  const found: Array<{ file: string; sql: string }> = [];
  const literal = /`((?:[^`\\]|\\.)*)`|'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g;
  for (const { name, text } of sources) {
    for (const match of text.matchAll(literal)) {
      const sql = match[1] ?? match[2] ?? match[3] ?? '';
      if (/\b(SELECT|UPDATE|DELETE|INSERT)\b/.test(sql) && /\blaw_\w+/.test(sql)) found.push({ file: name, sql });
    }
  }
  return found;
}

describe('guarda do modelo global (REI-836)', () => {
  it('filtra pela organização toda consulta a tabela da unidade, salvo as rotinas entre unidades listadas', () => {
    const all = statements();
    expect(all.length).toBeGreaterThan(300);
    const used = new Set<number>();
    const unscoped = all.filter(({ file, sql }) => {
      if (/organization_id/.test(sql) || SCOPE_FRAGMENTS.some((fragment) => sql.includes(fragment))) return false;
      const tables = [...sql.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+(law_\w+)/g)].map((match) => match[1]);
      if (tables.length > 0 && tables.every((table) => GLOBAL_TABLES.includes(table))) return false;
      const allowed = CROSS_UNIT.findIndex((entry) => entry.file === file && entry.pattern.test(sql));
      if (allowed >= 0) { used.add(allowed); return false; }
      return true;
    });
    expect(unscoped.map(({ file, sql }) => `${file}: ${sql.replace(/\s+/g, ' ').trim().slice(0, 140)}`)).toEqual([]);
    // Entrada que não casa mais com nada sai da lista: a exceção não pode sobreviver à rotina.
    expect(CROSS_UNIT.filter((_, index) => !used.has(index)).map((entry) => `${entry.file}: ${entry.reason}`)).toEqual([]);
  });

  it('não fixa fuso, deslocamento ou cidade da unidade piloto no código', () => {
    const offenders = sources.flatMap(({ name, text }) => {
      const found: string[] = [];
      if (name !== 'unit-time-zone.ts' && text.includes('America/Bahia')) found.push(`${name}: America/Bahia`);
      if (/[T\d]-03:00/.test(text)) found.push(`${name}: -03:00`);
      if (/Ilh[eé]us/.test(text)) found.push(`${name}: Ilhéus`);
      if (/\bBAHIA_|\bbahia(Day|Stamp|DayBounds)|msUntilBahia|dailyAtBahia|hourBahia/.test(text)) found.push(`${name}: helper fixo da Bahia`);
      return found;
    });
    expect(offenders).toEqual([]);
  });
});
