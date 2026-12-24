import { createRoot } from 'react-dom/client';
import type { PageContext } from '../page-context';
import { Matrix } from './matrix';
import { Publications } from './publications';

/** Páginas "Módulos por plano" e "Publicações": o roteador chama mount e usa a função devolvida para desmontar. */
export function mount(root: HTMLElement, context: PageContext) {
    const container = root.querySelector('[data-catalog]');
    if (!container) throw new Error('O catálogo não encontrou o seu contêiner.');
    const app = createRoot(container);
    app.render(context.page === 'catalog-publications' ? <Publications context={context} /> : <Matrix context={context} />);
    return () => app.unmount();
}
