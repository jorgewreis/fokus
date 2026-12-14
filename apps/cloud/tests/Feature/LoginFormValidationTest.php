<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Validação do formulário /entrar (CPF com dígitos verificadores, senha de 7+ caracteres).
 * A parte do navegador roda com node no estágio estático da homologação (tests/Frontend/login-validation.cjs), porque o ambiente
 * isolado da homologação desliga shell_exec e proc_open. Aqui fica a prova de que o servidor não foi afrouxado.
 */
class LoginFormValidationTest extends TestCase
{
    use RefreshDatabase;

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
