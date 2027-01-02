<?php

return [
    'fokus_oidc' => [
        'issuer' => env('FOKUS_OIDC_ISSUER', 'https://fokuscloud.com.br'),
        'client_id' => env('FOKUS_OIDC_CLIENT_ID', 'fokus-law-web'),
        'redirect_uri' => env('FOKUS_OIDC_REDIRECT_URI'),
        'private_key_path' => env('FOKUS_OIDC_PRIVATE_KEY_PATH'),
        'key_id' => env('FOKUS_OIDC_KEY_ID', 'fokus-cloud-2026-01'),
        // Chaves públicas publicadas no JWKS só para verificação, em JSON {"kid": "/caminho/publica.pem"}.
        // Usado na rotação (REI-791, I8): a próxima chave entra antes da troca e a anterior fica até os
        // tokens e caches vencerem. Ver docs/engineering/rotacao-chave-oidc.md. Vazio por padrão.
        'published_public_keys' => (static function (): array {
            $json = json_decode((string) env('FOKUS_OIDC_PUBLISHED_PUBLIC_KEYS', '{}'), true);

            return is_array($json) ? array_filter($json, static fn ($path, $kid) => is_string($kid) && is_string($path) && $path !== '', ARRAY_FILTER_USE_BOTH) : [];
        })(),
        // Clientes adicionais, em JSON {"client_id": "https://url-de-retorno"}. Usado por sites
        // que entram pelo mesmo emissor, como o legado da Vara em DEV (REI-560). Vazio por padrão.
        'extra_clients' => (static function (): array {
            $json = json_decode((string) env('FOKUS_OIDC_EXTRA_CLIENTS', '{}'), true);

            return is_array($json) ? array_filter($json, static fn ($uri, $id) => is_string($id) && is_string($uri) && $uri !== '', ARRAY_FILTER_USE_BOTH) : [];
        })(),
    ],

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'vouchers' => [
        // Tentativas falhas de voucher no checkout por empresa, usuário e IP.
        'failed_attempts' => (int) env('VOUCHER_FAILED_ATTEMPTS', 10),
        'failed_attempts_decay_seconds' => (int) env('VOUCHER_FAILED_ATTEMPTS_DECAY_SECONDS', 600),
    ],

    'mercado_pago' => [
        'access_token' => env('MERCADO_PAGO_ACCESS_TOKEN'),
        'webhook_secret' => env('MERCADO_PAGO_WEBHOOK_SECRET'),
        'webhook_previous_secrets' => array_filter(explode(',', (string) env('MERCADO_PAGO_WEBHOOK_PREVIOUS_SECRETS', ''))),
        'environment' => env('MERCADO_PAGO_ENVIRONMENT', 'sandbox'),
        'test_payer_email' => env('MERCADO_PAGO_TEST_PAYER_EMAIL', 'test@testuser.com'),
        'api_base_url' => env('MERCADO_PAGO_API_BASE_URL', 'https://api.mercadopago.com'),
        'timeout' => (int) env('MERCADO_PAGO_TIMEOUT', 10),
        'webhook_tolerance' => (int) env('MERCADO_PAGO_WEBHOOK_TOLERANCE', 300),
        'webhook_rate_limit' => (int) env('MERCADO_PAGO_WEBHOOK_RATE_LIMIT', 300),
        'scope' => env('MERCADO_PAGO_SCOPE'),
    ],

    'ga4' => [
        'measurement_id' => env('FOKUS_GA4_MEASUREMENT_ID'),
    ],

    'datajud' => [
        'api_key' => env('DATAJUD_API_KEY'),
        'base_url' => env('DATAJUD_API_BASE_URL', 'https://api-publica.datajud.cnj.jus.br'),
        // Página oficial em que o CNJ publica a chave vigente.
        'key_page_url' => env('DATAJUD_KEY_PAGE_URL', 'https://datajud-wiki.cnj.jus.br/api-publica/acesso/'),
        'timeout' => (int) env('DATAJUD_TIMEOUT', 50),
        'connect_timeout' => (int) env('DATAJUD_CONNECT_TIMEOUT', 10),
        'page_size' => (int) env('DATAJUD_PAGE_SIZE', 1000),
    ],

    'djen' => [
        'base_url' => env('DJEN_API_BASE_URL', 'https://comunicaapi.pje.jus.br/api/v1'),
        'timeout' => (int) env('DJEN_TIMEOUT', 15),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'law_api' => [
        'url' => env('LAW_API_URL'),
        'issuer' => env('LAW_OIDC_ISSUER'),
        'projection_secret' => env('LAW_UNIT_PROJECTION_SECRET'),
        // Segredo de serviço do Law para convidar e cadastrar pessoas (REI-728). Distinto do segredo
        // de projeção: cada direção e cada capacidade tem a própria credencial.
        'service_secret' => env('LAW_SERVICE_SECRET'),
        // Venda de créditos do WhatsApp, feita no Law. Sem valor, fica aberta só fora da produção.
        'credit_sales' => env('LAW_CREDIT_SALES'),
    ],
];
