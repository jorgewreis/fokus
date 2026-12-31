import type { TermOwnerMarks } from './task-model-form';

const OWNERS = { parties: 'Das partes em geral', defense: 'Da defesa', public: 'Do ente público ou do Ministério Público' } as const;
type Owner = keyof typeof OWNERS;

/**
 * De quem é o prazo. A Defensoria Pública tem o dobro no cível e no crime (CPC, art. 186; LC 80/1994, art. 128, I); o ente público e o Ministério
 * Público, só onde vale o CPC (arts. 180 e 183), e nunca no prazo que a lei fixa para eles.
 */
export function TermOwnerField({ value, onChange }: { value: TermOwnerMarks; onChange: (next: Required<TermOwnerMarks>) => void }) {
  const owner: Owner = value.publicTerm ? 'public' : value.defenseTerm ? 'defense' : 'parties';
  return (
    <div>
      <label>De quem é o prazo
        <select value={owner} onChange={(event) => onChange({ defenseTerm: event.target.value === 'defense', publicTerm: event.target.value === 'public' })}>
          {(Object.keys(OWNERS) as Owner[]).map((key) => <option key={key} value={key}>{OWNERS[key]}</option>)}
        </select>
      </label>
      {owner === 'defense' && <p className="panel-note">Quando houver Defensor público entre as pessoas do processo, os dias contam em dobro. Com advogado, contam os dias acima.</p>}
      {owner === 'public' && <p className="panel-note">Os dias contam em dobro nos processos da Vara Cível, de Família e da Fazenda Pública. No crime, na infância e nos juizados, contam os dias acima. Se a lei já fixa o prazo para eles, como os 30 dias da impugnação da Fazenda, escolha “Das partes em geral”.</p>}
    </div>
  );
}
