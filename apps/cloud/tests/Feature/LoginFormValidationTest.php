<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Process;
use Tests\TestCase;

/**
 * Validação do formulário /entrar no navegador (CPF com dígitos verificadores, senha de 7+ caracteres).
 * É conforto: o servidor continua conferindo CPF e senha, e o teste abaixo confirma que ele não foi afrouxado.
 */
class LoginFormValidationTest extends TestCase
{
    use RefreshDatabase;

    public function test_browser_validation_blocks_invalid_cpf_and_short_password(): void
    {
        $node = trim((string) shell_exec('command -v node'));
        if ($node === '') {
            $this->markTestSkipped('Node.js não está disponível neste ambiente.');
        }

        $result = Process::path(base_path())->run([$node, 'tests/Frontend/login-validation.cjs']);

        $this->assertTrue($result->successful(), $result->output().$result->errorOutput());
        $this->assertStringContainsString('login-validation: ok', $result->output());
    }

    public function test_server_still_rejects_invalid_credentials_without_revealing_the_account(): void
    {
        $invalidCpf = $this->postJson('/api/auth/login', ['cpf' => '529.982.247-26', 'password' => 'SenhaQualquer!2026']);
        $unknownCpf = $this->postJson('/api/auth/login', ['cpf' => '529.982.247-25', 'password' => 'SenhaQualquer!2026']);

        $invalidCpf->assertStatus(422);
        $unknownCpf->assertStatus(422);
        $this->assertSame('Informe um CPF ou CNPJ válido.', $invalidCpf->json('errors.document.0'));
        $this->assertSame('CPF/CNPJ ou senha inválidos.', $unknownCpf->json('message'));
        $this->assertStringNotContainsString('cadastrad', (string) $unknownCpf->getContent());
    }
}
