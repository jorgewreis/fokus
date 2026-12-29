<!doctype html>
<html lang="pt-BR">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Nova candidatura ao beta do Fokus Law</title>
</head>
<body style="margin:0;padding:24px;background:#f2eef4;color:#241c29;font-family:Arial,sans-serif">
    <main style="max-width:720px;margin:0 auto;padding:28px;background:#fff;border:1px solid #e6e0e9">
        <p style="margin:0;color:#7352a5;font-size:12px;font-weight:700;letter-spacing:1.5px">FOKUS LAW · PROGRAMA BETA</p>
        <h1 style="margin:12px 0 24px;color:#2b173d;font-size:26px">Nova candidatura ao beta</h1>
        <table role="presentation" style="width:100%;border-collapse:collapse">
            <tr><th align="left" style="padding:10px;border-top:1px solid #e9e4eb;width:190px">Perfil</th><td style="padding:10px;border-top:1px solid #e9e4eb">{{ $application->profile }}</td></tr>
            <tr><th align="left" style="padding:10px;border-top:1px solid #e9e4eb">Nome</th><td style="padding:10px;border-top:1px solid #e9e4eb">{{ $application->name }}</td></tr>
            <tr><th align="left" style="padding:10px;border-top:1px solid #e9e4eb">E-mail</th><td style="padding:10px;border-top:1px solid #e9e4eb"><a href="mailto:{{ $application->email }}">{{ $application->email }}</a></td></tr>
            <tr><th align="left" style="padding:10px;border-top:1px solid #e9e4eb">Organização ou unidade</th><td style="padding:10px;border-top:1px solid #e9e4eb">{{ $application->organization ?: 'Não informada' }}</td></tr>
            <tr><th align="left" style="padding:10px;border-top:1px solid #e9e4eb">Módulos do perfil</th><td style="padding:10px;border-top:1px solid #e9e4eb">{{ implode(', ', $application->modules ?? []) }}</td></tr>
            <tr><th align="left" valign="top" style="padding:10px;border-top:1px solid #e9e4eb">O que quer testar</th><td style="padding:10px;border-top:1px solid #e9e4eb;white-space:pre-wrap">{{ $application->feedback }}</td></tr>
            @if($application->source_url)
                <tr><th align="left" style="padding:10px;border-top:1px solid #e9e4eb">Página de origem</th><td style="padding:10px;border-top:1px solid #e9e4eb">{{ $application->source_url }}</td></tr>
            @endif
        </table>
        <p style="margin:24px 0 0;color:#7b7181;font-size:12px">A candidatura está no Admin, em Interessados, com o filtro Cadastro em Beta do Fokus Law.</p>
    </main>
</body>
</html>
