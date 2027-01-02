<?php

// Metadata assertions for the disposable upgrade harness, never production DDL.
use Illuminate\Support\Facades\DB;

function originRequire(bool $condition, string $label): void
{
    if (! $condition) {
        throw new RuntimeException('Origin fixture: '.$label);
    }
}

function originMetadata(): array
{
    if (DB::getDriverName() !== 'mysql') {
        return ['driver' => DB::getDriverName()];
    }
    $queries = [
        'columns' => 'SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE,COLUMN_DEFAULT,EXTRA,CHARACTER_SET_NAME,COLLATION_NAME,GENERATION_EXPRESSION FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION',
        'indexes' => 'SELECT TABLE_NAME,INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME,COLLATION,SUB_PART,INDEX_TYPE,IS_VISIBLE,EXPRESSION FROM information_schema.statistics WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX',
        'foreign_keys' => 'SELECT k.TABLE_NAME,k.CONSTRAINT_NAME,k.COLUMN_NAME,k.ORDINAL_POSITION,k.REFERENCED_TABLE_NAME,k.REFERENCED_COLUMN_NAME,r.UPDATE_RULE,r.DELETE_RULE FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME AND r.TABLE_NAME=k.TABLE_NAME WHERE k.TABLE_SCHEMA=DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY k.TABLE_NAME,k.CONSTRAINT_NAME,k.ORDINAL_POSITION',
        'tables' => 'SELECT TABLE_NAME,ENGINE,TABLE_COLLATION FROM information_schema.tables WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME',
    ];
    $result = ['driver' => 'mysql'];
    foreach ($queries as $key => $query) {
        $result[$key] = DB::connection()->getPdo()->query($query)->fetchAll(PDO::FETCH_NUM);
    }

    return $result;
}

function originAllowedColumns(): array
{
    // Exact reviewed additions, including type/nullability. No wildcard columns.
    $columns = [
        ['payments', 'provider_checkout_url', 'varchar(512)', 'YES'],
        ['law_cases', 'internal_confidentiality_level', 'varchar(24)', 'YES'],
        ['law_cases', 'source_confidentiality_level', 'varchar(24)', 'YES'],
        ['law_cases', 'last_official_movement_at', 'timestamp', 'YES'],
        // Customer TOTP for OIDC (2026_12_03) and platform admin link for Law support (2026_12_09).
        ['users', 'oidc_totp_secret', 'text', 'YES'],
        ['users', 'oidc_totp_enabled_at', 'timestamp', 'YES'],
        ['users', 'oidc_totp_last_counter', 'bigint unsigned', 'YES'],
        ['users', 'platform_admin_id', 'char(30)', 'YES'],
        // Law projection keys (2026_12_06).
        ['law_units', 'law_organization_id', 'varchar(64)', 'YES'],
        ['law_units', 'law_unit_id', 'varchar(64)', 'YES'],
        // Platform admin TOTP (2026_12_10) and session generation (2026_12_13).
        ['platform_admins', 'totp_secret', 'text', 'YES'],
        ['platform_admins', 'totp_enabled_at', 'timestamp', 'YES'],
        ['platform_admins', 'totp_last_counter', 'bigint unsigned', 'YES'],
        ['platform_admins', 'session_generation', 'int unsigned', 'NO'],
        // Usage ingestion credential reference (2026_12_14).
        ['usage_snapshots', 'credential_id', 'char(30)', 'YES'],
        // Voucher code batches (2026_12_15): additive columns only; no existing column changes.
        ['vouchers', 'code_mode', "enum('single','batch')", 'NO'],
        ['voucher_redemption_reservations', 'voucher_code_id', 'char(30)', 'YES'],
        ['voucher_redemptions', 'voucher_code_id', 'char(30)', 'YES'],
        // Law unit institution data and access lifecycle (2026_12_16) and unit time zone (2026_12_18): additive columns only.
        ['law_units', 'court_name', 'varchar(160)', 'YES'],
        ['law_units', 'comarca', 'varchar(120)', 'YES'],
        ['law_units', 'court_division', 'varchar(160)', 'YES'],
        ['law_units', 'cnj_organ_code', 'varchar(16)', 'YES'],
        ['law_units', 'logo_url', 'varchar(500)', 'YES'],
        ['law_units', 'institutional_email', 'varchar(200)', 'YES'],
        ['law_units', 'public_name', 'varchar(160)', 'YES'],
        ['law_units', 'address', 'varchar(300)', 'YES'],
        ['law_units', 'city', 'varchar(120)', 'YES'],
        ['law_units', 'contact', 'varchar(200)', 'YES'],
        ['law_units', 'time_zone', 'varchar(64)', 'NO'],
        ['law_unit_memberships', 'bond_type', 'varchar(24)', 'YES'],
        ['law_unit_memberships', 'valid_until', 'date', 'YES'],
        ['law_unit_memberships', 'suspended_at', 'timestamp', 'YES'],
        ['law_unit_memberships', 'suspended_reason', 'varchar(40)', 'YES'],
        ['law_unit_memberships', 'expiry_escalated_on', 'date', 'YES'],
        ['plans', 'audience', 'varchar(32)', 'YES'],
    ];
    $tables = [
        'law_unit_bond_policies' => [
            'company_id' => ['char(30)', 'NO'], 'law_unit_id' => ['char(30)', 'NO'], 'bond_type' => ['varchar(24)', 'NO'],
            'requires_validity' => ['tinyint(1)', 'NO'], 'updated_by' => ['char(30)', 'YES'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'law_access_reviews' => [
            'id' => ['char(30)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_unit_id' => ['char(30)', 'NO'],
            'period' => ['varchar(8)', 'NO'], 'status' => ['varchar(16)', 'NO'], 'due_on' => ['date', 'NO'],
            'escalated_at' => ['timestamp', 'YES'], 'closed_at' => ['timestamp', 'YES'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'law_access_review_items' => [
            'id' => ['char(30)', 'NO'], 'review_id' => ['char(30)', 'NO'], 'law_unit_membership_id' => ['char(30)', 'NO'],
            'company_membership_id' => ['char(30)', 'NO'], 'role_code' => ['varchar(32)', 'NO'], 'elevated' => ['tinyint(1)', 'NO'],
            'decision' => ['varchar(16)', 'YES'], 'decided_by' => ['char(30)', 'YES'], 'decided_at' => ['timestamp', 'YES'],
            'note' => ['varchar(500)', 'YES'], 'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'law_unit_deliveries' => [
            'id' => ['char(30)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_unit_id' => ['char(30)', 'NO'],
            'company_membership_id' => ['char(30)', 'YES'], 'kind' => ['varchar(16)', 'NO'], 'status' => ['varchar(16)', 'NO'],
            'reason' => ['varchar(32)', 'YES'], 'http_status' => ['smallint unsigned', 'YES'], 'content' => ['json', 'YES'],
            'attempted_at' => ['timestamp', 'NO'],
        ],
        'oidc_authorization_codes' => [
            'code_hash' => ['char(64)', 'NO'], 'user_id' => ['char(30)', 'NO'], 'client_id' => ['varchar(100)', 'NO'],
            'redirect_uri' => ['varchar(2048)', 'NO'], 'nonce' => ['varchar(256)', 'NO'], 'code_challenge' => ['char(43)', 'NO'],
            'mfa_method' => ['varchar(32)', 'NO'], 'law_organization_id' => ['varchar(64)', 'YES'], 'law_unit_id' => ['varchar(64)', 'YES'],
            'authenticated_at' => ['timestamp', 'NO'], 'expires_at' => ['timestamp', 'NO'], 'consumed_at' => ['timestamp', 'YES'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'oidc_recovery_codes' => [
            'id' => ['bigint unsigned', 'NO'], 'user_id' => ['char(30)', 'NO'], 'code_hash' => ['char(64)', 'NO'],
            'used_at' => ['timestamp', 'YES'], 'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'oidc_mfa_recovery_requests' => [
            'id' => ['bigint unsigned', 'NO'], 'user_id' => ['char(30)', 'NO'], 'company_id' => ['char(30)', 'NO'],
            'status' => ['varchar(20)', 'NO'], 'requested_at' => ['timestamp', 'NO'], 'deadline_at' => ['timestamp', 'NO'],
            'decided_by_user_id' => ['char(30)', 'YES'], 'decided_by_platform_admin_id' => ['char(30)', 'YES'],
            'decided_at' => ['timestamp', 'YES'], 'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'platform_admin_sessions' => [
            'id' => ['char(30)', 'NO'], 'platform_admin_id' => ['char(30)', 'NO'], 'session_hash' => ['char(64)', 'NO'],
            'ip_address' => ['varchar(45)', 'YES'], 'user_agent' => ['varchar(500)', 'YES'], 'started_at' => ['timestamp', 'NO'],
            'last_seen_at' => ['timestamp', 'NO'], 'ended_at' => ['timestamp', 'YES'], 'end_reason' => ['varchar(16)', 'YES'],
            'ended_by_platform_admin_id' => ['char(30)', 'YES'],
        ],
        'support_tickets' => [
            'id' => ['bigint unsigned', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_unit_id' => ['char(30)', 'YES'],
            'subject' => ['varchar(160)', 'NO'], 'details' => ['varchar(2000)', 'YES'], 'status' => ['varchar(16)', 'NO'],
            'resolution' => ['varchar(1000)', 'YES'], 'opened_by_platform_admin_id' => ['char(30)', 'NO'],
            'resolved_by_platform_admin_id' => ['char(30)', 'YES'], 'opened_at' => ['timestamp', 'NO'], 'resolved_at' => ['timestamp', 'YES'],
        ],
        'law_notices' => [
            'id' => ['char(30)', 'NO'], 'kind' => ['varchar(16)', 'NO'], 'message' => ['varchar(240)', 'NO'], 'company_id' => ['char(30)', 'YES'],
            'starts_at' => ['datetime', 'NO'], 'ends_at' => ['datetime', 'NO'], 'ended_at' => ['datetime', 'YES'], 'created_by_platform_admin_id' => ['char(30)', 'NO'],
            'ended_by_platform_admin_id' => ['char(30)', 'YES'], 'created_at' => ['datetime', 'NO'], 'delivered_hash' => ['char(64)', 'YES'], 'delivered_at' => ['datetime', 'YES'],
        ],
        'law_suggestions' => [
            'id' => ['bigint unsigned', 'NO'], 'request_id' => ['char(36)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_organization_id' => ['varchar(64)', 'NO'], 'law_unit_id' => ['varchar(64)', 'NO'], 'author_subject' => ['char(30)', 'NO'], 'kind' => ['varchar(16)', 'NO'], 'module' => ['varchar(24)', 'NO'], 'original_title' => ['varchar(120)', 'NO'], 'original_text' => ['varchar(2000)', 'NO'], 'page_path' => ['varchar(200)', 'YES'], 'app_version' => ['varchar(64)', 'YES'], 'status' => ['varchar(20)', 'NO'], 'public_title' => ['varchar(120)', 'YES'], 'public_text' => ['varchar(1000)', 'YES'], 'published_at' => ['datetime', 'YES'], 'reply' => ['varchar(1000)', 'YES'], 'tracker_url' => ['varchar(300)', 'YES'], 'merged_into_id' => ['bigint unsigned', 'YES'], 'revision' => ['int unsigned', 'NO'], 'notified_from' => ['datetime', 'YES'], 'status_at' => ['datetime', 'NO'], 'concluded_at' => ['datetime', 'YES'], 'handled_by_platform_admin_id' => ['char(30)', 'YES'], 'created_at' => ['datetime', 'NO'],
        ],
        'law_suggestion_votes' => [
            'suggestion_id' => ['bigint unsigned', 'NO'], 'voter_subject' => ['char(30)', 'NO'], 'law_organization_id' => ['varchar(64)', 'NO'], 'law_unit_id' => ['varchar(64)', 'NO'], 'merged_from_id' => ['bigint unsigned', 'YES'], 'created_at' => ['datetime', 'NO'],
        ],
        'law_beta_participants' => [
            'id' => ['bigint unsigned', 'NO'], 'company_id' => ['char(30)', 'NO'], 'starts_on' => ['date', 'NO'], 'ends_on' => ['date', 'NO'], 'ended_at' => ['datetime', 'YES'], 'created_by_platform_admin_id' => ['char(30)', 'NO'], 'ended_by_platform_admin_id' => ['char(30)', 'YES'], 'created_at' => ['datetime', 'NO'],
        ],
        'law_beta_checkins' => [
            'id' => ['bigint unsigned', 'NO'], 'request_id' => ['char(36)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_organization_id' => ['varchar(64)', 'NO'], 'law_unit_id' => ['varchar(64)', 'NO'], 'author_subject' => ['char(30)', 'NO'], 'rating' => ['varchar(16)', 'NO'], 'comment' => ['varchar(1000)', 'YES'], 'created_at' => ['datetime', 'NO'],
        ],
        'law_message_credit_grants' => [
            'id' => ['char(30)', 'NO'], 'request_id' => ['char(36)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_unit_id' => ['char(30)', 'NO'], 'origin' => ['varchar(16)', 'NO'], 'amount' => ['int unsigned', 'NO'], 'reason' => ['varchar(300)', 'NO'], 'created_by_platform_admin_id' => ['char(30)', 'NO'], 'created_at' => ['datetime', 'NO'], 'delivered_at' => ['datetime', 'YES'],
        ],
        'law_message_credit_orders' => [
            'id' => ['char(30)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_unit_id' => ['char(30)', 'NO'], 'kind' => ['varchar(16)', 'NO'], 'credits' => ['int unsigned', 'NO'], 'amount' => ['decimal(10,2)', 'NO'], 'status' => ['varchar(24)', 'NO'], 'request_id' => ['char(36)', 'YES'], 'invoice_key' => ['varchar(180)', 'YES'], 'provider_preference_id' => ['varchar(128)', 'YES'], 'checkout_url' => ['varchar(1000)', 'YES'], 'provider_payment_id' => ['varchar(128)', 'YES'], 'created_by_user_id' => ['char(30)', 'YES'], 'created_at' => ['datetime', 'NO'], 'checked_at' => ['datetime', 'YES'], 'paid_at' => ['datetime', 'YES'], 'grant_id' => ['char(30)', 'YES'], 'expires_at' => ['datetime', 'YES'], 'delivered_at' => ['datetime', 'YES'], 'revoke_requested_at' => ['datetime', 'YES'], 'revoked_credits' => ['int unsigned', 'YES'], 'refund_amount' => ['decimal(10,2)', 'YES'], 'refund_attempted_at' => ['datetime', 'YES'], 'refund_refusals' => ['int unsigned', 'NO'], 'provider_refund_id' => ['varchar(128)', 'YES'], 'refunded_at' => ['datetime', 'YES'],
        ],
        'law_message_credit_packs' => [
            'id' => ['char(30)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_unit_id' => ['char(30)', 'NO'], 'subscription_id' => ['char(30)', 'NO'], 'credits' => ['int unsigned', 'NO'], 'amount' => ['decimal(10,2)', 'NO'], 'created_by_user_id' => ['char(30)', 'YES'], 'created_at' => ['datetime', 'NO'], 'billed_at' => ['datetime', 'YES'], 'ended_at' => ['datetime', 'YES'], 'unbilled_at' => ['datetime', 'YES'],
        ],
        'platform_health_signals' => [
            'code' => ['varchar(80)', 'NO'], 'last_run_at' => ['timestamp', 'YES'], 'last_success_at' => ['timestamp', 'YES'],
            'last_failure_at' => ['timestamp', 'YES'], 'expected_by' => ['timestamp', 'YES'],
        ],
        'platform_health_failures' => [
            'id' => ['char(30)', 'NO'], 'code' => ['varchar(80)', 'NO'], 'occurred_at' => ['timestamp', 'NO'],
        ],
        'platform_mfa_reset_tokens' => [
            'id' => ['char(30)', 'NO'], 'platform_admin_id' => ['char(30)', 'NO'], 'token_hash' => ['char(64)', 'NO'],
            'expires_at' => ['timestamp', 'NO'], 'used_at' => ['timestamp', 'YES'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'usage_ingestion_credentials' => [
            'id' => ['char(30)', 'NO'], 'name' => ['varchar(120)', 'NO'], 'product_id' => ['char(30)', 'NO'],
            'company_id' => ['char(30)', 'YES'], 'secret_hash' => ['char(64)', 'NO'], 'previous_secret_hash' => ['char(64)', 'YES'],
            'previous_expires_at' => ['timestamp', 'YES'], 'last_used_at' => ['timestamp', 'YES'], 'revoked_at' => ['timestamp', 'YES'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'voucher_code_batches' => [
            'id' => ['char(30)', 'NO'], 'voucher_id' => ['char(30)', 'NO'], 'quantity' => ['int unsigned', 'NO'],
            'prefix' => ['varchar(6)', 'NO'], 'status' => ["enum('aguardando_confirmacao','ativo','revogado','descartado')", 'NO'],
            'reason' => ['text', 'YES'], 'file_sha256' => ['char(64)', 'YES'], 'created_by_platform_admin_id' => ['char(30)', 'NO'],
            'activated_by_platform_admin_id' => ['char(30)', 'YES'], 'activated_at' => ['timestamp', 'YES'],
            'revoked_by_platform_admin_id' => ['char(30)', 'YES'], 'revoked_at' => ['timestamp', 'YES'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'voucher_codes' => [
            'id' => ['char(30)', 'NO'], 'batch_id' => ['char(30)', 'NO'], 'voucher_id' => ['char(30)', 'NO'],
            'serial' => ['int unsigned', 'NO'], 'code_hash' => ['char(64)', 'NO'], 'hash_version' => ['tinyint unsigned', 'NO'],
            'code_hint' => ['char(4)', 'NO'], 'status' => ["enum('disponivel','resgatado','revogado')", 'NO'],
            'redeemed_company_id' => ['char(30)', 'YES'], 'redeemed_at' => ['timestamp', 'YES'], 'revoked_at' => ['timestamp', 'YES'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'law_beta_applications' => [
            'id' => ['char(30)', 'NO'], 'campaign_code' => ['varchar(80)', 'NO'], 'name' => ['varchar(160)', 'NO'],
            'email' => ['varchar(255)', 'NO'], 'organization' => ['varchar(180)', 'YES'], 'profile' => ['varchar(80)', 'NO'],
            'modules' => ['json', 'NO'], 'feedback' => ['text', 'NO'], 'source_url' => ['varchar(500)', 'YES'],
            'privacy_version' => ['varchar(64)', 'NO'], 'privacy_consented_at' => ['timestamp', 'NO'],
            'beta_program_version' => ['varchar(64)', 'NO'], 'beta_terms_accepted_at' => ['timestamp', 'NO'],
            'status' => ['varchar(32)', 'NO'], 'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'interest_product_index' => [
            'interest_id' => ['char(30)', 'NO'], 'product_code' => ['varchar(120)', 'NO'],
        ],
        'interest_product_index_state' => [
            'id' => ['tinyint unsigned', 'NO'], 'ready' => ['tinyint(1)', 'NO'], 'running' => ['tinyint(1)', 'NO'],
        ],
        'law_case_publication_reviews' => [
            'id' => ['char(30)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_case_id' => ['char(30)', 'NO'],
            'publication_key' => ['varchar(64)', 'NO'], 'status' => ['varchar(20)', 'NO'], 'next_action' => ['text', 'YES'],
            'reviewed_by' => ['char(30)', 'YES'], 'reviewed_at' => ['timestamp', 'YES'], 'version' => ['int unsigned', 'NO'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'law_contact_import_batches' => [
            'id' => ['char(30)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'user_id' => ['char(30)', 'NO'],
            'payload_encrypted' => ['longtext', 'NO'], 'expires_at' => ['timestamp', 'NO'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'],
        ],
        'law_tasks' => [
            'id' => ['char(30)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_unit_id' => ['char(30)', 'NO'],
            'created_by' => ['char(30)', 'NO'], 'updated_by' => ['char(30)', 'NO'], 'law_case_id' => ['char(30)', 'YES'],
            'responsible_membership_id' => ['char(30)', 'YES'], 'title' => ['varchar(180)', 'NO'], 'description' => ['text', 'YES'],
            'due_on' => ['date', 'YES'], 'status' => ['varchar(20)', 'NO'], 'version' => ['int unsigned', 'NO'],
            'request_key' => ['char(36)', 'YES'], 'request_fingerprint' => ['char(64)', 'YES'],
            'created_at' => ['timestamp', 'YES'], 'updated_at' => ['timestamp', 'YES'], 'deleted_at' => ['timestamp', 'YES'],
        ],
        'law_task_events' => [
            'id' => ['char(30)', 'NO'], 'company_id' => ['char(30)', 'NO'], 'law_task_id' => ['char(30)', 'NO'],
            'actor_user_id' => ['char(30)', 'NO'], 'event_type' => ['varchar(32)', 'NO'], 'before_state' => ['json', 'YES'],
            'after_state' => ['json', 'YES'], 'created_at' => ['timestamp', 'NO'],
        ],
    ];
    foreach ($tables as $table => $definitions) {
        foreach ($definitions as $name => $definition) {
            $columns[] = [$table, $name, ...$definition];
        }
    }
    foreach (originRei60Schema()['columns'] as $definition) {
        $columns[] = array_slice($definition, 0, 4);
    }
    sort($columns);

    return $columns;
}

function originRei60Schema(): array
{
    // Complete information_schema contract for the two forward-only REI-60 tables.
    return [
        'tables' => [
            ['company_idempotency_requests', 'InnoDB', 'utf8mb4_unicode_ci'],
            ['platform_session_authorities', 'InnoDB', 'utf8mb4_unicode_ci'],
        ],
        'columns' => [
            ['company_idempotency_requests', 'token_hash', 'char(64)', 'NO', null, '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['company_idempotency_requests', 'key_id', 'varchar(32)', 'NO', null, '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['company_idempotency_requests', 'actor_id', 'varchar(128)', 'NO', null, '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['company_idempotency_requests', 'operation', 'varchar(32)', 'NO', null, '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['company_idempotency_requests', 'issued_at_epoch', 'bigint unsigned', 'NO', null, '', null, null, ''],
            ['company_idempotency_requests', 'expires_at_epoch', 'bigint unsigned', 'NO', null, '', null, null, ''],
            ['company_idempotency_requests', 'recorded_at_epoch', 'bigint unsigned', 'NO', null, '', null, null, ''],
            ['company_idempotency_requests', 'state', 'varchar(16)', 'NO', 'issued', '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['company_idempotency_requests', 'payload_digest', 'char(64)', 'YES', null, '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['company_idempotency_requests', 'revoked', 'tinyint(1)', 'NO', '0', '', null, null, ''],
            ['company_idempotency_requests', 'result_id', 'varchar(128)', 'YES', null, '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['company_idempotency_requests', 'result_status', 'smallint unsigned', 'YES', null, '', null, null, ''],
            ['company_idempotency_requests', 'created_at', 'timestamp', 'YES', null, '', null, null, ''],
            ['company_idempotency_requests', 'updated_at', 'timestamp', 'YES', null, '', null, null, ''],
            ['platform_session_authorities', 'session_id', 'varchar(255)', 'NO', null, '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['platform_session_authorities', 'platform_admin_id', 'char(30)', 'NO', null, '', 'ascii', 'ascii_bin', ''],
            ['platform_session_authorities', 'web_principal_state', "enum('none','known','unknown')", 'NO', null, '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['platform_session_authorities', 'web_user_id', 'char(30)', 'YES', null, '', 'ascii', 'ascii_bin', ''],
            ['platform_session_authorities', 'generation', 'bigint unsigned', 'NO', '1', '', null, null, ''],
            ['platform_session_authorities', 'state', "enum('active','revoked')", 'NO', 'active', '', 'utf8mb4', 'utf8mb4_unicode_ci', ''],
            ['platform_session_authorities', 'expires_at', 'timestamp', 'NO', null, '', null, null, ''],
            ['platform_session_authorities', 'revoked_at', 'timestamp', 'YES', null, '', null, null, ''],
            ['platform_session_authorities', 'created_at', 'timestamp', 'YES', null, '', null, null, ''],
            ['platform_session_authorities', 'updated_at', 'timestamp', 'YES', null, '', null, null, ''],
        ],
        'indexes' => [
            ['company_idempotency_requests', 'company_idempotency_requests_actor_id_expires_at_epoch_index', 1, 1, 'actor_id', 'A', null, 'BTREE', 'YES', null],
            ['company_idempotency_requests', 'company_idempotency_requests_actor_id_expires_at_epoch_index', 1, 2, 'expires_at_epoch', 'A', null, 'BTREE', 'YES', null],
            ['company_idempotency_requests', 'company_idempotency_requests_actor_id_recorded_at_epoch_index', 1, 1, 'actor_id', 'A', null, 'BTREE', 'YES', null],
            ['company_idempotency_requests', 'company_idempotency_requests_actor_id_recorded_at_epoch_index', 1, 2, 'recorded_at_epoch', 'A', null, 'BTREE', 'YES', null],
            ['company_idempotency_requests', 'PRIMARY', 0, 1, 'token_hash', 'A', null, 'BTREE', 'YES', null],
            ['platform_session_authorities', 'platform_session_authorities_platform_admin_id_state_index', 1, 1, 'platform_admin_id', 'A', null, 'BTREE', 'YES', null],
            ['platform_session_authorities', 'platform_session_authorities_platform_admin_id_state_index', 1, 2, 'state', 'A', null, 'BTREE', 'YES', null],
            ['platform_session_authorities', 'platform_session_authorities_state_expires_at_index', 1, 1, 'state', 'A', null, 'BTREE', 'YES', null],
            ['platform_session_authorities', 'platform_session_authorities_state_expires_at_index', 1, 2, 'expires_at', 'A', null, 'BTREE', 'YES', null],
            ['platform_session_authorities', 'platform_session_authorities_web_user_id_foreign', 1, 1, 'web_user_id', 'A', null, 'BTREE', 'YES', null],
            ['platform_session_authorities', 'PRIMARY', 0, 1, 'session_id', 'A', null, 'BTREE', 'YES', null],
        ],
        'foreign_keys' => [
            ['platform_session_authorities', 'platform_session_authorities_platform_admin_id_foreign', 'platform_admin_id', 1, 'platform_admins', 'id', 'NO ACTION', 'RESTRICT'],
            ['platform_session_authorities', 'platform_session_authorities_web_user_id_foreign', 'web_user_id', 1, 'users', 'id', 'NO ACTION', 'SET NULL'],
        ],
    ];
}

function originNormalizeMetadata(array $rows): array
{
    return array_map(fn (array $row): array => array_map(fn ($value) => $value === null ? null : (string) $value, $row), $rows);
}

function originRequireRei60Metadata(array $actual, array $expected, string $kind): void
{
    $actual = originNormalizeMetadata($actual);
    $expected = originNormalizeMetadata($expected);
    if ($actual === $expected) {
        return;
    }
    if (in_array($kind, ['indexes', 'foreign_keys'], true)) {
        throw new RuntimeException('Origin fixture: REI-60 '.$kind.' definition changed: '.json_encode([
            'expected' => $expected,
            'observed' => $actual,
        ], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
    }
    originRequire(false, 'REI-60 '.$kind.' definition changed');
}

function originAssertSchemaDelta(array $before, array $after, bool $reversed = false): array
{
    if (($before['driver'] ?? null) !== 'mysql') {
        return ['scope' => 'Exact origin metadata contract requires MySQL; SQLite exercises functional compatibility only'];
    }
    $rei60 = originRei60Schema();
    $newTables = $reversed ? [] : ['company_idempotency_requests', 'interest_product_index', 'interest_product_index_state', 'law_access_review_items', 'law_access_reviews', 'law_beta_applications', 'law_beta_checkins', 'law_beta_participants', 'law_case_publication_reviews', 'law_contact_import_batches', 'law_message_credit_grants', 'law_message_credit_orders', 'law_message_credit_packs', 'law_notices', 'law_suggestion_votes', 'law_suggestions', 'law_task_events', 'law_tasks', 'law_unit_bond_policies', 'law_unit_deliveries', 'oidc_authorization_codes', 'oidc_mfa_recovery_requests', 'oidc_recovery_codes', 'platform_admin_sessions', 'platform_health_failures', 'platform_health_signals', 'platform_mfa_reset_tokens', 'platform_session_authorities', 'support_tickets', 'usage_ingestion_credentials', 'voucher_code_batches', 'voucher_codes'];
    $added = [];
    foreach ($after['columns'] as $row) {
        if (! in_array($row, $before['columns'], true)) {
            $added[] = array_slice($row, 0, 4);
        }
    }
    foreach ($before['columns'] as $row) {
        originRequire(in_array($row, $after['columns'], true), 'existing column metadata changed: '.$row[0].'.'.$row[1]);
    }
    sort($added);
    $expected = $reversed ? [['payments', 'provider_checkout_url', 'varchar(512)', 'YES']] : originAllowedColumns();
    if ($added !== $expected) {
        // Names and types only: lets a reviewer compare the migrations with the allowlist without rerunning.
        throw new RuntimeException('Origin fixture: column additions differ from exact authorized allowlist: '.json_encode([
            'unexpected' => array_values(array_filter($added, fn ($row) => ! in_array($row, $expected, true))),
            'missing' => array_values(array_filter($expected, fn ($row) => ! in_array($row, $added, true))),
        ], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
    }
    $checkout = array_values(array_filter($after['columns'], fn ($row) => $row[0] === 'payments' && $row[1] === 'provider_checkout_url'));
    originRequire($checkout === [['payments', 'provider_checkout_url', 'varchar(512)', 'YES', null, '', 'utf8mb4', 'utf8mb4_unicode_ci', '']], 'checkout full definition/default/extra/collation/generation changed');
    // Keys the 2026_12_09 and 2026_12_14 migrations add to existing tables; their definitions are checked below.
    $reviewedKeys = [
        ['users', 'users_platform_admin_id_unique'], ['users', 'users_platform_admin_id_foreign'],
        ['usage_snapshots', 'usage_snapshots_credential_id_foreign'],
        ['voucher_redemption_reservations', 'voucher_reservations_code_status_idx'], ['voucher_redemption_reservations', 'voucher_reservations_voucher_code_id_foreign'],
        ['voucher_redemptions', 'voucher_redemptions_voucher_code_unique'], ['voucher_redemptions', 'voucher_redemptions_voucher_code_id_foreign'],
        // Audit system-events and summary filter (2026_12_15_000002): additive index only.
        ['platform_audit_events', 'pae_actor_created_idx'],
        // Law access expiry lookup (2026_12_16_000002): additive index only.
        ['law_unit_memberships', 'law_unit_memberships_expiry_idx'],
    ];
    foreach (['indexes', 'foreign_keys', 'tables'] as $kind) {
        $retained = array_values(array_filter($after[$kind], fn ($row) => ! in_array($row[0], $newTables, true)
            && ! ($kind === 'indexes' && ! $reversed && $row[0] === 'law_cases' && $row[1] === 'law_cases_last_official_movement_at_index')
            && ! (! $reversed && in_array($kind, ['indexes', 'foreign_keys'], true) && in_array([$row[0], $row[1]], $reviewedKeys, true))));
        $unchanged = $retained === $before[$kind];
        if (! $unchanged) {
            throw new RuntimeException('Origin fixture: existing '.$kind.' metadata changed: '.json_encode([
                'unexpected' => array_values(array_filter($retained, fn ($row) => ! in_array($row, $before[$kind], true))),
                'missing' => array_values(array_filter($before[$kind], fn ($row) => ! in_array($row, $retained, true))),
            ], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
        }
    }
    if (! $reversed) {
        $tables = array_values(array_map(fn ($row) => $row[0], array_filter($after['tables'], fn ($row) => in_array($row[0], $newTables, true))));
        originRequire($tables === $newTables, 'new table allowlist changed');
        foreach (['columns', 'indexes', 'foreign_keys', 'tables'] as $kind) {
            $actual = array_values(array_filter($after[$kind], fn ($row) => in_array($row[0], ['company_idempotency_requests', 'platform_session_authorities'], true)));
            originRequireRei60Metadata($actual, $rei60[$kind], $kind);
        }
        $adminUnique = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'users' && $row[1] === 'users_platform_admin_id_unique'));
        originRequire(count($adminUnique) === 1 && $adminUnique[0][2] === 0 && $adminUnique[0][4] === 'platform_admin_id', 'users platform admin unique key changed');
        $adminForeign = array_values(array_filter($after['foreign_keys'], fn ($row) => $row[0] === 'users' && $row[1] === 'users_platform_admin_id_foreign'));
        originRequire(count($adminForeign) === 1 && $adminForeign[0][2] === 'platform_admin_id' && $adminForeign[0][4] === 'platform_admins' && $adminForeign[0][5] === 'id' && $adminForeign[0][7] === 'SET NULL', 'users platform admin foreign key changed');
        $credentialForeign = array_values(array_filter($after['foreign_keys'], fn ($row) => $row[0] === 'usage_snapshots' && $row[1] === 'usage_snapshots_credential_id_foreign'));
        originRequire(count($credentialForeign) === 1 && $credentialForeign[0][2] === 'credential_id' && $credentialForeign[0][4] === 'usage_ingestion_credentials' && $credentialForeign[0][5] === 'id' && $credentialForeign[0][7] === 'RESTRICT', 'usage credential foreign key changed');
        $credentialIndex = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'usage_snapshots' && $row[1] === 'usage_snapshots_credential_id_foreign'));
        originRequire(count($credentialIndex) === 1 && $credentialIndex[0][4] === 'credential_id', 'usage credential index changed');
        $reservationCodeIndex = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'voucher_redemption_reservations' && $row[1] === 'voucher_reservations_code_status_idx'));
        originRequire(count($reservationCodeIndex) === 2 && $reservationCodeIndex[0][2] === 1 && $reservationCodeIndex[0][4] === 'voucher_code_id' && $reservationCodeIndex[1][4] === 'status', 'voucher reservation code index changed');
        $reservationCodeForeign = array_values(array_filter($after['foreign_keys'], fn ($row) => $row[0] === 'voucher_redemption_reservations' && $row[1] === 'voucher_reservations_voucher_code_id_foreign'));
        originRequire(count($reservationCodeForeign) === 1 && $reservationCodeForeign[0][2] === 'voucher_code_id' && $reservationCodeForeign[0][4] === 'voucher_codes' && $reservationCodeForeign[0][5] === 'id' && $reservationCodeForeign[0][7] === 'RESTRICT', 'voucher reservation code foreign key changed');
        $redemptionCodeUnique = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'voucher_redemptions' && $row[1] === 'voucher_redemptions_voucher_code_unique'));
        originRequire(count($redemptionCodeUnique) === 1 && $redemptionCodeUnique[0][2] === 0 && $redemptionCodeUnique[0][4] === 'voucher_code_id', 'voucher redemption single-use key changed');
        $redemptionCodeForeign = array_values(array_filter($after['foreign_keys'], fn ($row) => $row[0] === 'voucher_redemptions' && $row[1] === 'voucher_redemptions_voucher_code_id_foreign'));
        originRequire(count($redemptionCodeForeign) === 1 && $redemptionCodeForeign[0][2] === 'voucher_code_id' && $redemptionCodeForeign[0][4] === 'voucher_codes' && $redemptionCodeForeign[0][5] === 'id' && $redemptionCodeForeign[0][7] === 'RESTRICT', 'voucher redemption code foreign key changed');
        $codeKeys = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'voucher_codes' && in_array($row[1], ['voucher_codes_code_hash_unique', 'voucher_codes_batch_serial_unique', 'voucher_codes_batch_company_unique'], true)));
        originRequire(originNormalizeMetadata($codeKeys) === originNormalizeMetadata([
            ['voucher_codes', 'voucher_codes_batch_company_unique', 0, 1, 'batch_id', 'A', null, 'BTREE', 'YES', null],
            ['voucher_codes', 'voucher_codes_batch_company_unique', 0, 2, 'redeemed_company_id', 'A', null, 'BTREE', 'YES', null],
            ['voucher_codes', 'voucher_codes_batch_serial_unique', 0, 1, 'batch_id', 'A', null, 'BTREE', 'YES', null],
            ['voucher_codes', 'voucher_codes_batch_serial_unique', 0, 2, 'serial', 'A', null, 'BTREE', 'YES', null],
            ['voucher_codes', 'voucher_codes_code_hash_unique', 0, 1, 'code_hash', 'A', null, 'BTREE', 'YES', null],
        ]), 'voucher code unique keys changed');
        $auditActorIndex = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'platform_audit_events' && $row[1] === 'pae_actor_created_idx'));
        originRequire(originNormalizeMetadata($auditActorIndex) === originNormalizeMetadata([
            ['platform_audit_events', 'pae_actor_created_idx', 1, 1, 'actor_type', 'A', null, 'BTREE', 'YES', null],
            ['platform_audit_events', 'pae_actor_created_idx', 1, 2, 'created_at', 'A', null, 'BTREE', 'YES', null],
        ]), 'audit actor and period index changed');
        $index = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'law_cases' && $row[1] === 'law_cases_last_official_movement_at_index'));
        originRequire(count($index) === 1 && $index[0][2] === 1 && $index[0][3] === 1 && $index[0][4] === 'last_official_movement_at', 'projection index definition changed');
        $productIndex = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'interest_product_index' && $row[1] === 'interest_product_index_product_code_interest_id_index'));
        originRequire(count($productIndex) === 2 && $productIndex[0][2] === 1 && $productIndex[0][3] === 1 && $productIndex[0][4] === 'product_code' && $productIndex[1][2] === 1 && $productIndex[1][3] === 2 && $productIndex[1][4] === 'interest_id', 'interest code index definition changed');
        $interestPrimary = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'interest_product_index' && $row[1] === 'PRIMARY'));
        originRequire(count($interestPrimary) === 2 && $interestPrimary[0][2] === 0 && $interestPrimary[0][3] === 1 && $interestPrimary[0][4] === 'interest_id' && $interestPrimary[1][2] === 0 && $interestPrimary[1][3] === 2 && $interestPrimary[1][4] === 'product_code', 'interest unique key changed');
        $statePrimary = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'interest_product_index_state' && $row[1] === 'PRIMARY'));
        originRequire(count($statePrimary) === 1 && $statePrimary[0][2] === 0 && $statePrimary[0][3] === 1 && $statePrimary[0][4] === 'id', 'interest state primary key changed');
        $betaIndexes = array_values(array_filter($after['indexes'], fn ($row) => $row[0] === 'law_beta_applications'));
        originRequire(originNormalizeMetadata($betaIndexes) === originNormalizeMetadata([
            ['law_beta_applications', 'law_beta_applications_campaign_email_uq', 0, 1, 'campaign_code', 'A', null, 'BTREE', 'YES', null],
            ['law_beta_applications', 'law_beta_applications_campaign_email_uq', 0, 2, 'email', 'A', null, 'BTREE', 'YES', null],
            ['law_beta_applications', 'law_beta_applications_campaign_status_idx', 1, 1, 'campaign_code', 'A', null, 'BTREE', 'YES', null],
            ['law_beta_applications', 'law_beta_applications_campaign_status_idx', 1, 2, 'status', 'A', null, 'BTREE', 'YES', null],
            ['law_beta_applications', 'law_beta_applications_campaign_status_idx', 1, 3, 'created_at', 'A', null, 'BTREE', 'YES', null],
            ['law_beta_applications', 'PRIMARY', 0, 1, 'id', 'A', null, 'BTREE', 'YES', null],
        ]), 'beta application index definition changed');
        $interestForeignKey = array_values(array_filter($after['foreign_keys'], fn ($row) => $row[0] === 'interest_product_index' && $row[2] === 'interest_id'));
        originRequire(count($interestForeignKey) === 1 && $interestForeignKey[0][4] === 'product_interests' && $interestForeignKey[0][5] === 'id' && $interestForeignKey[0][7] === 'CASCADE', 'interest index foreign key or cascade changed');
        $interestId = array_values(array_filter($after['columns'], fn ($row) => $row[0] === 'interest_product_index' && $row[1] === 'interest_id'));
        $productCode = array_values(array_filter($after['columns'], fn ($row) => $row[0] === 'interest_product_index' && $row[1] === 'product_code'));
        originRequire(count($interestId) === 1 && $interestId[0][6] === 'ascii' && $interestId[0][7] === 'ascii_bin', 'interest identifier collation changed');
        originRequire(count($productCode) === 1 && $productCode[0][6] === 'utf8mb4' && $productCode[0][7] === 'utf8mb4_bin', 'interest product code collation changed');
    }

    return ['status' => 'passed', 'added_columns' => $added, 'new_tables' => $newTables,
        'existing_columns_indexes_foreign_keys_tables_unchanged' => true,
        'retained_timestamp_columns' => ['audit_events.created_at', 'support_accesses.starts_at', 'support_accesses.ends_at'],
        'rollback_policy' => 'Production forward-fix-only. Laboratory rollback removes repair ledger but deliberately retains payments.provider_checkout_url and all values.',
        'scope' => 'All original column/default/extra/collation/generation, index/FK and engine/collation metadata retained; exact new column names/types/nullability. New-table indexes/FKs captured for review.'];
}

function originAssertTimes(string $sandbox): array
{
    if (DB::getDriverName() !== 'mysql') {
        return ['scope' => 'TIMESTAMP/session-timezone semantics require MySQL'];
    }
    $ids = json_decode(file_get_contents($sandbox.'/origin-temporal-ids.json'), true, flags: JSON_THROW_ON_ERROR);
    $read = function () use ($ids): array {
        $audit = DB::selectOne('SELECT created_at,UNIX_TIMESTAMP(created_at) AS epoch FROM audit_events WHERE id=?', [$ids['audit']]);
        $support = DB::selectOne('SELECT starts_at,ends_at,UNIX_TIMESTAMP(starts_at) AS start_epoch,UNIX_TIMESTAMP(ends_at) AS end_epoch FROM support_accesses WHERE id=?', [$ids['support']]);

        return ['audit' => (array) $audit, 'support' => (array) $support];
    };
    originRequire(DB::selectOne('SELECT @@session.time_zone AS zone')->zone === '+00:00', 'expected UTC session');
    $utc = $read();
    try {
        DB::statement("SET SESSION time_zone='-03:00'");
        $minusThree = $read();
    } finally {
        DB::statement("SET SESSION time_zone='+00:00'");
    }
    originRequire($utc['audit']['created_at'] === '2026-11-07 12:34:56' && $minusThree['audit']['created_at'] === '2026-11-07 09:34:56', 'audit wall clock conversion');
    foreach (['starts_at', 'ends_at'] as $column) {
        originRequire($utc['support'][$column] === '2026-11-07 12:34:56' && $minusThree['support'][$column] === '2026-11-07 09:34:56', 'support wall clock conversion');
    }
    originRequire($utc['audit']['epoch'] === $minusThree['audit']['epoch'] && $utc['support']['start_epoch'] === $minusThree['support']['start_epoch'] && $utc['support']['end_epoch'] === $minusThree['support']['end_epoch'], 'epochs retained across sessions');
    $result = ['utc' => $utc, 'minus03' => $minusThree, 'restored_session_timezone' => '+00:00'];
    if (is_file($sandbox.'/origin-temporal-before.json')) {
        originRequire(json_decode(file_get_contents($sandbox.'/origin-temporal-before.json'), true) === $result, 'fixture instants changed after migrations');
    }

    return $result;
}
