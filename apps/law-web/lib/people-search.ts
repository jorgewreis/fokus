import { queryOptions } from '@tanstack/react-query';
import { isLawPeopleListPage, lawTaxIdQuery, type LawPeopleListPage } from '@fokus/contracts';
import { lawGet, lawSend, LawApiError } from './law-api';
import { lawQueryKey } from './law-query';

/**
 * Uma página de contatos pelo nome ou pelo CPF ou CNPJ inteiro. O número vai no corpo do pedido, nunca no endereço, que fica nos
 * registros do servidor (Jorge, 30/12/2026).
 */
export async function readPeoplePage(search: URLSearchParams, signal?: AbortSignal): Promise<LawPeopleListPage> {
  const taxId = lawTaxIdQuery(search.get('q') ?? '');
  if (!taxId) return lawGet(`/people?${search.toString()}`, isLawPeopleListPage, { signal });
  const [nature, excludeSubtreeOf] = [search.get('nature'), search.get('excludeSubtreeOf')];
  const response = await lawSend('POST', '/people/search', { taxId, ...(nature ? { nature } : {}), ...(excludeSubtreeOf ? { excludeSubtreeOf } : {}) });
  const page: unknown = await response.json();
  if (!isLawPeopleListPage(page)) throw new LawApiError(502, 'unexpected_payload');
  return page;
}

/** A busca de pessoa dos campos de vínculo. A chave começa pelo caminho da lista, para ser relida depois de um cadastro. */
export const peopleQuery = (search: URLSearchParams) => queryOptions({
  queryKey: lawQueryKey(`/people?${search.toString()}`),
  queryFn: ({ signal }) => readPeoplePage(search, signal),
});
