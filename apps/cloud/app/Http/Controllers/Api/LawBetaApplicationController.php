<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\LawBetaApplicationNotification;
use App\Models\LawBetaApplication;
use App\Models\PlatformAdmin;
use App\Services\PrefixedUlid;
use App\Support\LegalDocuments;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Throwable;

class LawBetaApplicationController extends Controller
{
    public const BETA_PROGRAM_VERSION = '1.1';

    /** Perfis do beta. O código da campanha e os módulos vêm daqui, nunca do navegador. */
    public const PROGRAMS = [
        'advocacia' => [
            'campaign_code' => 'law_advocacia_beta_6m',
            'profile' => 'Advocacia',
            'modules' => ['Gestão de Contatos', 'Gestão de Processos'],
        ],
        'judicial' => [
            'campaign_code' => 'law_judicial_beta_6m',
            'profile' => 'Unidade judicial',
            'modules' => ['Gestão de Contatos', 'Gestão de Processos', 'Gestão de Expedições'],
        ],
        'orgao_publico' => [
            'campaign_code' => 'law_orgao_publico_beta_6m',
            'profile' => 'Órgão público',
            'modules' => ['Gestão de Contatos', 'Gestão de Processos'],
        ],
    ];

    public function store(Request $request)
    {
        abort_if($request->filled('website'), 422, 'Não foi possível registrar sua candidatura ao beta.');

        $data = $request->validate([
            'profile' => ['required', Rule::in(array_keys(self::PROGRAMS))],
            'name' => ['required', 'string', 'max:160'],
            'email' => ['required', 'email:rfc', 'max:255'],
            'organization' => ['nullable', 'string', 'max:180'],
            'feedback' => ['required', 'string', 'max:4000'],
            'privacy_accepted' => ['accepted'],
            'privacy_version' => ['required', 'string', 'max:64'],
            'beta_terms_accepted' => ['accepted'],
            'beta_program_version' => ['required', 'string', 'max:64'],
            'source_url' => ['nullable', 'url', 'max:500'],
        ]);

        abort_unless($data['privacy_version'] === LegalDocuments::PRIVACY_VERSION, 422, 'Atualize a página para aceitar a versão atual da política de privacidade.');
        abort_unless($data['beta_program_version'] === self::BETA_PROGRAM_VERSION, 422, 'Atualize a página para aceitar as condições atuais do programa beta.');

        $program = self::PROGRAMS[$data['profile']];
        $email = Str::lower(trim($data['email']));
        $created = false;

        $application = DB::transaction(function () use ($data, $email, $program, &$created) {
            $application = LawBetaApplication::query()
                ->where('campaign_code', $program['campaign_code'])
                ->where('email', $email)
                ->lockForUpdate()
                ->first();

            $attributes = [
                'name' => trim($data['name']),
                'email' => $email,
                'organization' => filled($data['organization'] ?? null) ? trim($data['organization']) : null,
                'profile' => $program['profile'],
                'modules' => $program['modules'],
                'feedback' => trim($data['feedback']),
                'source_url' => $data['source_url'] ?? null,
                'privacy_version' => LegalDocuments::PRIVACY_VERSION,
                'privacy_consented_at' => now(),
                'beta_program_version' => self::BETA_PROGRAM_VERSION,
                'beta_terms_accepted_at' => now(),
            ];

            if ($application) {
                $application->fill($attributes)->save();

                return $application;
            }

            $created = true;

            return LawBetaApplication::create([
                'id' => PrefixedUlid::make('LBA'),
                'campaign_code' => $program['campaign_code'],
                'status' => 'novo',
                ...$attributes,
            ]);
        });

        if ($created) {
            $this->notifyTeam($application);
        }

        return response()->json([
            'message' => $created ? 'Candidatura ao beta registrada com sucesso.' : 'Candidatura ao beta atualizada com sucesso.',
            'application_id' => $application->id,
        ], $created ? 201 : 200);
    }

    /** A candidatura já está gravada e aparece no Admin: falha no e-mail não pode parecer falha no cadastro. */
    private function notifyTeam(LawBetaApplication $application): void
    {
        try {
            $recipients = PlatformAdmin::productInterestRecipients();
            if ($recipients !== []) {
                Mail::to($recipients)->send(
                    (new LawBetaApplicationNotification($application))->replyTo($application->email, $application->name)
                );
            }
        } catch (Throwable $exception) {
            report($exception);
        }
    }
}
