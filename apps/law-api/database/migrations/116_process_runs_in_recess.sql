-- Prazo que corre no recesso por decisão do juiz (Jorge, 30/12/2026, CPP, art. 798-A, III): marca do processo, usada na contagem dos prazos.
-- Réu preso e Lei Maria da Penha não dependem dela: a prioridade e a classe do processo já dizem.
ALTER TABLE law_processes
  ADD COLUMN runs_in_recess BOOLEAN NOT NULL DEFAULT FALSE;
