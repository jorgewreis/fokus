<?php

namespace App\Support;

/** Identidade institucional do setor (REI-836): os campos e as regras, iguais no portal e no pedido vindo do Law. */
final class LawUnitInstitution
{
    /** @return array<string, array<int, string>> */
    public static function rules(): array
    {
        return [
            'court_name' => ['sometimes', 'nullable', 'string', 'max:160'],
            'comarca' => ['sometimes', 'nullable', 'string', 'max:120'],
            'court_division' => ['sometimes', 'nullable', 'string', 'max:160'],
            'cnj_organ_code' => ['sometimes', 'nullable', 'string', 'regex:/^\d{1,16}$/'],
            'logo_url' => ['sometimes', 'nullable', 'string', 'max:500', 'url:https'],
            'institutional_email' => ['sometimes', 'nullable', 'string', 'max:200', 'email'],
            'public_name' => ['sometimes', 'nullable', 'string', 'max:160'],
            'address' => ['sometimes', 'nullable', 'string', 'max:300'],
            'city' => ['sometimes', 'nullable', 'string', 'max:120'],
            'contact' => ['sometimes', 'nullable', 'string', 'max:200'],
        ];
    }

    /** Só os campos enviados; texto vazio vira nulo. */
    public static function values(array $data): array
    {
        $values = [];
        foreach (array_keys(self::rules()) as $field) {
            if (array_key_exists($field, $data)) {
                $value = is_string($data[$field]) ? trim($data[$field]) : null;
                $values[$field] = $value === '' ? null : $value;
            }
        }

        return $values;
    }
}
