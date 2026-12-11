-- REI-726: planos que incluem cada módulo, enviados pelo Cloud, para o aviso do menu quando o módulo está fora do plano da unidade.
ALTER TABLE law_unit_subscription ADD COLUMN offers JSON NULL AFTER grace_until;
