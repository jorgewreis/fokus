// Valores com que o front precisa ser construído para a suíte e2e. O Next.js grava estas variáveis
// no build (NEXT_PUBLIC_* no JavaScript do cliente; LAW_WEB_FRAME_ANCESTORS nos cabeçalhos), então
// exportá-las só na hora de rodar o Playwright não tem efeito.
//
// Devem coincidir com o passo "build:law-web" de .github/workflows/law-web-ci.yml.
// O artefato gerado usa API sintética e serve somente a testes; nunca promover nem usar em deploy.
export const E2E_BUILD_ENV = Object.freeze({
  NEXT_PUBLIC_LAW_API_BASE_URL: 'http://127.0.0.1:3401',
  NEXT_PUBLIC_LAW_LEGACY_SITE_ORIGIN: 'http://127.0.0.1:3499',
  LAW_WEB_FRAME_ANCESTORS: 'https://dev.ios1vcrime.com.br',
});
