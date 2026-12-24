/**
 * Escolha de tema (Etapa 4k): "system" segue o sistema operacional; "light" e "dark" fixam.
 * Sem escolha gravada vale "light": o claro é o tema padrão do Law (decisão de Jorge, 21/12/2026, REI-885/888).
 *
 * A escolha é do usuário e fica salva na API (decisão de Jorge, 21/12/2026). O servidor a lê junto com a sessão e a
 * entrega ao script de `themeBootScript`, que roda no <head> e marca o <html> com `data-law-theme` antes da primeira
 * pintura; o CSS lê via `color-scheme`. O localStorage guarda uma cópia neste aparelho, para as telas sem sessão, para
 * quando a API não responde e para as outras abas. Com o armazenamento bloqueado (iframe do site da Vara em alguns
 * navegadores), a cópia fica em `data-theme-saved`, só nesta página.
 */

export type ThemeChoice = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'fokus-law.theme';
export const DARK_QUERY = '(prefers-color-scheme: dark)';

export const isThemeChoice = (value: unknown): value is ThemeChoice => value === 'system' || value === 'light' || value === 'dark';

/** Rota da API com a escolha do usuário; `choice` nulo: nunca escolheu. */
export const THEME_PATH = '/me/view-preferences/theme';
export type SavedTheme = { choice: ThemeChoice | null };
export const isSavedTheme = (value: unknown): value is SavedTheme => typeof value === 'object' && value !== null && 'choice' in value
  && (value.choice === null || isThemeChoice(value.choice));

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

/**
 * Mesmo que `markDocument`, como script em linha para o <head>: roda antes de o React montar.
 * `saved` é a escolha lida na API: um tema, `null` (a pessoa nunca escolheu: vale o claro) ou `undefined` (não foi
 * possível ler: vale a cópia deste aparelho).
 *
 * Também fica escutando, sem depender do React: o sistema trocou de claro para escuro (vale quando a escolha
 * é "system") ou outra aba trocou a escolha. Assim o documento acompanha em qualquer tela.
 */
export const themeBootScript = (saved?: ThemeChoice | null) => `(function(){var k=${JSON.stringify(THEME_STORAGE_KEY)},r=document.documentElement,m=window.matchMedia?matchMedia(${JSON.stringify(DARK_QUERY)}):null;`
  + (saved === undefined ? '' : `var v=${JSON.stringify(saved ?? 'light')};r.dataset.themeSaved=v;try{localStorage.setItem(k,v)}catch(e){}`)
  + `function a(){var c='light',s;try{s=localStorage.getItem(k)}catch(e){s=r.dataset.themeSaved}if(s==='light'||s==='dark'||s==='system')c=s;`
  + `var t=c==='dark'||(c==='system'&&m&&m.matches)?'dark':'light';`
  + `r.dataset.lawTheme=t;r.dataset.fsTheme=t;r.dataset.themeChoice=c}`
  + `a();if(m&&m.addEventListener)m.addEventListener('change',a);if(window.addEventListener)window.addEventListener('storage',function(e){if(e.key===k)a()})})()`;
