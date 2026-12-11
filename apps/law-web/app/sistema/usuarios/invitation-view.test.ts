import { describe, expect, it } from 'vitest';
import { LawApiError } from '../../../lib/law-api';
import { availableRoles, describeInvitationError, invitationStateLabel, isValidCpf, isValidEmail, maskCpf, roleLabel } from './invitation-view';

describe('CPF no formulário', () => {
  it('aplica a máscara enquanto digita e ignora o que não é número', () => {
    expect(maskCpf('5')).toBe('5');
    expect(maskCpf('5299')).toBe('529.9');
    expect(maskCpf('529982')).toBe('529.982');
    expect(maskCpf('5299822')).toBe('529.982.2');
    expect(maskCpf('52998224725')).toBe('529.982.247-25');
    expect(maskCpf('529.982.247-25999')).toBe('529.982.247-25');
    expect(maskCpf('abc')).toBe('');
  });

  it('valida os dígitos verificadores e recusa repetidos', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('529.982.247-26')).toBe(false);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCpf('123')).toBe(false);
  });
});

describe('e-mail e perfis', () => {
  it('confere o formato do e-mail', () => {
    expect(isValidEmail('pessoa@example.test')).toBe(true);
    expect(isValidEmail(' pessoa@example.test ')).toBe(true);
    expect(isValidEmail('sem-arroba')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
  });

  it('só o administrador escolhe o perfil de administrador', () => {
    expect(availableRoles('administrator')).toEqual(['administrator', 'lead', 'server']);
    expect(availableRoles('lead')).toEqual(['lead', 'server']);
    expect(roleLabel('lead')).toBe('Chefia');
    expect(roleLabel('custom_x')).toBe('Perfil personalizado');
  });
});

describe('mensagens', () => {
  it('traduz cada falha sem repetir dados digitados', () => {
    expect(describeInvitationError(new LawApiError(503, 'invitations_unavailable'), 'invite')).toContain('ainda não foi ativado');
    expect(describeInvitationError(new LawApiError(502, 'cloud_unavailable'), 'invite')).toContain('Nada foi enviado');
    expect(describeInvitationError(new LawApiError(422, 'invalid_request'), 'register')).toContain('CPF');
    expect(describeInvitationError(new LawApiError(409, 'cloud_refused', 'Esta pessoa já possui vínculo com a empresa.'), 'register')).toBe('Esta pessoa já possui vínculo com a empresa.');
    expect(describeInvitationError(new LawApiError(404, 'cloud_refused', 'Não há conta no Fokus Cloud com este e-mail.'), 'invite')).toContain('Não há conta');
    expect(describeInvitationError(new Error('x'), 'invite')).toContain('Tente novamente');
    expect(invitationStateLabel('pending')).toBe('Convite pendente');
    expect(invitationStateLabel('expired')).toBe('Convite vencido');
  });
});
