<?php

namespace App\Services;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** ADR-0003: vínculo entre o administrador da plataforma e a conta OIDC com segundo fator usada no suporte ao Fokus Law. */
class PlatformLawSupportLink
{
    public function __construct(private readonly PlatformAudit $audit, private readonly LawSupportRevocation $lawRevocation) {}

    /** Conta vinculada ao administrador, ou null. */
    public function linkedAccount(string $adminId): ?object
    {
        return DB::table('users')->where('platform_admin_id', $adminId)
            ->first(['id', 'name', 'email', 'oidc_totp_enabled_at']);
    }

    /** Contas que podem ser vinculadas: ativas, com e-mail verificado, segundo fator ativo e sem vínculo. */
    public function candidates(string $term, int $limit = 10): array
    {
        $term = trim($term);

        return DB::table('users')
            ->whereNull('platform_admin_id')->where('status', 'ativa')
            ->whereNotNull('email_verified_at')->whereNotNull('oidc_totp_enabled_at')
            ->when($term !== '', fn ($query) => $query->where(fn ($search) => $search
                ->where('name', 'like', '%'.addcslashes($term, '%_\\').'%')
                ->orWhere('email', 'like', '%'.addcslashes($term, '%_\\').'%')))
            ->orderBy('name')->limit($limit)
            ->get(['id', 'name', 'email', 'oidc_totp_enabled_at'])
            ->map(fn (object $user): array => ['id' => $user->id, 'name' => $user->name, 'email' => $user->email, 'totp_enabled_at' => $user->oidc_totp_enabled_at])
            ->all();
    }

    /** Vincula e devolve null, ou devolve o motivo da recusa. */
    public function link(string $adminId, string $userId, ?string $actorId = null, ?Request $request = null): ?string
    {
        return DB::transaction(function () use ($adminId, $userId, $actorId, $request): ?string {
            $admin = DB::table('platform_admins')->where('id', $adminId)->lockForUpdate()->first();
            $user = DB::table('users')->where('id', $userId)->lockForUpdate()->first();
            if (! $admin || ! $user) {
                return 'Administrador ou conta OIDC não encontrado.';
            }
            if (! $user->oidc_totp_enabled_at || ! $user->email_verified_at || $user->status !== 'ativa') {
                return 'A conta OIDC precisa estar ativa, com e-mail verificado e segundo fator ativado.';
            }
            if ($user->platform_admin_id !== null && $user->platform_admin_id !== $admin->id) {
                return 'Esta conta já está vinculada a outro administrador.';
            }
            if (DB::table('users')->where('platform_admin_id', $admin->id)->where('id', '!=', $user->id)->exists()) {
                return 'Este administrador já está vinculado a outra conta OIDC.';
            }
            DB::table('users')->where('id', $user->id)->update(['platform_admin_id' => $admin->id]);
            $this->audit->record($actorId ?? $admin->id, 'platform.law_support.linked', 'user', $user->id, null, null, null, ['platform_admin_id' => $admin->id], request: $request);

            return null;
        });
    }

    /** Remove o vínculo e devolve null, ou devolve o motivo da recusa. */
    public function unlink(string $adminId, ?string $actorId = null, ?Request $request = null): ?string
    {
        return DB::transaction(function () use ($adminId, $actorId, $request): ?string {
            $user = DB::table('users')->where('platform_admin_id', $adminId)->lockForUpdate()->first(['id']);
            if (! $user) {
                return 'Este administrador não tem conta vinculada.';
            }
            DB::table('users')->where('id', $user->id)->update(['platform_admin_id' => null]);
            // Sem o vínculo, a sessão de suporte já aberta no Law precisa cair também (REI-791, I4).
            $this->lawRevocation->afterCommitForSubject((string) $user->id);
            $this->audit->record($actorId ?? $adminId, 'platform.law_support.unlinked', 'user', $user->id, null, null, null, ['platform_admin_id' => $adminId], request: $request);

            return null;
        });
    }
}
