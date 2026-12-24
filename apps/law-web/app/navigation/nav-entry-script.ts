export const NAV_ENTRY_KEY = 'law-nav-entered';

/** Trecho do script do <head>: na primeira página da sessão do navegador, marca o documento para o menu entrar animado (REI-882). */
export const navEntryScript = `(function(){try{if(!sessionStorage.getItem('${NAV_ENTRY_KEY}'))document.documentElement.dataset.navEnter=''}catch(e){}})()`;
