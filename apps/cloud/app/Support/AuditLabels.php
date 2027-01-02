<?php

namespace App\Support;

use Illuminate\Support\Str;

/** O que cada ação gravada na auditoria quer dizer, em português. Um teste cobra texto para toda ação nova. */
final class AuditLabels
{
    private const TEXTS = [
        // Acesso
        'customer.login_succeeded' => 'Entrou no portal', 'customer.login_failed' => 'Senha recusada no portal', 'customer.logout' => 'Saiu do portal',
        'backoffice.login_succeeded' => 'Entrou no backoffice', 'backoffice.login_failed' => 'Senha recusada no backoffice', 'backoffice.logout' => 'Saiu do backoffice',
        'backoffice.login_origin_locked' => 'Origem bloqueada por tentativas', 'backoffice.mfa_requested' => 'Senha aceita, aguardando o código', 'backoffice.mfa_failed' => 'Código do autenticador recusado',
        // Contas
        'backoffice.account_temporarily_locked' => 'Bloqueio temporário por tentativas', 'backoffice.account_manually_blocked' => 'Conta bloqueada por tentativas',
        'backoffice.mfa_enrolled' => 'Autenticador cadastrado', 'backoffice.mfa_reset_requested' => 'Redefinição do autenticador pedida', 'backoffice.mfa_self_reset' => 'Autenticador redefinido pela própria pessoa',
        'backoffice.password_reset_requested' => 'Redefinição de senha enviada', 'backoffice.user_mfa_reset' => 'Segundo fator do usuário redefinido', 'backoffice.external_user_invited' => 'Pessoa convidada',
        'customer.email_change.requested' => 'Troca de e-mail pedida', 'customer.email_change.confirmed' => 'Troca de e-mail confirmada', 'customer.profile.updated' => 'Dados pessoais alterados', 'customer.mfa_activated' => 'Segundo fator ativado',
        'customer.mfa_recovery_requested' => 'Recuperação do segundo fator pedida', 'customer.mfa_recovery_approved' => 'Recuperação do segundo fator aprovada', 'customer.mfa_recovery_refused' => 'Recuperação do segundo fator recusada',
        // Equipe
        'backoffice.admin_invited' => 'Administrador convidado', 'backoffice.admin_invitation_resent' => 'Convite de administrador reenviado', 'backoffice.admin_invitation_accepted' => 'Convite de administrador aceito',
        'backoffice.admin_profile_updated' => 'Dados do administrador alterados', 'backoffice.admin_email_changed' => 'E-mail do administrador alterado', 'backoffice.admin_role_changed' => 'Papel do administrador alterado',
        'backoffice.admin_blocked' => 'Administrador bloqueado', 'backoffice.admin_unblocked' => 'Administrador desbloqueado', 'backoffice.admin_deactivated' => 'Administrador desativado', 'backoffice.admin_session_ended' => 'Sessão de administrador encerrada',
        'platform.law_support.linked' => 'Conta de suporte no Law ligada', 'platform.law_support.unlinked' => 'Conta de suporte no Law desligada',
        // Suporte
        'backoffice.support_ticket_opened' => 'Chamado aberto', 'backoffice.support_ticket_resolved' => 'Chamado resolvido', 'backoffice.support_ticket_reopened' => 'Chamado reaberto', 'backoffice.support_ticket_law_entry' => 'Entrada no Law por um chamado',
        'backoffice.support_access_started' => 'Acesso de suporte iniciado', 'backoffice.support_access_ended' => 'Acesso de suporte encerrado',
        'backoffice.law_notice_published' => 'Aviso publicado no Law', 'backoffice.law_notice_ended' => 'Aviso do Law encerrado', 'backoffice.law_notices_viewed' => 'Avisos do Law consultados',
        'backoffice.law_suggestion_decided' => 'Sugestão do Law avaliada', 'backoffice.law_suggestion_merged' => 'Sugestões do Law unidas', 'backoffice.law_suggestions_viewed' => 'Sugestões do Law consultadas',
        'backoffice.law_beta_started' => 'Empresa incluída no beta do Law', 'backoffice.law_beta_ended' => 'Participação no beta do Law encerrada',
        // Empresas e unidades
        'backoffice.company_created' => 'Empresa cadastrada', 'backoffice.company_updated' => 'Cadastro da empresa alterado', 'backoffice.company_status_changed' => 'Situação da empresa alterada', 'backoffice.company_deleted' => 'Empresa excluída',
        'backoffice.company_idempotency_revoked' => 'Cadastro repetido de empresa liberado', 'backoffice.law_unit_linked' => 'Unidade ligada ao Law', 'backoffice.law_message_credits_granted' => 'Créditos do WhatsApp concedidos', 'backoffice.law_unit_resent' => 'Dados da unidade reenviados ao Law', 'backoffice.law_units_resent' => 'Dados de todas as unidades reenviados ao Law',
        // Catálogo
        'backoffice.catalog_published' => 'Catálogo publicado', 'backoffice.catalog_publication_deleted' => 'Publicação do catálogo excluída', 'backoffice.catalog_item_archived' => 'Item do catálogo arquivado', 'backoffice.catalog_item_paused' => 'Item do catálogo pausado',
        'backoffice.catalog_module_created' => 'Módulo criado', 'backoffice.catalog_module_updated' => 'Módulo alterado', 'backoffice.catalog_module_activated' => 'Módulo ativado', 'backoffice.catalog_module_published' => 'Módulo publicado', 'backoffice.catalog_module_deleted' => 'Módulo excluído',
        'backoffice.catalog_product_created' => 'Produto criado', 'backoffice.catalog_product_updated' => 'Produto alterado', 'backoffice.catalog_product_activated' => 'Produto ativado', 'backoffice.catalog_product_paused' => 'Produto pausado', 'backoffice.catalog_product_deleted' => 'Produto excluído',
        'backoffice.catalog_plan_activated' => 'Plano ativado', 'backoffice.catalog_plan_published' => 'Plano publicado', 'backoffice.plan_created' => 'Plano criado', 'backoffice.plan_updated' => 'Plano alterado', 'backoffice.plan_modules_updated' => 'Módulos do plano alterados', 'backoffice.plan_deleted' => 'Plano excluído',
        // Vouchers
        'backoffice.voucher_created' => 'Voucher criado', 'backoffice.voucher_updated' => 'Voucher alterado', 'backoffice.voucher_paused' => 'Voucher pausado', 'backoffice.voucher_reactivated' => 'Voucher reativado', 'backoffice.voucher_archived' => 'Voucher arquivado', 'backoffice.voucher_deleted' => 'Voucher excluído',
        'backoffice.voucher_code_batch_generated' => 'Lote de códigos gerado', 'backoffice.voucher_code_batch_activated' => 'Lote de códigos ativado', 'backoffice.voucher_code_batch_discarded' => 'Lote de códigos descartado', 'backoffice.voucher_code_batch_revoked' => 'Lote de códigos revogado',
        'backoffice.voucher_code_batch_code_looked_up' => 'Código de voucher consultado', 'backoffice.voucher_code_batch_code_revoked' => 'Código de voucher revogado', 'backoffice.voucher_code_batch_report_exported' => 'Relatório do lote de códigos exportado',
        // Assinaturas e cobrança
        'backoffice.subscription_checkout_created' => 'Cobrança assistida criada', 'backoffice.subscription_change_cancelled' => 'Mudança de contrato cancelada', 'backoffice.subscription_free_voucher_activated' => 'Voucher gratuito ativado', 'backoffice.subscription_public_name_updated' => 'Nome público da assinatura alterado',
        'backoffice.billing_queue_exported' => 'Fila de cobrança exportada', 'backoffice.audit_trail_exported' => 'Trilha de auditoria exportada', 'backoffice.refund_requested' => 'Reembolso solicitado', 'backoffice.product_interest_status_updated' => 'Situação do interessado alterada',
        'billing.payment_status_updated' => 'Situação do pagamento atualizada', 'billing.payment_created_by_assisted_checkout' => 'Pagamento criado pela cobrança assistida', 'billing.payment_cancelled_by_trial_voucher' => 'Pagamento cancelado por voucher de teste', 'billing.payment_reconciled' => 'Pagamento conciliado', 'billing.payment_refunded' => 'Pagamento reembolsado',
        'billing.checkout_compensation_confirmed' => 'Cancelamento de cobrança órfã confirmado', 'billing.reconciliation_alert_opened' => 'Alerta de conciliação aberto', 'billing.reconciliation_reviewed' => 'Divergência em revisão', 'billing.reconciliation_corrected' => 'Divergência corrigida', 'billing.reconciliation_discarded' => 'Divergência descartada',
        'billing.refund_approved' => 'Reembolso aprovado', 'billing.refund_refused' => 'Reembolso recusado', 'billing.refund_execution_started' => 'Reembolso enviado ao Mercado Pago', 'billing.refund_executed' => 'Reembolso executado', 'billing.refund_execution_unconfirmed' => 'Reembolso sem confirmação do Mercado Pago',
        'billing.refund_lookup_unconfirmed' => 'Consulta do reembolso sem confirmação', 'billing.refund_provider_id_collision' => 'Reembolso com identificador repetido no Mercado Pago',
        'billing.subscription_status_updated' => 'Situação da assinatura atualizada', 'billing.subscription_reconciled' => 'Assinatura conciliada', 'billing.subscription_activated_by_trial_voucher' => 'Assinatura ativada por voucher de teste',
        'billing.subscription_suspended_for_delinquency' => 'Assinatura suspensa por inadimplência', 'billing.subscription_trial_expired' => 'Período de teste encerrado',
        'billing.voucher_redemption_reserved' => 'Voucher reservado', 'billing.voucher_redemption_confirmed' => 'Uso do voucher confirmado', 'billing.voucher_redemption_released' => 'Reserva de voucher liberada', 'subscription_change_applied' => 'Mudança de contrato aplicada',
        // Uso do Lead
        'usage_credential_created' => 'Credencial de uso criada', 'usage_credential_rotated' => 'Credencial de uso renovada', 'usage_credential_revoked' => 'Credencial de uso revogada', 'usage_ingestion_denied' => 'Envio de uso recusado',
        // Consultas
        'backoffice.dashboard_viewed' => 'Painel consultado', 'backoffice.global_search' => 'Busca geral feita', 'backoffice.companies_viewed' => 'Empresas consultadas', 'backoffice.company_viewed' => 'Ficha da empresa aberta', 'backoffice.company_people_viewed' => 'Pessoas da empresa consultadas',
        'backoffice.user_directory_viewed' => 'Usuários consultados', 'backoffice.user_detail_viewed' => 'Dados da conta consultados', 'backoffice.product_interests_viewed' => 'Interessados consultados', 'backoffice.product_interest_viewed' => 'Interessado consultado',
        'backoffice.subscriptions_viewed' => 'Assinaturas consultadas', 'backoffice.subscription_viewed' => 'Assinatura consultada', 'backoffice.billing_queue_viewed' => 'Fila de cobrança consultada', 'backoffice.payments_viewed' => 'Pagamentos consultados', 'backoffice.payment_viewed' => 'Pagamento consultado',
        'backoffice.refunds_viewed' => 'Reembolsos consultados', 'backoffice.refund_viewed' => 'Reembolso consultado', 'backoffice.reconciliation_viewed' => 'Conciliação consultada', 'backoffice.reconciliation_detail_viewed' => 'Divergência consultada',
        'backoffice.catalog_review_viewed' => 'Revisão do catálogo consultada', 'backoffice.voucher_viewed' => 'Voucher consultado', 'backoffice.support_tickets_viewed' => 'Chamados consultados', 'backoffice.mfa_recoveries_viewed' => 'Pedidos de recuperação consultados',
        'backoffice.platform_admins_viewed' => 'Administradores consultados', 'backoffice.platform_admin_security_events_viewed' => 'Eventos de segurança consultados', 'backoffice.admin_sessions_viewed' => 'Sessões da equipe consultadas',
    ];

    public static function has(string $action): bool
    {
        return isset(self::TEXTS[$action]);
    }

    /** @return list<string> ações cujo texto contém o termo, sem diferenciar maiúsculas nem acentos */
    public static function matching(string $term): array
    {
        $plain = fn (string $text): string => Str::lower(Str::ascii($text));

        return array_keys(array_filter(self::TEXTS, fn (string $text): bool => str_contains($plain($text), $plain($term))));
    }

    /** Ação antiga sem texto aparece como o código legível, para nenhum evento ficar de fora. */
    public static function text(string $action): string
    {
        return self::TEXTS[$action] ?? ucfirst(trim(str_replace(['.', '_'], ' ', preg_replace('/^(backoffice|billing|customer|platform)\./', '', $action))));
    }
}
