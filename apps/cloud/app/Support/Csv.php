<?php

namespace App\Support;

use Illuminate\Http\Response;

/** Planilha entregue pelo backoffice: separada por ponto e vírgula, com acentos legíveis no Excel e nunca guardada em cache. */
final class Csv
{
    /**
     * @param  list<string>  $header
     * @param  iterable<list<?string>>  $rows
     */
    public static function download(string $name, array $header, iterable $rows): Response
    {
        $lines = [implode(';', $header)];
        foreach ($rows as $row) {
            $lines[] = implode(';', array_map(self::cell(...), $row));
        }

        return response("\u{FEFF}".implode("\r\n", $lines)."\r\n", 200, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="'.$name.'-'.now('America/Bahia')->toDateString().'.csv"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    /** Aspas em tudo e apóstrofo antes de =, +, - ou @, para a planilha não executar o texto como fórmula. */
    private static function cell(?string $value): string
    {
        $text = (string) $value;
        if (preg_match('/^[=+\-@\t\r]/', $text)) {
            $text = "'".$text;
        }

        return '"'.str_replace('"', '""', $text).'"';
    }
}
