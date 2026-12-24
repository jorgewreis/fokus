import { createRoot } from 'react-dom/client';
import type { PageContext } from '../page-context';
import { Admins } from './admins';
import { Roles } from './roles';
import { Sessions } from './sessions';

const PAGES: Record<string, typeof Admins> = { 'team-admins': Admins, 'team-roles': Roles, 'team-sessions': Sessions };

/** Páginas "Administradores", "Papéis" e "Sessões": o roteador chama mount e usa a função devolvida para desmontar. */
export function mount(root: HTMLElement, context: PageContext) {
    const container = root.querySelector('[data-team]');
    const Page = PAGES[context.page];
    if (!container || !Page) throw new Error('A área Equipe e acessos não encontrou a página pedida.');
    const app = createRoot(container);
    app.render(<Page context={context} />);
    return () => app.unmount();
}
