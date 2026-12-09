<?php

namespace App\Console\Commands;

use App\Services\PlatformAudit;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/** ADR-0003: liga um administrador da plataforma a uma conta OIDC com MFA para o suporte ao Fokus Law. */
class LinkPlatformAdminToUser extends Command
{
    protected $signature = 'fokus:link-platform-admin {admin_email : E-mail do administrador da plataforma} {user_email : E-mail da conta OIDC} {--unlink : Remove o vínculo}';

    protected $description = 'Vincula (ou desvincula) um administrador da plataforma a uma conta OIDC para a sessão de suporte do Fokus Law.';

    public function handle(PlatformAudit $audit): int
    {
        $admin = DB::table('platform_admins')->where('email', (string) $this->argument('admin_email'))->first();
        $user = DB::table('users')->where('email', (string) $this->argument('user_email'))->first();
        if (! $admin || ! $user) {
            $this->error('Administrador ou conta OIDC não encontrado.');

            return self::FAILURE;
        }
        if ($this->option('unlink')) {
            DB::table('users')->where('id', $user->id)->where('platform_admin_id', $admin->id)->update(['platform_admin_id' => null]);
            $audit->record($admin->id, 'platform.law_support.unlinked', 'user', $user->id, null, null, null, ['platform_admin_id' => $admin->id]);
            $this->info('Vínculo removido.');

            return self::SUCCESS;
        }
        if (! $user->oidc_totp_enabled_at || ! $user->email_verified_at || $user->status !== 'ativa') {
            $this->error('A conta OIDC precisa estar ativa, com e-mail verificado e segundo fator ativado.');

            return self::FAILURE;
        }
        if (DB::table('users')->where('platform_admin_id', $admin->id)->where('id', '!=', $user->id)->exists()) {
            $this->error('Este administrador já está vinculado a outra conta OIDC.');

            return self::FAILURE;
        }
        DB::table('users')->where('id', $user->id)->update(['platform_admin_id' => $admin->id]);
        $audit->record($admin->id, 'platform.law_support.linked', 'user', $user->id, null, null, null, ['platform_admin_id' => $admin->id]);
        $this->info('Vínculo registrado.');

        return self::SUCCESS;
    }
}
