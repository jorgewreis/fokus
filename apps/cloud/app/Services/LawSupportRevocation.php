<?php

namespace App\Services;

use App\Support\LawInternalSignature;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Encerra no Fokus Law as sessões de suporte de uma conta (REI-791, I4; ADR-0003).
 *
 * Chamado quando o administrador da plataforma perde a autoridade de suporte: desvínculo da conta OIDC,
 * bloqueio, desativação, troca de perfil ou redefinição do segundo fator. Sem esta chamada, a sessão de
 * suporte já aberta no Law continuaria valendo até vencer (30 minutos). A chamada roda depois do commit,
 * para não segurar a transação do Cloud enquanto espera a rede, e não desfaz a operação se o Law falhar.
 */
final class LawSupportRevocation
{
    public const PATH = '/internal/support-revocations';

    /** Agenda a revogação para depois do commit da transação atual (ou roda já, fora de transação). */
    public function afterCommitForSubject(string $userId): void
    {
        DB::afterCommit(fn () => $this->forSubject($userId));
    }

    /** Agenda a revogação da conta vinculada ao administrador, se houver vínculo. */
    public function afterCommitForAdmin(string $adminId): void
    {
        $userId = DB::table('users')->where('platform_admin_id', $adminId)->value('id');
        if ($userId !== null) {
            $this->afterCommitForSubject((string) $userId);
        }
    }

    public function forSubject(string $userId): bool
    {
        $settings = config('services.law_api');
        if (empty($settings['url']) || empty($settings['issuer']) || empty($settings['projection_secret'])) {
            Log::warning('Revogação de suporte no Law desativada: configuração ausente.');

            return false;
        }

        $issuer = (string) $settings['issuer'];
        $headers = LawInternalSignature::headers((string) $settings['projection_secret'], self::PATH, [$issuer, $userId]);

        try {
            $response = Http::timeout(5)->acceptJson()->withHeaders($headers)
                ->post(rtrim((string) $settings['url'], '/').self::PATH, ['issuer' => $issuer, 'subject' => $userId]);
        } catch (ConnectionException $exception) {
            Log::error('Revogação de suporte no Law não concluída: Law inacessível.', ['user_id' => $userId, 'error' => $exception->getMessage()]);

            return false;
        }

        if (! $response->successful()) {
            Log::error('Revogação de suporte recusada pelo Law.', ['status' => $response->status(), 'user_id' => $userId]);

            return false;
        }

        return true;
    }
}
