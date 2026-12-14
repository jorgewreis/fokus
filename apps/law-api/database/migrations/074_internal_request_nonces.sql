-- Identificadores de uso único das chamadas internas assinadas do Fokus Cloud (REI-791, I2): projeção de lotação e
-- resumo da unidade. A chave primária recusa o segundo uso, e a limpeza periódica apaga os vencidos.
CREATE TABLE law_internal_request_nonces (
  nonce VARCHAR(64) NOT NULL,
  expires_at_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (nonce),
  KEY law_internal_request_nonces_expiry (expires_at_ms)
);
