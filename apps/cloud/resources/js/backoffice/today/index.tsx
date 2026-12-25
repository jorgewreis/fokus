import { createRoot } from 'react-dom/client';
import type { PageContext } from '../page-context';
import { Today } from './today';

/** Página "Hoje": o roteador chama mount e usa a função devolvida para desmontar. */
export function mount(root: HTMLElement, context: PageContext) {
    const container = root.querySelector('[data-today]');
    if (!container) throw new Error('A página Hoje não encontrou onde ser desenhada.');
    const app = createRoot(container);
    app.render(<Today context={context} />);
    return () => app.unmount();
}
