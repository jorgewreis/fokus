import { LawApiError, roleNames, type LawAuthorizationView } from '../../../lib/law-api';

/** Perfis que o convite pode atribuir. Só o administrador entrega o perfil de administrador (o servidor confere de novo). */
export const invitableRoles = ['administrator', 'lead', 'server'] as const satisfies ReadonlyArray<LawAuthorizationView['role']>;
export type InvitableRole = (typeof invitableRoles)[number];

export const roleHints: Record<InvitableRole, string> = {
  administrator: 'Gerencia perfis, políticas e a assinatura da unidade.',
  lead: 'Distribui tarefas, edita a agenda e convida pessoas.',
  server: 'Trabalha em tarefas, processos e pessoas, sem gerenciar a unidade.',
};

export function availableRoles(actorRole: LawAuthorizationView['role']): InvitableRole[] {
  return invitableRoles.filter((role) => role !== 'administrator' || actorRole === 'administrator');
}

export function roleLabel(role: string): string {
  return roleNames[role as LawAuthorizationView['role']] ?? 'Perfil personalizado';
}

/** Aplica a máscara 000.000.000-00 enquanto a pessoa digita. */
export function maskCpf(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  return digits.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2');
}

export function isValidCpf(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (length: number) => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) sum += Number(digits[index]) * (length + 1 - index);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

export function isValidEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= 255 && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email);
}

export type InvitationMode = 'invite' | 'register';

/** Texto de erro para a pessoa, sem repetir dados digitados (CPF, e-mail) e sem jargão da API. */
export function describeInvitationError(error: unknown, mode: InvitationMode): string {
  if (error instanceof LawApiError) {
    if (error.status === 403 && error.code === 'permission_denied') return 'Você não tem permissão para convidar ou cadastrar pessoas nesta unidade.';
    if (error.status === 503) return 'O convite pelo Law ainda não foi ativado neste ambiente. Peça ao administrador do sistema para configurar a ligação com o Fokus Cloud.';
    if (error.status === 502) return 'O Fokus Cloud não respondeu. Nada foi enviado; tente novamente em alguns minutos.';
    if (error.status === 422) return mode === 'register'
      ? 'Confira o nome, o CPF e o e-mail: algum deles não é válido.'
      : 'Confira o e-mail e o perfil escolhido.';
    if (error.detail && [403, 404, 409].includes(error.status)) return error.detail;
    if (error.status === 0) return 'Não foi possível falar com o servidor. Confira sua conexão e tente novamente.';
  }
  return 'Não foi possível concluir o pedido. Tente novamente.';
}

export function invitationStateLabel(state: 'pending' | 'expired'): string {
  return state === 'pending' ? 'Convite pendente' : 'Convite vencido';
}
