<?php

namespace Tests\Unit;

use App\Support\MailSmtpSettings;
use PHPUnit\Framework\TestCase;

class MailSmtpSettingsTest extends TestCase
{
    public function test_literal_null_scheme_is_cleared_so_laravel_can_pick_smtp(): void
    {
        $settings = MailSmtpSettings::resolve('null', 'null', 'null', 'null', 'null');

        $this->assertNull($settings['scheme']);
        $this->assertNull($settings['username']);
        $this->assertNull($settings['password']);
        $this->assertSame('suporte@fokuscloud.com.br', $settings['from_address']);
        $this->assertSame('Fokus Cloud', $settings['from_name']);
    }

    public function test_legacy_tls_scheme_maps_to_smtp_for_starttls(): void
    {
        $this->assertSame('smtp', MailSmtpSettings::scheme('tls'));
        $this->assertSame('smtp', MailSmtpSettings::scheme('STARTTLS'));
        $this->assertSame('smtps', MailSmtpSettings::scheme('ssl'));
        $this->assertSame('smtps', MailSmtpSettings::scheme('SMTPS'));
    }

    public function test_empty_and_panel_tokens_become_null(): void
    {
        $this->assertNull(MailSmtpSettings::optionalString(''));
        $this->assertNull(MailSmtpSettings::optionalString(' NULL '));
        $this->assertNull(MailSmtpSettings::optionalString('empty'));
        $this->assertSame('suporte@fokuscloud.com.br', MailSmtpSettings::optionalString('suporte@fokuscloud.com.br'));
    }

    public function test_configured_hostinger_credentials_are_preserved(): void
    {
        $settings = MailSmtpSettings::resolve(
            'smtps',
            'suporte@fokuscloud.com.br',
            'secret-from-panel',
            'suporte@fokuscloud.com.br',
            'Fokus Cloud',
        );

        $this->assertSame('smtps', $settings['scheme']);
        $this->assertSame('suporte@fokuscloud.com.br', $settings['username']);
        $this->assertSame('secret-from-panel', $settings['password']);
        $this->assertSame('suporte@fokuscloud.com.br', $settings['from_address']);
        $this->assertSame('Fokus Cloud', $settings['from_name']);
    }

    public function test_unknown_scheme_token_is_rejected_instead_of_reaching_symfony(): void
    {
        $this->assertNull(MailSmtpSettings::scheme('null'));
        $this->assertNull(MailSmtpSettings::scheme('foo'));
    }
}
