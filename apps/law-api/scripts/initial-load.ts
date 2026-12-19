import { chmod, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createLawDatabase, readLawDatabaseConfig } from '../src/database.js';
import { InitialLoadInputError, parseInitialLoadInput, renderInitialLoadSummary } from '../src/initial-load-input.js';
import { InitialLoadUnitError, runInitialLoad } from '../src/initial-load.js';

// Carga inicial da Vara (REI-693). Uso, a partir de apps/law-api:
//   node --import tsx scripts/initial-load.ts --input <arquivo.json> [--dry-run] [--report <relatorio.json>] [--sample <N>]
//     [--reactivate-suspended]
// Conexão pelas mesmas variáveis LAW_DATABASE_* da API e do migrador. Não precisa de sessão do Cloud: a carga assina a
// auditoria como `system/initial-load`. Saída: 0 com a verificação certa; 1 erro antes de gravar ou durante a carga (arquivo,
// unidade, banco); 2 verificação falhou; 3 a carga foi aplicada, mas o relatório não pôde ser gravado.
// O relatório e o terminal não mostram nome, CPF, subject nem número de processo: só contagens e a posição no arquivo.

type Args = { input: string; dryRun: boolean; report: string | null; sample: number; reactivateSuspended: boolean };

function parseArgs(argv: readonly string[]): Args {
  const args: Args = { input: '', dryRun: false, report: null, sample: 5, reactivateSuspended: false };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = () => {
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) throw new Error(`${flag} precisa de um valor.`);
      index += 1;
      return next;
    };
    if (flag === '--input') args.input = value();
    else if (flag === '--report') args.report = value();
    else if (flag === '--sample') args.sample = Number(value());
    else if (flag === '--dry-run') args.dryRun = true;
    else if (flag === '--reactivate-suspended') args.reactivateSuspended = true;
    else throw new Error(`Argumento desconhecido: ${flag}. Use --input, --dry-run, --report, --sample e --reactivate-suspended.`);
  }
  if (!args.input) throw new Error('Informe o arquivo com --input <arquivo.json>.');
  if (!Number.isInteger(args.sample) || args.sample < 0 || args.sample > 1000) throw new Error('--sample deve ser um inteiro de 0 a 1000.');
  return args;
}

let exitCode = 1;
try {
  const args = parseArgs(process.argv.slice(2));
  const raw = await readFile(resolve(args.input), 'utf8');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error('O arquivo de entrada não é um JSON válido.'); }
  const input = parseInitialLoadInput(parsed);
  const pool = createLawDatabase(readLawDatabaseConfig());
  try {
    const report = await runInitialLoad(pool, input, { dryRun: args.dryRun, sampleSize: args.sample, rawInput: raw, reactivateSuspended: args.reactivateSuspended });
    const reportPath = resolve(args.report ?? `initial-load-report-${report.mode}-${report.finishedAt.replace(/[:.]/g, '-')}.json`);
    // O resumo sai antes do arquivo: se a gravação do relatório falhar, o terminal ainda mostra o que foi feito.
    process.stdout.write(renderInitialLoadSummary(report));
    try {
      await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      // O modo de writeFile só vale para arquivo novo; um relatório que já existia é fechado aqui.
      await chmod(reportPath, 0o600);
      process.stdout.write(`\nRelatório: ${reportPath}\n`);
      exitCode = report.verification && !report.verification.ok ? 2 : 0;
    } catch (error) {
      const code = String((error as { code?: unknown } | null)?.code ?? 'desconhecido');
      if (report.mode === 'apply') {
        process.stderr.write(`ERRO: a carga FOI aplicada; só a gravação do relatório falhou (${code}). O resumo acima vale. `
          + 'Rodar de novo o mesmo arquivo não duplica nada e gera o relatório.\n');
        exitCode = 3;
      } else {
        process.stderr.write(`ERRO: o ensaio terminou sem gravar nada, mas o relatório não pôde ser gravado (${code}).\n`);
        exitCode = 1;
      }
    }
  } finally {
    await pool.end();
  }
} catch (error) {
  // As mensagens do esquema só trazem caminho e regra. Erro do MySQL pode citar valores (ex.: chave duplicada): sai só o código.
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  const message = error instanceof InitialLoadInputError || error instanceof InitialLoadUnitError || !/^(ER_|ECONN|ETIMEDOUT|PROTOCOL_)/.test(code)
    ? (error as Error).message : `falha no banco (${code})`;
  process.stderr.write(`ERRO: ${message}\n`);
}
process.exitCode = exitCode;
