// ID completo: 3 letras, data e hora (AAMMDDHHmmss) e 4 dígitos aleatórios. A tela mostra só as 3 letras e os 6 últimos dígitos.
const CODE = /^([A-Z]{3})(\d{10})(\d{6}) - /;

/** "TAR2612092105091234 - Nome" vira "TAR-091234 - Nome"; título sem código fica como está. O sistema continua usando o ID completo. */
export function shortTaskTitle(title: string): string {
  const match = CODE.exec(title);
  return match ? `${match[1]}-${match[3]} - ${title.slice(match[0].length)}` : title;
}

/** O ID completo, para dica de ferramenta. */
export function fullTaskCode(title: string): string | undefined {
  const match = CODE.exec(title);
  return match ? `${match[1]}${match[2]}${match[3]}` : undefined;
}
