/**
 * Escolha de tema (Etapa 4k): "system" segue o sistema operacional; "light" e "dark" fixam.
 * Sem escolha gravada vale "light": o claro é o tema padrão do Law (decisão de Jorge, 21/12/2026, REI-885/888).
 *
 * A escolha fica neste aparelho (localStorage), e não nas preferências salvas na API: o tema do
 * sistema muda de aparelho para aparelho, e a página precisa saber o tema antes da primeira pintura,
 * sem esperar uma resposta da rede (senão a tela abre clara e escurece). O script de `themeBootScript`
 * roda no <head> e marca o <html> com `data-law-theme`, que o CSS lê via `color-scheme`.
 * Dentro de um iframe com armazenamento bloqueado (site da Vara em alguns navegadores), a leitura falha
 * e vale "system".
 */

export type ThemeChoice = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'fokus-law.theme';
export const DARK_QUERY = '(prefers-color-scheme: dark)';

export const isThemeChoice = (value: unknown): value is ThemeChoice => value === 'system' || value === 'light' || value === 'dark';

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): ResolvedTheme {
  return choice === 'system' ? (systemDark ? 'dark' : 'light') : choice;
}

/**
 * Marca o documento com o tema em uso. `data-fs-theme` liga o tema escuro do Fokus Styles nos
 * componentes dele; `data-law-theme` liga o do Law. A escolha fica em `data-theme-choice`.
 */
export function markDocument(root: HTMLElement, choice: ThemeChoice, resolved: ResolvedTheme) {
  root.dataset.lawTheme = resolved;
  root.dataset.fsTheme = resolved;
  root.dataset.themeChoice = choice;
}

/** Mesmo que `markDocument`, como script em linha para o <head>: roda antes de o React montar. */
/**
 * Também fica escutando, sem depender do React: o sistema trocou de claro para escuro (vale quando a escolha
 * é "system") ou outra aba trocou a escolha. Assim o documento acompanha em qualquer tela.
 */
export const themeBootScript = `(function(){var k=${JSON.stringify(THEME_STORAGE_KEY)},m=window.matchMedia?matchMedia(${JSON.stringify(DARK_QUERY)}):null;`
  + `function a(){var c='light';try{var s=localStorage.getItem(k);if(s==='light'||s==='dark'||s==='system')c=s}catch(e){}`
  + `var t=c==='dark'||(c==='system'&&m&&m.matches)?'dark':'light',r=document.documentElement;`
  + `r.dataset.lawTheme=t;r.dataset.fsTheme=t;r.dataset.themeChoice=c}`
  + `a();if(m&&m.addEventListener)m.addEventListener('change',a);if(window.addEventListener)window.addEventListener('storage',function(e){if(e.key===k)a()})})()`;
