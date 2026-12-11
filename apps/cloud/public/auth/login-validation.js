// Validação do formulário /entrar no navegador. É conforto para quem digita: o servidor continua conferindo CPF e
// senha em toda tentativa. As mensagens não dizem nada sobre a existência da conta, só sobre o formato digitado.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FokusLoginValidation = api;
}(typeof window !== 'undefined' ? window : globalThis, () => {
  const PASSWORD_MIN_LENGTH = 7;
  const CPF_MESSAGE = 'Informe um CPF válido, com os dígitos verificadores corretos.';
  const PASSWORD_MESSAGE = `A senha tem pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`;

  /** @param {{ cpf: (value: string) => boolean }} documents  FokusDocuments (brazilian-documents.js) */
  const cpfMessage = (documents, value) => (documents.cpf(String(value ?? '')) ? '' : CPF_MESSAGE);
  const passwordMessage = (value) => (String(value ?? '').length >= PASSWORD_MIN_LENGTH ? '' : PASSWORD_MESSAGE);

  return { PASSWORD_MIN_LENGTH, CPF_MESSAGE, PASSWORD_MESSAGE, cpfMessage, passwordMessage };
}));
