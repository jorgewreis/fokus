import type { LawProcessLinkKind, LawProcessLinkRelation, LawSeveranceReason } from '@fokus/contracts';

/** Uma ligação como está no banco: de onde os dados vieram e quem os recebeu. */
export type ProcessLink = { id: string; source: string; target: string; kind: LawProcessLinkKind; reason: LawSeveranceReason | null; since: string };
export type FamilyMember = { processId: string; relation: LawProcessLinkRelation; link: ProcessLink | null };

/**
 * Fase do processo, pela classe e pelas superiores na tabela do CNJ: 1, flagrante ou apreensão; 2, inquérito e demais investigações; 3, ação;
 * 4, execução. Zero é o processo de apoio, a medida protetiva. Nula, a classe não diz.
 */
export function processPhase(chain: readonly number[]): 0 | 1 | 2 | 3 | 4 | null {
  const phases: Readonly<Record<number, 0 | 1 | 2 | 3 | 4>> = {
    1268: 0, 10967: 0, // Medidas protetivas: Lei Maria da Penha e Estatuto do Idoso
    280: 1, 1461: 1, // Auto de prisão em flagrante e auto de apreensão em flagrante
    277: 2, 1460: 2, // Procedimentos investigatórios, no crime e no ato infracional
    281: 3, 288: 3, 1464: 3, // Ação penal, crimes contra a honra e apuração de ato infracional
    385: 4, 1465: 4, // Execução criminal e de medida socioeducativa
  };
  const code = chain.find((entry) => entry in phases);
  return code === undefined ? null : phases[code]!;
}

export type ImportKind = Exclude<LawProcessLinkKind, 'severance'>;
/**
 * Como a origem pode servir ao destino, com a mais provável primeiro. A medida protetiva, em qualquer das pontas, é sempre de apoio. De fase
 * anterior, é sucessão. De fase posterior, nada: a prisão e o arquivamento iriam para o processo errado. Sem a classe de um dos dois, ou na mesma
 * fase, quem decide é a unidade, e a proposta é a que não tira nada da origem.
 */
export function linkKindsFor(sourceChain: readonly number[], targetChain: readonly number[]): readonly ImportKind[] {
  const [source, target] = [processPhase(sourceChain), processPhase(targetChain)];
  if (source === 0 || target === 0) return ['support'];
  if (source === null || target === null || source === target) return ['support', 'succession'];
  return target > source ? ['succession'] : [];
}

/** Só de fase anterior para a seguinte, ou de apoio. Sem a classe de um dos dois, não se sugere nada. */
export function suggestsLink(sourceChain: readonly number[], targetChain: readonly number[]): boolean {
  const [source, target] = [processPhase(sourceChain), processPhase(targetChain)];
  return source !== null && target !== null && target > source;
}

/** Os processos que vêm depois deste, por qualquer caminho: ligá-los como origem fecharia um círculo. */
export function descendantsOf(processId: string, links: readonly Pick<ProcessLink, 'source' | 'target'>[]): Set<string> {
  const found = new Set<string>();
  const queue = [processId];
  for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
    for (const { source, target } of links) if (source === current && !found.has(target)) { found.add(target); queue.push(target); }
  }
  return found;
}

/**
 * A família do processo, na ordem dos fatos: as origens, da mais antiga à mais próxima, ele, o que saiu dele, os de mesma origem e os de apoio.
 * Quem o perfil não pode abrir aparece, mas o caminho para ali: o que está além dele não é revelado.
 */
export function familyOf(current: string, links: readonly ProcessLink[], readable: ReadonlySet<string>): FamilyMember[] {
  const seen = new Set([current]);
  const walk = (up: boolean): FamilyMember[] => {
    const found: FamilyMember[] = [];
    let frontier = [current];
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const link of links) {
        const [near, far] = up ? [link.target, link.source] : [link.source, link.target];
        if (link.kind === 'support' || !frontier.includes(near) || seen.has(far)) continue;
        seen.add(far);
        found.push({ processId: far, relation: link.kind === 'severance' ? (up ? 'severed_from' : 'severed') : up ? 'origin' : 'result', link });
        if (readable.has(far)) next.push(far);
      }
      frontier = next;
    }
    return found;
  };
  const origins = walk(true);
  const results = walk(false);
  const visibleOrigins = new Set(origins.filter((member) => readable.has(member.processId)).map((member) => member.processId));
  const siblings: FamilyMember[] = [];
  for (const link of links) {
    if (link.kind === 'support' || !visibleOrigins.has(link.source) || seen.has(link.target)) continue;
    seen.add(link.target);
    siblings.push({ processId: link.target, relation: 'sibling', link });
  }
  const support: FamilyMember[] = [];
  for (const link of links) {
    if (link.kind !== 'support') continue;
    const [far, relation] = link.source === current ? [link.target, 'supported' as const] : link.target === current || visibleOrigins.has(link.target) ? [link.source, 'support' as const] : [null, 'support' as const];
    if (far === null || seen.has(far)) continue;
    seen.add(far);
    support.push({ processId: far, relation, link });
  }
  return [...origins.reverse(), { processId: current, relation: 'current', link: null }, ...results, ...siblings, ...support];
}
