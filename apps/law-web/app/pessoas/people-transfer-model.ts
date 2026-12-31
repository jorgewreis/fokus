import { LAW_PEOPLE_IMPORT_MAX_CHARS, LAW_PEOPLE_IMPORT_MAX_ROWS, LAW_PEOPLE_IMPORT_PROBLEMS, LAW_PEOPLE_TRANSFER_COLUMNS, type LawPeopleImportRow } from '@fokus/contracts';

/** Importação e exportação de contatos (Jorge, 30/12/2026): regras de tela, sem React, para os testes. */

/** Lê os bytes do arquivo: UTF-8 ou, quando não for, a codificação que o Excel brasileiro usa ao salvar em CSV. */
export function decodeSheet(bytes: Uint8Array): { text: string } | { problem: string } {
  if (bytes.length === 0) return { problem: 'O arquivo está vazio.' };
  // "PK" abre todo .xlsx e .ods.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return { problem: 'Este arquivo é do Excel. Na planilha, use “Salvar como” e escolha CSV; depois, envie o novo arquivo.' };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  if (text.includes('\u0000')) return { problem: 'Não foi possível ler o arquivo. Envie uma planilha salva em CSV.' };
  if (text.length > LAW_PEOPLE_IMPORT_MAX_CHARS) return { problem: `O arquivo é grande demais. Divida-o em partes de até ${LAW_PEOPLE_IMPORT_MAX_ROWS} contatos.` };
  return { text };
}

/** Modelo em branco, com as colunas que a importação entende. O BOM faz o Excel abrir os acentos certos. */
export const sheetTemplate = (): string => `\uFEFF${LAW_PEOPLE_TRANSFER_COLUMNS.join(';')}\r\n`;

export const importRowText = (row: LawPeopleImportRow): string => (row.status === 'same_name' ? 'já há contato com este nome'
  : row.problems.map((problem) => LAW_PEOPLE_IMPORT_PROBLEMS[problem]).join('; '));

export const contactsText = (count: number): string => `${count.toLocaleString('pt-BR')} ${count === 1 ? 'contato' : 'contatos'}`;

export const transferFailures: Record<string, string> = {
  import_empty: 'O arquivo não tem nenhum contato abaixo do cabeçalho.',
  import_missing_name_column: 'A primeira linha precisa ter os nomes das colunas, entre elas “Nome”. Baixe o modelo para comparar.',
  import_too_many_rows: `O arquivo passa de ${LAW_PEOPLE_IMPORT_MAX_ROWS} contatos. Divida-o em partes.`,
  import_unreadable: 'Há aspas abertas e não fechadas no arquivo. Salve a planilha em CSV de novo.',
  export_too_large: 'São mais de 5.000 contatos. Filtre a lista por nome ou natureza e exporte em partes.',
  permission_denied: 'Seu perfil não permite esta ação.',
};
