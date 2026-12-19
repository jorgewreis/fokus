/** Escapa os curingas do LIKE para que `%` e `_` digitados sejam procurados como texto. */
export function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}
