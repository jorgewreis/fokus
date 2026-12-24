import { describe, expect, it, vi } from 'vitest';
import { retryingDeadlock } from '../src/deadlock-retry.js';

const deadlock = () => Object.assign(new Error('Deadlock found'), { code: 'ER_LOCK_DEADLOCK' });

describe('repetição da transação desfeita por impasse', () => {
  it('repete até dar certo e devolve o resultado', async () => {
    const work = vi.fn().mockRejectedValueOnce(deadlock()).mockRejectedValueOnce(deadlock()).mockResolvedValue('ok');
    await expect(retryingDeadlock(work)).resolves.toBe('ok');
    expect(work).toHaveBeenCalledTimes(3);
  });
  it('desiste depois de quatro tentativas, e não repete outro erro', async () => {
    const stuck = vi.fn().mockRejectedValue(deadlock());
    await expect(retryingDeadlock(stuck)).rejects.toThrow('Deadlock found');
    expect(stuck).toHaveBeenCalledTimes(4);
    const other = vi.fn().mockRejectedValue(new Error('outro'));
    await expect(retryingDeadlock(other)).rejects.toThrow('outro');
    expect(other).toHaveBeenCalledTimes(1);
  });
});
