<?php

// Uso único e temporário, só neste ramo: por que a página pública do login do Law chega ilegível. Só lê páginas públicas.
$sh = fn (string $cmd): string => trim((string) shell_exec($cmd.' 2>/dev/null'));
echo "=== Página de descoberta do login: compactação e cache ===\n";
$pages = ['/.well-known/openid-configuration', '/api/oauth/jwks.json', '/api/auth/login-companies'];
$ways = ['servidor web' => '-k --resolve www.fokuscloud.com.br:443:127.0.0.1 https://www.fokuscloud.com.br',
    'direto ao PHP' => '-H "Host: www.fokuscloud.com.br" http://127.0.0.1:8080', 'publico' => 'https://www.fokuscloud.com.br'];
foreach ($pages as $page) {
    foreach ($ways as $way => $base) {
        foreach (['nenhuma' => '', 'gzip' => '-H "Accept-Encoding: gzip"', 'br' => '-H "Accept-Encoding: br, gzip"', 'nenhuma de novo' => ''] as $name => $accept) {
            $file = tempnam(sys_get_temp_dir(), 'fk');
            $heads = $sh("curl -s -m 15 -D - -o $file $accept $base$page");
            $body = (string) file_get_contents($file);
            unlink($file);
            preg_match_all('/^(HTTP\S* \d+|content-encoding:.*|etag:.*|x-page-speed:.*|x-mod-pagespeed:.*|x-varnish:.*|age:.*|vary:.*|cf-cache-status:.*|cache-control:.*)/mi', $heads, $found);
            $kind = json_decode($body) !== null ? 'json' : 'binario '.bin2hex(substr($body, 0, 4));
            echo $page.' | '.$way.' | pede '.$name.' | '.$kind.' '.strlen($body).' | '.implode(' ; ', array_map('trim', $found[0]))."\n";
        }
    }
}
echo "RESULTADO: fim\n";
