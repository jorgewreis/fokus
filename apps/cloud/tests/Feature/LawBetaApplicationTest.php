<?php

namespace Tests\Feature;

use App\Mail\LawBetaApplicationNotification;
use App\Models\LawBetaApplication;
use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\PrefixedUlid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class LawBetaApplicationTest extends TestCase
{
    use RefreshDatabase;

    private function payload(array $overrides = []): array
    {
        return [...[
            'profile' => 'advocacia',
            'name' => 'Ana Advogada',
            'email' => 'ana@example.test',
            'organization' => 'Escritório Ana',
            'feedback' => 'Quero testar a organização de contatos e o acompanhamento de processos.',
            'privacy_accepted' => true,
            'privacy_version' => '2.0',
            'beta_terms_accepted' => true,
            'beta_program_version' => '1.1',
            'source_url' => 'https://fokus.test/produtos/fokus-law/planos?utm_source=instagram',
        ], ...$overrides];
    }

    public function test_public_beta_application_is_created_without_commercial_side_effects(): void
    {
        Mail::fake();

        $this->postJson('/api/law/beta-applications', $this->payload())
            ->assertCreated()
            ->assertJsonPath('message', 'Candidatura ao beta registrada com sucesso.');

        $application = LawBetaApplication::sole();
        $this->assertSame('law_advocacia_beta_6m', $application->campaign_code);
        $this->assertSame('Advocacia', $application->profile);
        $this->assertSame(['Gestão de Contatos', 'Gestão de Processos'], $application->modules);
        $this->assertSame('novo', $application->status);
        $this->assertNotNull($application->privacy_consented_at);
        $this->assertNotNull($application->beta_terms_accepted_at);
        Mail::assertNothingSent();
        $this->assertDatabaseCount('subscriptions', 0);
        $this->assertDatabaseCount('vouchers', 0);
    }

    public function test_same_email_updates_only_its_application_in_the_same_campaign(): void
    {
        $this->postJson('/api/law/beta-applications', $this->payload())->assertCreated();
        $id = LawBetaApplication::sole()->id;

        $this->postJson('/api/law/beta-applications', $this->payload([
            'name' => 'Ana Atualizada',
            'feedback' => 'Quero revisar os vínculos entre contatos e processos.',
        ]))->assertOk()
            ->assertJsonPath('application_id', $id);

        $this->assertDatabaseCount('law_beta_applications', 1);
        $this->assertDatabaseHas('law_beta_applications', [
            'id' => $id,
            'name' => 'Ana Atualizada',
            'status' => 'novo',
        ]);
    }

    public function test_beta_application_requires_both_consents(): void
    {
        $this->postJson('/api/law/beta-applications', $this->payload(['privacy_accepted' => false]))
            ->assertUnprocessable()
            ->assertJsonValidationErrors('privacy_accepted');

        $this->postJson('/api/law/beta-applications', $this->payload(['beta_terms_accepted' => false]))
            ->assertUnprocessable()
            ->assertJsonValidationErrors('beta_terms_accepted');

        $this->assertDatabaseCount('law_beta_applications', 0);
    }

    public function test_beta_application_rejects_honeypot_without_persisting(): void
    {
        $this->postJson('/api/law/beta-applications', $this->payload(['website' => 'https://spam.example.test']))
            ->assertUnprocessable();

        $this->assertDatabaseCount('law_beta_applications', 0);
    }

    public function test_each_profile_has_its_own_campaign_and_modules(): void
    {
        $this->postJson('/api/law/beta-applications', $this->payload())->assertCreated();
        $this->postJson('/api/law/beta-applications', $this->payload(['profile' => 'judicial', 'modules' => ['Outro']]))->assertCreated();
        $this->postJson('/api/law/beta-applications', $this->payload(['profile' => 'orgao_publico']))->assertCreated();
        $this->postJson('/api/law/beta-applications', $this->payload(['profile' => 'outro']))
            ->assertUnprocessable()->assertJsonValidationErrors('profile');

        $this->assertDatabaseCount('law_beta_applications', 3);
        $judicial = LawBetaApplication::where('campaign_code', 'law_judicial_beta_6m')->sole();
        $this->assertSame('Unidade judicial', $judicial->profile);
        $this->assertSame(['Gestão de Contatos', 'Gestão de Processos', 'Gestão de Expedições'], $judicial->modules);
        $this->assertDatabaseHas('law_beta_applications', ['campaign_code' => 'law_orgao_publico_beta_6m', 'profile' => 'Órgão público']);
    }

    public function test_team_is_notified_once_and_follows_beta_applications_in_the_backoffice(): void
    {
        $this->seed();
        Mail::fake();
        $admin = PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Admin Comercial', 'email' => 'comercial-beta@example.test',
            'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo', 'email_verified_at' => now(),
            'platform_role_id' => PlatformRole::where('code', 'administrador_comercial')->value('id'),
        ]);

        $this->postJson('/api/law/beta-applications', $this->payload(['profile' => 'judicial']))->assertCreated();
        $this->postJson('/api/law/beta-applications', $this->payload(['profile' => 'judicial']))->assertOk();
        Mail::assertSent(LawBetaApplicationNotification::class, 1);
        Mail::assertSent(LawBetaApplicationNotification::class, fn ($mail) => $mail->hasTo('comercial-beta@example.test') && $mail->hasReplyTo('ana@example.test'));
        $this->assertStringContainsString('Unidade judicial', (new LawBetaApplicationNotification(LawBetaApplication::sole()))->render());

        $id = LawBetaApplication::sole()->id;
        $url = '/api/backoffice/product-interests';
        $this->getJson("{$url}?origin=beta")->assertUnauthorized();
        $this->actingAs($admin, 'platform')->getJson($url)->assertOk()->assertJsonPath('meta.total', 0);
        $this->actingAs($admin, 'platform')->getJson("{$url}?origin=beta&product=law")->assertOk()
            ->assertJsonPath('data.0.id', $id)->assertJsonPath('data.0.profiles.0', 'Unidade judicial')->assertJsonPath('data.0.request_context', 'law_beta');
        $this->actingAs($admin, 'platform')->getJson("{$url}?origin=beta&product=lead")->assertOk()->assertJsonPath('meta.total', 0);
        $this->actingAs($admin, 'platform')->getJson("{$url}/{$id}")->assertOk()->assertJsonPath('interest.main_difficulties', $this->payload()['feedback']);
        $this->actingAs($admin, 'platform')->patchJson("{$url}/{$id}", ['status' => 'contatado'])->assertOk()->assertJsonPath('interest.status', 'contatado');
        $this->assertDatabaseHas('law_beta_applications', ['id' => $id, 'status' => 'contatado']);
    }
}
