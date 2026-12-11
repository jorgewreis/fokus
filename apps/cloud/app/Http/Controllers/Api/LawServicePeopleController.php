<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\LawAuthorizationService;
use App\Support\BrazilianDocuments;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Convite e cadastro de pessoas pedidos pelo Fokus Law (REI-728), por credencial de serviço.
 *
 * O Law envia a identidade de quem pediu (actor_subject, o id da conta no Cloud). O Cloud refaz a
 * autorização como se a própria pessoa tivesse chamado o portal: exige law.users.manage no setor e
 * só aceita perfis que ela pode atribuir. A auditoria registra a pessoa, não uma conta técnica.
 * O Cloud segue dono de CPF, senha e 2FA: a conta nasce pendente e a pessoa cria a senha pelo link.
 */
class LawServicePeopleController extends Controller
{
    /** Perfis de sistema aceitos pelo Law e seus códigos no Cloud. */
    private const ROLE_CODES = ['unit_admin', 'chief_clerk', 'operator'];

    public function register(Request $request, CompanyUserController $users, AuthController $auth, LawAuthorizationService $authorization): JsonResponse
    {
        $data = $request->validate($this->scopeRules() + [
            'name' => ['required', 'string', 'max:255'], 'cpf' => ['required', 'string', 'max:14'],
            'email' => ['required', 'email:rfc', 'max:255'],
        ]);
        [$unit, $roleId] = $this->actAs($request, $data);

        return $this->respond($users->invite($request, $auth, $authorization, [
            'name' => $data['name'], 'cpf' => $data['cpf'], 'email' => $data['email'],
            'law_assignments' => [['unit_id' => (string) $unit->id, 'role_id' => $roleId]],
        ], null, false, 'law_service'));
    }

    public function invite(Request $request, CompanyUserController $users, AuthController $auth, LawAuthorizationService $authorization): JsonResponse
    {
        $data = $request->validate($this->scopeRules() + ['email' => ['required', 'email:rfc', 'max:255']]);
        [$unit, $roleId] = $this->actAs($request, $data);

        $account = User::where('email', Str::lower(trim($data['email'])))->whereIn('status', ['ativa', 'pendente'])->first();
        // Resposta única para "sem conta" e "conta indisponível": não revela o estado de contas alheias.
        abort_unless($account, 404, 'Não há conta no Fokus Cloud com este e-mail. Use "Cadastrar pessoa" para criar a conta.');

        return $this->respond($users->invite($request, $auth, $authorization, [
            'name' => $account->name, 'cpf' => $account->cpf, 'email' => $account->email,
            'law_assignments' => [['unit_id' => (string) $unit->id, 'role_id' => $roleId]],
        ], null, false, 'law_service'));
    }

    /** @return array<string, array<int, mixed>> */
    private function scopeRules(): array
    {
        return [
            'actor_subject' => ['required', 'string', 'max:64'],
            'organization_id' => ['required', 'string', 'regex:/^[a-z0-9][a-z0-9-]{0,63}$/'],
            'unit_id' => ['required', 'string', 'regex:/^[a-z0-9][a-z0-9-]{0,63}$/'],
            'role_code' => ['required', 'string', 'in:'.implode(',', self::ROLE_CODES)],
        ];
    }

    /**
     * Monta o contexto de quem pediu (conta e vínculo ativos na empresa dona do setor) no mesmo formato
     * que o portal usa, para reaproveitar as regras de autorização e de convite sem duplicá-las.
     *
     * @return array{0: object, 1: string}
     */
    private function actAs(Request $request, array $data): array
    {
        $unit = DB::table('law_units')->where('law_organization_id', $data['organization_id'])
            ->where('law_unit_id', $data['unit_id'])->where('status', 'ativo')->first();
        abort_unless($unit, 404, 'Setor não encontrado.');

        $actor = User::where('id', $data['actor_subject'])->where('status', 'ativa')->first();
        $membership = $actor ? DB::table('company_memberships as membership')
            ->join('roles', 'roles.id', '=', 'membership.role_id')
            ->where('membership.company_id', $unit->company_id)->where('membership.user_id', $actor->id)
            ->where('membership.status', 'ativo')->whereNull('membership.deleted_at')
            ->select('membership.*', 'roles.code as role')->first() : null;
        abort_unless($actor && $membership, 403, 'Você não tem permissão para esta ação neste setor.');

        $request->setUserResolver(fn () => $actor);
        $request->attributes->set('active_company_id', (string) $unit->company_id);
        $request->attributes->set('active_membership', $membership);

        $roleId = DB::table('law_access_roles')->where('company_id', $unit->company_id)->where('law_unit_id', $unit->id)
            ->where('code', $data['role_code'])->value('id');
        abort_unless($roleId, 422, 'Perfil indisponível neste setor.');

        return [$unit, (string) $roleId];
    }

    /** @param array{membership_id: ?string, existing: bool} $result */
    private function respond(array $result): JsonResponse
    {
        // O id da conta (subject) deixa o Law reconhecer o aceite: quando a lotação chega pela projeção, o convite deixa de ser pendente.
        $subject = DB::table('company_memberships')->where('id', $result['membership_id'])->value('user_id');

        return response()->json([
            'membership_id' => $result['membership_id'], 'subject' => (string) $subject,
            'existing_account' => $result['existing'], 'expires_in_hours' => 24,
        ], 201);
    }
}
