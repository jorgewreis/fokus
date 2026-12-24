<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\FokusLawSystemMail;
use App\Models\PlatformAdmin;
use App\Models\User;
use App\Services\LawUnitDeliveries;
use App\Services\PlatformAudit;
use App\Services\PlatformLawSupportLink;
use App\Services\PrefixedUlid;
use App\Support\BrazilianDocuments;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class PlatformUserDirectoryController extends Controller
{
    public function companiesForCreation()
    {
        $companies = DB::table('companies as company')
            ->join('subscriptions as subscription', 'subscription.company_id', '=', 'company.id')
            ->join('products as product', 'product.id', '=', 'subscription.product_id')
            ->where('company.status', 'ativa')->whereNull('company.deleted_at')
            ->where('subscription.status', 'ativa')
            ->where('product.code', 'law')
            ->orderBy('company.legal_name')
            ->get(['company.id', 'company.legal_name', 'product.name as product_name'])
            ->unique('id')->values()
            ->map(fn (object $company): array => [
                'id' => $company->id,
                'label' => $company->product_name.' - '.$company->legal_name,
            ]);

        return response()->json(['data' => $companies]);
    }

    public function createExternal(Request $request, AuthController $auth, PlatformAudit $audit)
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email:rfc', 'max:255'],
            'cpf' => ['required', 'string'],
            'company_id' => ['required', 'string', 'exists:companies,id'],
            'role' => ['required', Rule::in(['gestor', 'usuario'])],
        ]);
        $email = Str::lower(trim($data['email']));
        $cpf = BrazilianDocuments::digits($data['cpf']);
        abort_unless(BrazilianDocuments::cpf($cpf), 422, 'CPF inválido.');
        $admin = $request->user();

        $created = DB::transaction(function () use ($data, $email, $cpf, $admin): array {
            $company = DB::table('companies')->where('id', $data['company_id'])->where('status', 'ativa')->whereNull('deleted_at')->lockForUpdate()->first();
            abort_unless($company, 422, 'A empresa selecionada não está ativa.');
            $hasLawSubscription = DB::table('subscriptions as subscription')
                ->join('products as product', 'product.id', '=', 'subscription.product_id')
                ->where('subscription.company_id', $company->id)->where('subscription.status', 'ativa')
                ->where('product.code', 'law')->exists();
            abort_unless($hasLawSubscription, 422, 'A empresa não possui uma assinatura ativa do Fokus Law.');

            $byEmail = User::whereRaw('LOWER(email) = ?', [$email])->lockForUpdate()->first();
            $byCpf = User::where('cpf', $cpf)->lockForUpdate()->first();
            abort_if($byEmail && $byCpf && $byEmail->id !== $byCpf->id, 409, 'O e-mail e o CPF pertencem a contas diferentes.');
            $user = $byEmail ?? $byCpf;
            if ($user) {
                abort_if(Str::lower($user->email) !== $email || $user->cpf !== $cpf, 409, 'Os dados informados não correspondem à mesma conta existente. Confira o e-mail e o CPF cadastrados.');
                abort_unless(in_array($user->status, ['ativa', 'pendente'], true), 422, 'A conta existente está bloqueada, suspensa ou encerrada e não pode receber novos vínculos.');
            } else {
                $user = User::create([
                    'id' => PrefixedUlid::make('USR'), 'name' => trim($data['name']), 'cpf' => $cpf,
                    'email' => $email, 'password' => Str::random(64), 'status' => 'pendente',
                ]);
            }

            $existingMembership = DB::table('company_memberships')->where('company_id', $company->id)->where('user_id', $user->id)->lockForUpdate()->exists();
            abort_if($existingMembership, 409, 'Este usuário já possui ou já possuiu vínculo com a empresa.');
            $role = DB::table('roles')->where('code', $data['role'])->first();
            abort_unless($role, 422, 'Perfil inválido.');
            $membershipId = PrefixedUlid::make('VNC');
            DB::table('company_memberships')->insert([
                'id' => $membershipId, 'company_id' => $company->id, 'user_id' => $user->id,
                'role_id' => $role->id, 'status' => 'pendente', 'version' => 1,
                'created_by' => $admin->id, 'updated_by' => $admin->id,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('company_invitations')->insert([
                'id' => PrefixedUlid::make('CNV'), 'company_id' => $company->id,
                'membership_id' => $membershipId, 'created_by' => $admin->id,
                'expires_at' => now()->addDay(), 'created_at' => now(), 'updated_at' => now(),
            ]);

            return ['user' => $user, 'membership_id' => $membershipId, 'company' => $company, 'role' => $data['role'], 'needs_password' => ! $user->email_verified_at];
        });

        $auth->sendToken(
            $created['user'],
            $created['needs_password'] ? 'password_creation' : 'membership_acceptance',
            $created['needs_password'] ? '/criar-senha' : '/aceitar-vinculo',
            ['membership_id' => $created['membership_id']],
        );
        $audit->record($admin->id, 'backoffice.external_user_invited', 'company_membership', $created['membership_id'], companyId: $created['company']->id, after: [
            'user_id' => $created['user']->id, 'company_id' => $created['company']->id,
            'role' => $created['role'], 'status' => 'pendente',
        ], request: $request);

        return response()->json(['message' => 'Convite enviado para o e-mail informado. O vínculo ficará pendente até a confirmação do usuário.'], 201);
    }

    public function index(Request $request, PlatformAudit $audit)
    {
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:120'],
            'type' => ['nullable', Rule::in(['plataforma', 'empresa'])],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $term = trim((string) ($filters['q'] ?? ''));
        $fullEmail = $this->seesFullEmail($request);

        $platform = DB::table('platform_admins as admin')
            ->join('platform_roles as role', 'role.id', '=', 'admin.platform_role_id')
            ->selectRaw("admin.id, admin.name, admin.email, 'plataforma' as account_type, role.name as role_name, CASE WHEN admin.deactivated_at IS NOT NULL THEN 'desativado' WHEN admin.manual_blocked_at IS NOT NULL THEN 'bloqueado' WHEN admin.locked_until > CURRENT_TIMESTAMP THEN 'bloqueio_temporario' ELSE admin.status END as status");
        $company = DB::table('users as account')
            ->selectRaw("account.id, account.name, account.email, 'empresa' as account_type, NULL as role_name, account.status");
        $accounts = match ($filters['type'] ?? null) {
            'plataforma' => $platform,
            'empresa' => $company,
            default => $platform->unionAll($company),
        };
        $directory = DB::query()->fromSub($accounts, 'directory')
            // Sem acesso ao e-mail completo, a busca por e-mail exige o endereço
            // exato: busca parcial permitiria descobrir o endereço por tentativa.
            ->when($term !== '', fn ($builder) => $builder->where(fn ($search) => $fullEmail
                ? $search->where('name', 'like', "%{$term}%")->orWhere('email', 'like', "%{$term}%")
                : $search->where('name', 'like', "%{$term}%")->orWhereRaw('LOWER(email) = ?', [Str::lower($term)])))
            ->orderBy('name')->orderBy('account_type')->orderBy('id')
            ->paginate((int) ($filters['per_page'] ?? 15));

        $companyUserIds = collect($directory->items())->where('account_type', 'empresa')->pluck('id')->all();
        $memberships = DB::table('company_memberships as membership')
            ->join('companies as company', 'company.id', '=', 'membership.company_id')
            ->join('roles as role', 'role.id', '=', 'membership.role_id')
            ->whereIn('membership.user_id', $companyUserIds)
            ->whereNull('membership.deleted_at')->whereNull('company.deleted_at')
            ->orderBy('company.legal_name')
            ->get(['membership.user_id', 'company.id as company_id', 'company.legal_name as company_name', 'role.name as role_name', 'membership.status as membership_status'])
            ->groupBy('user_id');

        $audit->record($request->user()->id, 'backoffice.user_directory_viewed', request: $request);

        return response()->json([
            'data' => collect($directory->items())->map(function (object $row) use ($memberships, $fullEmail): array {
                $accountMemberships = $row->account_type === 'empresa' ? $memberships->get($row->id, collect()) : collect();

                return [
                    'id' => $row->id,
                    'name' => $row->name,
                    'email' => $this->visibleEmail($row->email, $fullEmail),
                    'type' => $row->account_type,
                    'role' => $row->role_name,
                    'profile' => $row->account_type === 'empresa'
                        ? $accountMemberships->pluck('role_name')->unique()->implode(' / ')
                        : $row->role_name,
                    'company_names' => $accountMemberships->pluck('company_name')->unique()->values(),
                    'status' => $row->status,
                    'company_count' => $accountMemberships->count(),
                ];
            })->values(),
            'meta' => [
                'current_page' => $directory->currentPage(),
                'last_page' => $directory->lastPage(),
                'per_page' => $directory->perPage(),
                'total' => $directory->total(),
            ],
        ]);
    }

    /** Pessoas de uma empresa: perfil, convite em aberto, setores e se o Law já recebeu cada acesso. */
    public function companyPeople(Request $request, string $company, PlatformAudit $audit)
    {
        abort_unless(DB::table('companies')->where('id', $company)->whereNull('deleted_at')->exists(), 404, 'Empresa não encontrada.');
        $request->validate(['page' => ['nullable', 'integer', 'min:1']]);
        $people = DB::table('company_memberships as membership')
            ->join('users as account', 'account.id', '=', 'membership.user_id')
            ->join('roles as role', 'role.id', '=', 'membership.role_id')
            ->where('membership.company_id', $company)->whereNull('membership.deleted_at')
            ->orderBy('account.name')->orderBy('membership.id')
            ->select('membership.id', 'membership.status', 'account.name', 'account.email', 'role.name as role_name')
            ->paginate(20);
        $ids = collect($people->items())->pluck('id')->all();

        $invitations = DB::table('company_invitations')->whereIn('membership_id', $ids)->whereNull('accepted_at')
            ->groupBy('membership_id')->selectRaw('membership_id, MAX(expires_at) as expires_at')->pluck('expires_at', 'membership_id');
        $units = DB::table('law_unit_memberships as lotacao')
            ->join('law_units as unit', 'unit.id', '=', 'lotacao.law_unit_id')
            ->join('law_access_roles as role', 'role.id', '=', 'lotacao.law_access_role_id')
            ->whereIn('lotacao.company_membership_id', $ids)->whereNull('lotacao.deleted_at')->orderBy('unit.name')
            ->get(['lotacao.company_membership_id', 'lotacao.law_unit_id', 'lotacao.status', 'lotacao.valid_until', 'unit.name', 'role.name as role_name'])
            ->groupBy('company_membership_id');
        // Os ids dos envios são ULIDs: o maior de cada lotação é o mais recente.
        $latest = DB::table('law_unit_deliveries')->where('kind', LawUnitDeliveries::MEMBERSHIP)->whereIn('law_unit_id', $units->flatten(1)->pluck('law_unit_id')->unique()->values())
            ->whereIn('company_membership_id', $ids)->groupBy('law_unit_id', 'company_membership_id')->selectRaw('MAX(id) as id');
        $deliveries = DB::table('law_unit_deliveries as delivery')->joinSub($latest, 'latest', 'latest.id', '=', 'delivery.id')
            ->get(['delivery.law_unit_id', 'delivery.company_membership_id', 'delivery.status'])
            ->mapWithKeys(fn (object $row): array => ["{$row->company_membership_id}|{$row->law_unit_id}" => $row->status]);

        $fullEmail = $this->seesFullEmail($request);
        $audit->record($request->user()->id, 'backoffice.company_people_viewed', 'company', $company, $company, request: $request);

        return response()->json([
            'data' => collect($people->items())->map(fn (object $person): array => [
                'id' => $person->id, 'name' => $person->name, 'email' => $this->visibleEmail($person->email, $fullEmail),
                'role' => $person->role_name, 'status' => $person->status,
                'invitation_expires_at' => $person->status === 'pendente' && $invitations->has($person->id)
                    ? Carbon::parse($invitations[$person->id])->toIso8601String() : null,
                'units' => $units->get($person->id, collect())->map(fn (object $unit): array => [
                    'id' => $unit->law_unit_id, 'name' => $unit->name, 'role' => $unit->role_name, 'status' => $unit->status, 'valid_until' => $unit->valid_until,
                    'delivery' => $deliveries["{$person->id}|{$unit->law_unit_id}"] ?? null,
                ])->values(),
            ])->values(),
            'meta' => [
                'current_page' => $people->currentPage(), 'last_page' => $people->lastPage(),
                'per_page' => $people->perPage(), 'total' => $people->total(),
            ],
        ]);
    }

    public function supportCandidates(Request $request, string $id, PlatformLawSupportLink $support)
    {
        abort_unless(PlatformAdmin::whereKey($id)->exists(), 404, 'Conta interna não encontrada.');
        $data = $request->validate(['q' => ['nullable', 'string', 'max:120']]);

        return response()->json(['data' => $support->candidates((string) ($data['q'] ?? ''))]);
    }

    public function linkSupportAccount(Request $request, string $id, PlatformLawSupportLink $support)
    {
        abort_unless(PlatformAdmin::whereKey($id)->exists(), 404, 'Conta interna não encontrada.');
        $data = $request->validate(['user_id' => ['required', 'string', 'max:40']]);
        $problem = $support->link($id, $data['user_id'], $request->user()->id, $request);
        abort_if($problem !== null, 422, $problem ?? '');

        return response()->json(['message' => 'Conta de acesso vinculada.']);
    }

    public function unlinkSupportAccount(Request $request, string $id, PlatformLawSupportLink $support)
    {
        abort_unless(PlatformAdmin::whereKey($id)->exists(), 404, 'Conta interna não encontrada.');
        $problem = $support->unlink($id, $request->user()->id, $request);
        abort_if($problem !== null, 422, $problem ?? '');

        return response()->json(['message' => 'Vínculo removido.']);
    }

    public function show(Request $request, string $type, string $id, PlatformAudit $audit, PlatformLawSupportLink $support)
    {
        abort_unless(in_array($type, ['plataforma', 'empresa'], true), 404);
        $admin = $request->user();
        $isSuperadmin = $admin->role?->code === 'superadministrador';
        $fullEmail = $this->seesFullEmail($request);

        if ($type === 'plataforma') {
            $record = PlatformAdmin::with('role')->find($id);
            abort_unless($record, 404, 'Conta interna não encontrada.');
            $status = $record->deactivated_at ? 'desativado' : ($record->manual_blocked_at ? 'bloqueado' : ($record->locked_until?->isFuture() ? 'bloqueio_temporario' : $record->status));
            $result = [
                'id' => $record->id,
                'name' => $record->name,
                'email' => $this->visibleEmail($record->email, $fullEmail),
                'type' => 'plataforma',
                'role' => $record->role?->name,
                'status' => $status,
                'last_login_at' => $record->last_login_at?->toIso8601String(),
            ];
            $pendingEmail = DB::table('platform_admin_email_changes')->where('platform_admin_id', $record->id)->whereNull('used_at')->whereNull('superseded_at')->where('expires_at', '>', now())->latest('created_at')->value('new_email');
            $result['pending_email'] = $this->visibleEmail($pendingEmail, $fullEmail);
            $linked = $support->linkedAccount($record->id);
            $result['law_support'] = [
                'linked' => $linked !== null,
                'account' => $linked ? ['name' => $linked->name, 'email' => $this->visibleEmail($linked->email, $fullEmail), 'totp_enabled_at' => $linked->oidc_totp_enabled_at] : null,
            ];
            $audit->record($admin->id, 'backoffice.user_detail_viewed', 'platform_admin', $record->id, metadata: ['account_type' => $type], request: $request);

            return response()->json($result);
        }

        $record = DB::table('users')->where('id', $id)->first();
        abort_unless($record, 404, 'Usuário não encontrado.');
        $membershipRows = DB::table('company_memberships as membership')
            ->join('companies as company', 'company.id', '=', 'membership.company_id')
            ->join('roles as role', 'role.id', '=', 'membership.role_id')
            ->where('membership.user_id', $record->id)->whereNull('membership.deleted_at')->whereNull('company.deleted_at')
            ->orderBy('company.legal_name')
            ->get(['membership.company_id', 'company.legal_name as company_name', 'role.name as role_name', 'membership.status as membership_status']);
        $companyIds = $membershipRows->pluck('company_id')->unique()->values()->all();
        $subscriptions = DB::table('subscriptions as subscription')
            ->join('products as product', 'product.id', '=', 'subscription.product_id')
            ->whereIn('subscription.company_id', $companyIds)->whereNotNull('subscription.open_company_product')
            ->orderBy('product.name')->get([
                'subscription.company_id', 'subscription.status', 'subscription.billing_cycle',
                'subscription.commercial_snapshot', 'product.name as product_name',
            ])->groupBy('company_id');

        $result = [
            'id' => $record->id,
            'name' => $record->name,
            'email' => $this->visibleEmail($record->email, $fullEmail),
            'type' => 'empresa',
            'status' => $record->status,
            'mfa' => [
                'enabled' => $record->oidc_totp_enabled_at !== null,
                'enabled_at' => $record->oidc_totp_enabled_at ? Carbon::parse((string) $record->oidc_totp_enabled_at, 'UTC')->toIso8601String() : null,
                'pending_recovery' => DB::table('oidc_mfa_recovery_requests')->where('user_id', $record->id)->where('status', 'pending')->where('deadline_at', '>', now())->exists(),
            ],
            'memberships' => $membershipRows->map(function (object $membership) use ($subscriptions): array {
                $plans = ($subscriptions->get($membership->company_id) ?? collect())->map(function (object $subscription): array {
                    $snapshot = json_decode((string) $subscription->commercial_snapshot, true) ?: [];

                    return [
                        'product_name' => $subscription->product_name,
                        'plan_name' => $snapshot['plan_name'] ?? 'Plano não identificado',
                        'status' => $subscription->status,
                        'billing_cycle' => $subscription->billing_cycle,
                    ];
                })->values()->all();

                return [
                    'company_id' => $membership->company_id,
                    'company_name' => $membership->company_name,
                    'role' => $membership->role_name,
                    'status' => $membership->membership_status,
                    'subscriptions' => $plans,
                ];
            })->values(),
        ];
        if ($isSuperadmin) {
            $result['cpf'] = $record->cpf;
        }
        $audit->record($admin->id, 'backoffice.user_detail_viewed', 'user', $record->id, metadata: ['account_type' => $type, 'company_ids' => $companyIds], request: $request);

        return response()->json($result);
    }

    /**
     * E-mail completo só para quem administra contas (platform.security.manage).
     * O perfil comercial lê o diretório com o e-mail mascarado, no mesmo
     * formato usado na auditoria.
     */
    private function seesFullEmail(Request $request): bool
    {
        return $request->user()->hasPermission('platform.security.manage');
    }

    private function visibleEmail(?string $email, bool $full): ?string
    {
        if ($email === null || $full) {
            return $email;
        }

        return preg_replace('/^(.{2}).+(@.+)$/', '$1***$2', $email);
    }

    /**
     * Redefinição direta do segundo fator (TOTP) de uma conta de cliente, por administrador da plataforma.
     * Revoga o fator, os códigos de recuperação, as autorizações OIDC pendentes e as sessões ativas, cancela
     * pedidos de recuperação em aberto e avisa o titular por e-mail. O usuário cadastra novo fator no próximo acesso.
     */
    public function resetMfa(Request $request, string $id, PlatformAudit $audit)
    {
        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:1000'],
        ]);
        $admin = $request->user();
        $reason = trim((string) ($data['reason'] ?? '')) ?: 'Redefinição solicitada pelo administrador da plataforma.';
        // Número de chamado gerado pelo servidor para rastrear a redefinição na auditoria.
        $ticket = 'RMF-'.now('America/Bahia')->format('Ymd').'-'.strtoupper(Str::random(5));

        $target = DB::transaction(function () use ($id, $audit, $admin, $reason, $ticket, $request): ?object {
            $user = DB::table('users')->where('id', $id)->lockForUpdate()->first();
            if (! $user) {
                return null;
            }
            DB::table('users')->where('id', $id)->update([
                'oidc_totp_secret' => null,
                'oidc_totp_enabled_at' => null,
                'oidc_totp_last_counter' => null,
                'updated_at' => now(),
            ]);
            DB::table('oidc_recovery_codes')->where('user_id', $id)->whereNull('used_at')->update(['used_at' => now(), 'updated_at' => now()]);
            DB::table('oidc_authorization_codes')->where('user_id', $id)->whereNull('consumed_at')->update(['consumed_at' => now(), 'updated_at' => now()]);
            DB::table('oidc_mfa_recovery_requests')->where('user_id', $id)->where('status', 'pending')->update(['status' => 'cancelled', 'updated_at' => now()]);
            DB::table('sessions')->where('user_id', $id)->delete();

            // A auditoria faz parte da transação: sem registro, a redefinição não é aplicada.
            $audit->record(
                $admin->id,
                'backoffice.user_mfa_reset',
                'user',
                $user->id,
                reason: $reason,
                ticket: $ticket,
                metadata: ['factor' => 'totp', 'had_factor' => $user->oidc_totp_enabled_at !== null, 'sessions_revoked' => true],
                request: $request,
            );

            return $user;
        });
        abort_unless($target, 404, 'Usuário não encontrado.');

        try {
            Mail::to($target->email)->send(new FokusLawSystemMail(
                subjectLine: 'Fokus Cloud: segundo fator redefinido',
                title: 'Segundo fator redefinido',
                intro: 'O suporte Fokus Cloud redefiniu o segundo fator de autenticação da sua conta. Você será convidado a cadastrar um novo aplicativo autenticador no próximo acesso, e as sessões abertas foram encerradas.',
                preheader: 'O segundo fator da sua conta foi redefinido pelo suporte.',
                securityTitle: 'Não reconhece este pedido?',
                securityText: ' Fale com o suporte Fokus Cloud imediatamente e altere sua senha.',
                details: [['label' => 'PRODUTO', 'value' => 'Fokus Law · Fokus Cloud'], ['label' => 'SOLICITAÇÃO', 'value' => 'Redefinição do segundo fator'], ['label' => 'CHAMADO', 'value' => $ticket]],
            ));
        } catch (\Throwable $exception) {
            report($exception);
        }

        return response()->json(['message' => 'Segundo fator redefinido. O usuário cadastrará um novo no próximo acesso.', 'ticket' => $ticket]);
    }
}
