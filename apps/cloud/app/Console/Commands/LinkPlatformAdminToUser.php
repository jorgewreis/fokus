<?php

namespace App\Console\Commands;

use App\Services\PlatformLawSupportLink;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/** ADR-0003: liga um administrador da plataforma a uma conta OIDC com MFA para o suporte ao Fokus Law. */
class LinkPlatformAdminToUser extends Command
{
    protected $signature = 'fokus:link-platform-admin {admin_email : E-mail do administrador da plataforma} {user_email : E-mail da conta OIDC} {--unlink : Remove o vínculo}';

    protected $description = 'Vincula (ou desvincula) um administrador da plataforma a uma conta OIDC para a sessão de suporte do Fokus Law.';

    public function handle(PlatformLawSupportLink $link): int
    {
        $admin = DB::table('platform_admins')->where('email', (string) $this->argument('admin_email'))->first();
        $user = DB::table('users')->where('email', (string) $this->argument('user_email'))->first();
        if (! $admin || ! $user) {
            $this->error('Administrador ou conta OIDC não encontrado.');

            return self::FAILURE;
        }
        if ($this->option('unlink')) {
            if ($link->linkedAccount($admin->id)?->id !== $user->id) {
                $this->error('Esta conta não está vinculada a este administrador.');

                return self::FAILURE;
            }
            $link->unlink($admin->id);
            $this->info('Vínculo removido.');

            return self::SUCCESS;
        }
        $problem = $link->link($admin->id, $user->id);
        if ($problem) {
            $this->error($problem);

            return self::FAILURE;
        }
        $this->info('Vínculo registrado.');

        return self::SUCCESS;
    }
}
