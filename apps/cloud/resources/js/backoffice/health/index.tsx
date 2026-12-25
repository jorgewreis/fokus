import { createRoot } from 'react-dom/client';
import type { PageContext } from '../page-context';
import { Health } from './health';
import { LawNotices } from './law-notices';
import { SystemEvents } from './system-events';
import { Trail } from './trail';

const PAGES: Record<string, typeof Health> = { health: Health, 'health-trail': Trail, 'health-events': SystemEvents, 'health-notices': LawNotices };

/** Páginas "Saúde", "Trilha de auditoria", "Eventos do sistema" e "Avisos no Law": o roteador chama mount e usa a função devolvida para desmontar. */
export function mount(root: HTMLElement, context: PageContext) {
    const container = root.querySelector('[data-health]');
    const Page = PAGES[context.page];
    if (!container || !Page) throw new Error('A área Auditoria e saúde não encontrou a página pedida.');
    const app = createRoot(container);
    app.render(<Page context={context} />);
    return () => app.unmount();
}
