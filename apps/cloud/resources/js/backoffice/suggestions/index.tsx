import { createRoot } from 'react-dom/client';
import type { PageContext } from '../page-context';
import { Beta } from './beta';
import { Suggestions } from './suggestions';

const PAGES: Record<string, typeof Beta> = { 'law-suggestions': Suggestions, 'law-beta': Beta };

/** Páginas "Sugestões do Law" e "Beta do Law": o roteador chama mount e usa a função devolvida para desmontar. */
export function mount(root: HTMLElement, context: PageContext) {
    const container = root.querySelector('[data-suggestions]');
    const Page = PAGES[context.page];
    if (!container || !Page) throw new Error('A área de sugestões não encontrou a página pedida.');
    const app = createRoot(container);
    app.render(<Page context={context} />);
    return () => app.unmount();
}
