-- Avisos do Fokus Cloud na faixa do topo (decisão do Jorge, 24/12/2026): manutenção, instabilidade ou comunicado, no período marcado.
-- São da plataforma, não de uma unidade: units nula vale para todas, e preenchida é a lista de "organizacao/unidade" que vê o aviso.
-- revision é o carimbo do envio assinado: um envio atrasado não desfaz o encerramento que chegou antes dele.
CREATE TABLE law_platform_notices (
  notice_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  kind VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  message VARCHAR(240) NOT NULL,
  units JSON NULL,
  starts_at_ms BIGINT UNSIGNED NOT NULL,
  ends_at_ms BIGINT UNSIGNED NOT NULL,
  revision BIGINT UNSIGNED NOT NULL,
  KEY law_platform_notices_ends (ends_at_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
