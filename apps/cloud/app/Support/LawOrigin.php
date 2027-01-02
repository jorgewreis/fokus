<?php

namespace App\Support;

/** Endereço do Fokus Law que atende as unidades, tirado do retorno de login cadastrado para ele. Nulo sem cadastro. */
final class LawOrigin
{
    public static function url(): ?string
    {
        $parts = parse_url((string) config('services.fokus_oidc.redirect_uri'));

        return empty($parts['scheme']) || empty($parts['host']) ? null : $parts['scheme'].'://'.$parts['host'].(isset($parts['port']) ? ':'.$parts['port'] : '');
    }
}
