<?php

namespace Tests\Unit;

use Tests\TestCase;

class MailFromDefaultsTest extends TestCase
{
    public function test_mail_from_defaults_to_fokuscloud_support_address(): void
    {
        $this->assertSame('suporte@fokuscloud.com.br', config('mail.from.address'));
        $this->assertNotSame('hello@example.com', config('mail.from.address'));
    }
}
