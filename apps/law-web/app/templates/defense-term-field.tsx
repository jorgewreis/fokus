/** Marca do prazo que é da defesa: a Defensoria Pública tem o dobro (CPC, art. 186; LC 80/1994, art. 128, I), no cível e no crime. */
export function DefenseTermField({ value, onChange }: { value: boolean; onChange: (next: boolean) => void }) {
  return (
    <div>
      <label className="performer__check"><input type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} /> É prazo da defesa</label>
      {value && <p className="panel-note">Quando houver Defensor público entre as pessoas do processo, os dias contam em dobro. Com advogado, contam os dias acima.</p>}
    </div>
  );
}
