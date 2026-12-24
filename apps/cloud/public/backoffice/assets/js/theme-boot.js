/*
 * Tema do backoffice (REI-792, etapa 6). Mesmo mecanismo do Fokus Law
 * (apps/law-web/app/theme/theme.ts): "system" segue o sistema operacional;
 * "light" e "dark" fixam. A escolha fica neste aparelho (localStorage), porque a
 * página precisa do tema antes da primeira pintura, sem esperar a rede.
 *
 * Carregado de forma síncrona no <head>, antes das folhas de estilo: a CSP do
 * backoffice não aceita script inline (script-src 'self'). Marca o <html> com
 * data-theme (lido pelo CSS do backoffice e pelo Fokus Styles), data-fs-theme
 * (os componentes portáteis do Fokus Styles copiam este atributo, e não
 * data-theme, para o elemento que levam ao <body>) e data-theme-choice.
 */
(function () {
    "use strict";
    var STORAGE_KEY = "fokus-cloud-admin.theme";
    var DARK_QUERY = "(prefers-color-scheme: dark)";
    var CHOICES = ["system", "light", "dark"];
    var media = window.matchMedia ? window.matchMedia(DARK_QUERY) : null;
    var root = document.documentElement;

    function isChoice(value) {
        return CHOICES.indexOf(value) !== -1;
    }

    // Com armazenamento bloqueado (navegação privada restrita), vale "system".
    function readChoice() {
        try {
            var stored = window.localStorage.getItem(STORAGE_KEY);
            if (isChoice(stored)) return stored;
        } catch (error) {}
        return "system";
    }

    function resolve(choice) {
        if (choice === "system") return media && media.matches ? "dark" : "light";
        return choice;
    }

    function apply(choice) {
        var resolved = resolve(choice);
        root.setAttribute("data-theme", resolved);
        root.setAttribute("data-fs-theme", resolved);
        root.setAttribute("data-theme-choice", choice);
        if (typeof window.CustomEvent === "function") {
            window.dispatchEvent(new CustomEvent("fokus:backoffice-theme", { detail: { choice: choice, theme: resolved } }));
        }
        return resolved;
    }

    function setChoice(choice) {
        if (!isChoice(choice)) throw new TypeError("Tema inválido: " + choice);
        try {
            window.localStorage.setItem(STORAGE_KEY, choice);
        } catch (error) {}
        return apply(choice);
    }

    apply(readChoice());

    // O sistema trocou de claro para escuro: vale quando a escolha é "Sistema".
    if (media) {
        var onSystemChange = function () {
            if (readChoice() === "system") apply("system");
        };
        if (media.addEventListener) media.addEventListener("change", onSystemChange);
        else if (media.addListener) media.addListener(onSystemChange);
    }
    // Outra aba trocou a escolha.
    window.addEventListener("storage", function (event) {
        if (event.key === STORAGE_KEY || event.key === null) apply(readChoice());
    });

    window.FokusBackofficeTheme = Object.freeze({
        storageKey: STORAGE_KEY,
        choices: CHOICES.slice(),
        getChoice: readChoice,
        getTheme: function () { return root.getAttribute("data-theme"); },
        setChoice: setChoice,
    });
})();
