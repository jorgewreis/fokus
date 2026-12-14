(async () => {
    try {
        const response = await FokusApi.request("/backoffice/auth/me");
        if (!response?.admin) throw new Error("Não autorizado.");
        window.__backofficeBootstrapResponse = response;
        document.documentElement.dataset.backofficeAuth = "authorized";
        const template = document.querySelector("#backoffice-app-template");
        const fragment = template.content.cloneNode(true);
        const scripts = [...fragment.querySelectorAll("script")];
        // Scripts in a template fragment must be executed explicitly;
        // keeping them in the inserted fragment would execute the
        // shell bootstrap twice in some browsers.
        scripts.forEach((source) => source.remove());
        document.body.replaceChildren(fragment);
        scripts.forEach((source) => {
            const script = document.createElement("script");
            // A CSP do backoffice não aceita script inline: o shell vem por src.
            // async = false mantém a ordem de inserção entre scripts externos.
            if (source.src) {
                script.src = source.src;
                script.async = false;
            } else {
                script.textContent = source.textContent;
            }
            document.body.appendChild(script);
        });
    } catch (_) {
        location.replace("/?acesso=administrativo");
    }
})();
