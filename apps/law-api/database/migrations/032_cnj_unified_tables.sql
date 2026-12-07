CREATE TABLE IF NOT EXISTS law_cnj_table_items (
  kind ENUM('class', 'subject') NOT NULL,
  code INT UNSIGNED NOT NULL,
  name VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  parent_code INT UNSIGNED NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  table_version VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  synced_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (kind, code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
