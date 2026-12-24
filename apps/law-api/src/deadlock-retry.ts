/** Tentativas de uma transação que o banco desfez por impasse. */
const ATTEMPTS = 4;

/**
 * Duas transações podem esperar uma pela outra, e o MySQL desfaz uma delas inteira. Como nada foi gravado, repetir é seguro.
 * `work` precisa abrir e encerrar a própria transação, e não ter efeito fora do banco.
 */
export async function retryingDeadlock<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try { return await work(); } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'ER_LOCK_DEADLOCK' || attempt === ATTEMPTS) throw error;
      await new Promise((resolve) => { setTimeout(resolve, attempt * 15 + Math.random() * 25); });
    }
  }
}
