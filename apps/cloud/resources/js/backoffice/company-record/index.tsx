import { createRoot } from 'react-dom/client';
import type { PageContext } from '../page-context';
import { CompanyRecord } from './company-record';

/** Página do registro do backoffice: o roteador chama mount e usa a função devolvida para desmontar. */
export function mount(root: HTMLElement, context: PageContext) {
    const container = root.querySelector('[data-company-record]');
    if (!container) throw new Error('A ficha da empresa não encontrou o seu contêiner.');
    const companyId = new URLSearchParams(location.search).get('id');
    const app = createRoot(container);
    app.render(companyId
        ? <CompanyRecord context={context} companyId={companyId} />
        : <><h1 className="fs-u-visually-hidden">Ficha da empresa</h1><div className="fs-alert fs-alert-danger" role="alert">Abra a ficha pela lista de empresas. Este endereço não informa qual empresa mostrar.</div></>);
    return () => app.unmount();
}
