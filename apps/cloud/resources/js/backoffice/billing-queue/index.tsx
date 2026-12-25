import { createRoot } from 'react-dom/client';
import type { PageContext } from '../page-context';
import { BillingQueue } from './billing-queue';

/** Página do registro do backoffice: o roteador chama mount e usa a função devolvida para desmontar. */
export function mount(root: HTMLElement, context: PageContext) {
    const container = root.querySelector('[data-billing-queue]');
    if (!container) throw new Error('A fila de trabalho não encontrou o seu contêiner.');
    const app = createRoot(container);
    app.render(<BillingQueue context={context} />);
    return () => app.unmount();
}
