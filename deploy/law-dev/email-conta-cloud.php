<?php

/**
 * Deixa a conta de e-mail do Fokus Cloud, cifrada, na pasta de passagem criada pelo Fokus Law (Jorge, 31/12/2026).
 *
 * Roda no servidor, como o usuário do Fokus Cloud, pelo workflow law-email-envio.yml:
 *   php -d display_errors=0 -- <release atual> <pasta> <chave pública em base64> < email-conta-cloud.php
 *
 * Só a chave privada que está no Law abre o arquivo. Nada da conta aparece na tela: sai apenas o resumo que permite ao Law
 * conferir que recebeu o arquivo certo. Nada muda no Cloud, e nenhuma mensagem é enviada.
 */

use Illuminate\Contracts\Console\Kernel;

$stop = function (string $message): never {
    echo "RESULTADO: PAROU. {$message} O envio do Law não mudou.\n";
    exit(1);
};

[$root, $passage, $public] = [realpath($argv[1] ?? '') ?: '', $argv[2] ?? '', base64_decode($argv[3] ?? '', true) ?: ''];
if ($root === '' || ! is_file($root.'/vendor/autoload.php')) {
    $stop('Não encontrei o Fokus Cloud.');
}
if (! preg_match('#^/[A-Za-z0-9_./-]+/fokus-email-[a-z0-9_]+$#', $passage) || str_contains($passage, '..') || is_link($passage) || ! is_dir($passage)) {
    $stop('A pasta de passagem do Law não está neste servidor.');
}

try {
    require $root.'/vendor/autoload.php';
    $app = require $root.'/bootstrap/app.php';
    $app->make(Kernel::class)->bootstrap();
    $smtp = config('mail.mailers.smtp');
    $account = json_encode([
        'default' => config('mail.default'), 'url' => $smtp['url'] ?? null, 'host' => $smtp['host'] ?? null, 'port' => $smtp['port'] ?? null,
        'user' => $smtp['username'] ?? null, 'password' => $smtp['password'] ?? null, 'from' => config('mail.from.address'),
    ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
} catch (Throwable $error) {
    // Só o tipo do erro: a mensagem poderia trazer um valor da configuração.
    $stop('Não consegui ler a conta do Fokus Cloud: '.class_basename($error).'.');
}

if (! @openssl_public_encrypt($account, $sealed, $public, OPENSSL_PKCS1_OAEP_PADDING)) {
    $stop('Não consegui cifrar a conta.');
}
// "x" recusa um arquivo que já exista: ninguém troca a conta no caminho.
$file = @fopen($passage.'/conta', 'x');
if ($file === false || fwrite($file, $sealed) !== strlen($sealed) || ! fclose($file) || ! chmod($passage.'/conta', 0644)) {
    $stop('Não consegui deixar a conta na pasta de passagem.');
}
echo 'CONFERENCIA='.hash('sha256', $sealed)."\n";
echo "RESULTADO: conta deixada cifrada para o Law.\n";
