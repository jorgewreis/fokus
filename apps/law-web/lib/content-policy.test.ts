import { describe, expect, it } from 'vitest';
import { pagePolicy, policyTemplate } from './content-policy';

const origins = { connect: 'https://api.exemplo.test', images: ['https://cdn.exemplo.test'], frame: 'https://antigo.exemplo.test', ancestors: ['https://vara.exemplo.test'] };

describe('política de conteúdo', () => {
  it('só roda script com o número da página; nada de script em linha ou eval', () => {
    const policy = pagePolicy(policyTemplate(origins), 'abc123', '/processos', undefined);
    const scripts = policy.split('; ').find((part) => part.startsWith('script-src '));
    expect(scripts).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(policy).toContain("script-src-attr 'none'");
    expect(policy).not.toContain('{nonce}');
  });

  it('leva só as origens do ambiente, e sem origem fecha', () => {
    const policy = policyTemplate(origins);
    for (const part of ['connect-src \'self\' https://api.exemplo.test', 'frame-src https://antigo.exemplo.test', "frame-ancestors 'self' https://vara.exemplo.test", 'blob: https://cdn.exemplo.test']) expect(policy).toContain(part);
    const closed = policyTemplate({ images: [], ancestors: [] });
    for (const part of ["connect-src 'self';", "frame-src 'none'", "frame-ancestors 'none'"]) expect(closed).toContain(part);
  });

  it('só a entrada de suporte pode enviar formulário ao login do Cloud', () => {
    const at = (path: string, issuer?: string) => pagePolicy(policyTemplate(origins), 'x', path, issuer).split('; ').find((part) => part.startsWith('form-action'));
    expect(at('/auth/support', 'https://cloud.exemplo.test/')).toBe("form-action 'self' https://cloud.exemplo.test");
    expect([at('/processos', 'https://cloud.exemplo.test'), at('/auth/support', 'inválido'), at('/auth/support')]).toEqual(Array(3).fill("form-action 'self'"));
  });
});
