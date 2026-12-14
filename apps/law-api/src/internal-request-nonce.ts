import type { Pool } from 'mysql2/promise';

/** Formato aceito para o identificador de uso único das chamadas internas (o mesmo do canal Law -> Cloud). */
export const INTERNAL_NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** Guarda os identificadores já usados. claim devolve false quando o identificador já foi visto e ainda vale. */
export interface InternalNonceRegistry {
  claim(nonce: string, expiresAtMs: number): Promise<boolean>;
}

/** Registro no MySQL: a chave primária garante o uso único mesmo com mais de uma instância ou depois de reiniciar. */
export function mysqlInternalNonceRegistry(pool: Pool): InternalNonceRegistry {
  return {
    async claim(nonce, expiresAtMs) {
      try {
        await pool.execute('INSERT INTO law_internal_request_nonces (nonce, expires_at_ms) VALUES (?, ?)', [nonce, expiresAtMs]);
        return true;
      } catch (error) {
        if ((error as { code?: string }).code === 'ER_DUP_ENTRY') return false;
        throw error;
      }
    },
  };
}

/** Registro em memória, para testes. */
export function memoryInternalNonceRegistry(): InternalNonceRegistry {
  const seen = new Set<string>();
  return {
    async claim(nonce) {
      if (seen.has(nonce)) return false;
      seen.add(nonce);
      return true;
    },
  };
}

/** Apaga os identificadores vencidos. Roda na limpeza periódica de sessões. */
export async function deleteExpiredInternalNonces(pool: Pool, nowMs: number): Promise<number> {
  const [result] = await pool.execute('DELETE FROM law_internal_request_nonces WHERE expires_at_ms < ?', [nowMs]);
  return (result as { affectedRows?: number }).affectedRows ?? 0;
}
