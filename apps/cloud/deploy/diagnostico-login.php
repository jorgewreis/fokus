<?php

// Uso único e temporário, só neste ramo: o que o servidor já permite ver para a etapa 3 do Fokus Law. Só lê, respostas curtas.
$sh = fn (string $cmd): string => trim((string) shell_exec($cmd.' 2>/dev/null'));
$say = function (string $label, string $value): void { echo str_pad($label.':', 52).$value."\n"; };
echo "=== Etapa 3 do Fokus Law: leitura parcial, sem administrador ===\n";
foreach (['law.fokuscloud.com.br', 'law.ios1vcrime.com.br', 'nao-existe.fokuscloud.com.br'] as $host) {
    $code = $sh("curl -sk -m 8 -o /dev/null -w '%{http_code}' --resolve $host:443:127.0.0.1 https://$host/signed-out");
    $title = $sh("curl -sk -m 8 --resolve $host:443:127.0.0.1 https://$host/signed-out | grep -oiE '<title>[^<]*' | head -1 | cut -c8-60");
    $cert = $sh("echo | timeout 8 openssl s_client -connect 127.0.0.1:443 -servername $host 2>/dev/null | openssl x509 -noout -subject -issuer -ext subjectAltName | tr '\\n' ' '");
    $say($host, $code.' | '.($title ?: 'sem título').' | '.substr($cert, 0, 200));
}
foreach ([3400, 3401, 3410, 3411] as $port) {
    $say("Porta $port em uso", $sh("timeout 3 bash -c '</dev/tcp/127.0.0.1/$port' && echo sim") ?: 'não');
}
foreach (['law-fokus', 'law-fokus-prod'] as $user) {
    $say("Usuário $user existe", $sh("getent passwd $user") !== '' ? 'sim' : 'não');
}
$say('Pasta do nginx legível', is_readable('/etc/nginx/sites-enabled') ? 'sim' : 'não');
foreach (glob('/etc/nginx/sites-enabled/*') ?: [] as $file) {
    $text = is_readable($file) ? (string) file_get_contents($file) : '';
    if (str_contains(basename($file).$text, 'law')) {
        $say('   '.basename($file), $text === '' ? 'sem leitura' : (str_contains($text, 'law.fokuscloud.com.br') ? 'responde por law.fokuscloud.com.br' : 'não cita law.fokuscloud.com.br'));
    }
}
$say('Banco do painel legível', is_readable('/home/clp/htdocs/app/data/db.sq3') ? 'sim' : 'não');
$say('CloudPanel', $sh("dpkg-query -W -f='\${Version}' cloudpanel") ?: 'não sei');
echo "RESULTADO: fim\n";
