-- Acompanhamento das leis penais (Jorge, 28/12/2026). Tabelas novas, sem mudar nenhuma existente.
-- Última leitura de cada lei no Planalto. É de todo o sistema: o texto da lei é o mesmo para todas as unidades.
CREATE TABLE IF NOT EXISTS law_penal_sources (
  source_code VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  attempted_at TIMESTAMP(3) NOT NULL,
  checked_at TIMESTAMP(3) NULL,
  failure VARCHAR(160) NULL,
  -- Texto em vigor dos artigos acompanhados e a relação de todos os artigos da lei.
  articles JSON NULL,
  PRIMARY KEY (source_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Mudança percebida em um artigo. Também é de todo o sistema. Cada unidade decide a sua aplicação.
CREATE TABLE IF NOT EXISTS law_penal_changes (
  change_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_code VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  article VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  change_kind VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  before_text TEXT NULL,
  after_text TEXT NULL,
  -- Impressão do texto novo: a mesma mudança lida de novo não gera outra linha.
  fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  detected_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (change_id),
  UNIQUE KEY law_penal_changes_once (source_code, article, fingerprint)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_unit_penal_decisions (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  change_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  decision VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  -- Penas confirmadas, por dispositivo: código, nome, artigo, início de vigência, mínimo e máximo em dias e a lei que mudou.
  versions JSON NOT NULL,
  decided_by_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  decided_by_subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  decided_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, change_id),
  CONSTRAINT law_unit_penal_decisions_change_fk FOREIGN KEY (change_id) REFERENCES law_penal_changes (change_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
