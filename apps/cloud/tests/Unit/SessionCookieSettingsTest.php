<?php

namespace Tests\Unit;

use App\Support\SessionCookieSettings;
use PHPUnit\Framework\TestCase;

class SessionCookieSettingsTest extends TestCase
{
    public function test_production_without_domain_keeps_host_only_cookie(): void
    {
        $settings = SessionCookieSettings::resolve('production', null, null, 'Fokus Cloud');

        $this->assertSame('__Host-fokuscloud-session', $settings['cookie']);
        $this->assertNull($settings['domain']);
    }

    public function test_production_with_parent_domain_uses_secure_cookie_shared_across_subdomains(): void
    {
        $settings = SessionCookieSettings::resolve('production', '.fokuscloud.com.br', null, 'Fokus Cloud');

        $this->assertSame('__Secure-fokuscloud-session', $settings['cookie']);
        $this->assertSame('.fokuscloud.com.br', $settings['domain']);
    }

    public function test_string_null_domain_is_treated_as_host_only(): void
    {
        $settings = SessionCookieSettings::resolve('production', 'null', null, 'Fokus Cloud');

        $this->assertSame('__Host-fokuscloud-session', $settings['cookie']);
        $this->assertNull($settings['domain']);
    }

    public function test_non_production_keeps_custom_cookie_name_and_optional_domain(): void
    {
        $settings = SessionCookieSettings::resolve('local', '.fokuscloud.com.br', null, 'Fokus Cloud');

        $this->assertSame('fokus-cloud-session', $settings['cookie']);
        $this->assertSame('.fokuscloud.com.br', $settings['domain']);
    }
}
