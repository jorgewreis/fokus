<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

/**
 * Autentica as chamadas de serviço do law-api (REI-728), sem sessão de usuário.
 *
 * A credencial é um segredo compartilhado próprio (LAW_SERVICE_SECRET). A assinatura HMAC-SHA256 cobre
 * o carimbo de tempo, um identificador de uso único, o método, o caminho e o hash do corpo; assim a
 * mensagem não pode ser alterada nem reaproveitada em outra rota. O identificador só vale uma vez
 * dentro da janela de tolerância, o que impede a repetição de uma chamada capturada.
 *
 * A query string não entra na assinatura e o Laravel a mistura ao corpo na validação, então qualquer
 * parâmetro na URL é recusado (REI-791, I7): as rotas de serviço recebem dados só pelo corpo assinado.
 */
class VerifyLawServiceSignature
{
    /** Tolerância do carimbo de tempo, em milissegundos (a mesma da projeção de lotação). */
    public const MAX_SKEW_MS = 5 * 60 * 1000;

    public static function signature(string $secret, string $timestamp, string $nonce, string $method, string $path, string $body): string
    {
        return hash_hmac('sha256', implode("\n", [$timestamp, $nonce, strtoupper($method), $path, hash('sha256', $body)]), $secret);
    }

    public function handle(Request $request, Closure $next): Response
    {
        $secret = (string) config('services.law_api.service_secret');
        if (strlen($secret) < 32) {
            // Sem credencial configurada o canal fica fechado; nunca aceita chamadas sem assinatura.
            return response()->json(['message' => 'Canal de serviço do Law indisponível.'], 503);
        }

        if ($request->getQueryString() !== null) {
            return response()->json(['message' => 'Assinatura de serviço inválida.'], 401);
        }

        $timestamp = (string) $request->header('x-fokus-timestamp', '');
        $nonce = (string) $request->header('x-fokus-nonce', '');
        $signature = (string) $request->header('x-fokus-signature', '');
        $sentAt = ctype_digit($timestamp) ? (int) $timestamp : null;
        $fresh = $sentAt !== null && abs((int) round(microtime(true) * 1000) - $sentAt) <= self::MAX_SKEW_MS;
        $expected = self::signature($secret, $timestamp, $nonce, $request->method(), '/'.$request->path(), $request->getContent());

        if (! $fresh || ! preg_match('/^[A-Za-z0-9_-]{16,64}$/', $nonce) || ! hash_equals($expected, $signature)) {
            return response()->json(['message' => 'Assinatura de serviço inválida.'], 401);
        }
        // add() só grava se a chave ainda não existe: a segunda chamada com o mesmo identificador é recusada.
        if (! Cache::add('law-service-nonce:'.$nonce, 1, 600)) {
            return response()->json(['message' => 'Chamada de serviço repetida.'], 409);
        }

        return $next($request);
    }
}
