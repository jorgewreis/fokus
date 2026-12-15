(() => {
    const toneMap = { success: "success", warning: "warning", danger: "danger", error: "danger", info: "info", primary: "primary", secondary: "secondary" };
    const titleMap = { success: "Sucesso", warning: "Aviso", danger: "Erro", info: "Informação", primary: "Informação", secondary: "Informação" };
    const delay = 5000;
    // Erro e aviso não somem sozinhos; para não cobrirem a tela, a mesma
    // mensagem não se repete e no máximo três ficam abertas ao mesmo tempo.
    const maxPersistent = 3;
    const active = new Map();
    let suspended = false;

    /*
     * REI-792 etapa 5b: o shell tem uma região viva educada e uma assertiva,
     * as duas no index.html desde o carregamento. O toast é só visual e
     * interativo; o texto dele é anunciado por uma dessas regiões (erro na
     * assertiva, o resto na educada), sem um segundo anúncio do próprio toast.
     */
    const regionIds = { polite: "backoffice-live-polite", assertive: "backoffice-live-assertive" };
    const region = (politeness) => {
        let node = document.getElementById(regionIds[politeness]);
        if (!node) {
            node = document.createElement("div");
            node.id = regionIds[politeness];
            node.className = "fs-u-visually-hidden";
            node.setAttribute("aria-live", politeness);
            node.dataset.backofficeLive = politeness;
            document.body.append(node);
        }
        return node;
    };

    // Cada anúncio entra como um nó novo (a mesma frase repetida volta a ser lida);
    // anúncios seguidos não apagam o anterior e só os últimos ficam no DOM.
    const maxAnnouncements = 5;
    const announce = (value, { assertive = false } = {}) => {
        const message = String(value || "").trim();
        if (!message || suspended) return;
        const target = region(assertive ? "assertive" : "polite");
        const line = document.createElement("p");
        line.textContent = message;
        target.append(line);
        while (target.children.length > maxAnnouncements) target.firstElementChild.remove();
    };

    const container = () => {
        let node = document.querySelector("#backoffice-toast-container");
        if (!node) {
            node = document.createElement("div");
            node.id = "backoffice-toast-container";
            node.className = "fs-toast-container fs-backoffice-toast-container";
            document.body.append(node);
        }
        return node;
    };

    const show = (value, tone = "info") => {
        const message = String(value || "").trim();
        if (!message || suspended) return;

        const variant = toneMap[tone] || "info";
        const persistent = variant === "danger" || variant === "warning";
        const key = `${variant}:${message}`;
        if (persistent) {
            const open = [...active.keys()].filter((node) => node.dataset.toastPersistent === "true");
            if (open.some((node) => node.dataset.toastKey === key)) return;
            open.slice(0, Math.max(0, open.length - maxPersistent + 1)).forEach((node) => {
                try { active.get(node)?.dispose(); } catch (_) { /* Remove the oldest toast even if its cleanup fails. */ }
                active.delete(node);
                node.remove();
            });
        }
        const toast = document.createElement("div");
        toast.dataset.toastKey = key;
        toast.dataset.toastPersistent = persistent ? "true" : "false";
        toast.className = `fs-toast fs-toast-${variant} fs-backoffice-toast`;
        // REI-792 etapa 5a: erro e aviso ficam até o usuário fechar (WCAG 2.2.1).
        toast.setAttribute("data-delay", String(delay));
        toast.setAttribute("data-autohide", persistent ? "false" : "true");
        toast.setAttribute("data-toast-progress", persistent ? "false" : "true");
        toast.innerHTML = `<div class="fs-toast-header"><div class="fs-toast-heading"><span class="fs-toast-title"></span></div><button class="fs-btn-close fs-toast-close" type="button" data-fs-dismiss="toast" aria-label="Fechar mensagem"></button></div><div class="fs-toast-body"></div><div class="fs-toast-progress" aria-hidden="true"></div>`;
        toast.querySelector(".fs-toast-title").textContent = titleMap[variant];
        toast.querySelector(".fs-toast-body").textContent = message;
        container().append(toast);

        const instance = new window.FokusStyles.Toast(toast);
        // O construtor do FokusStyles grava role="status" e aria-live="polite" em
        // todo toast: cada toast virava uma região viva a mais, e o erro saía educado.
        toast.removeAttribute("role");
        toast.removeAttribute("aria-live");
        announce(`${titleMap[variant]}: ${message}`, { assertive: variant === "danger" });
        active.set(toast, instance);
        toast.addEventListener("fs:toast:hidden", () => {
            instance.dispose();
            active.delete(toast);
            toast.remove();
        }, { once: true });
        instance.show();
    };

    const bridge = (node) => {
        if (suspended) return;
        if (!(node instanceof HTMLElement) || !node.matches(".fs-alert[role='status'][id$='-message']")) return;
        const message = node.textContent.trim();
        if (!message) {
            delete node.dataset.fokusToastFingerprint;
            return;
        }

        const fingerprint = `${node.dataset.tone || "info"}:${message}`;
        if (node.dataset.fokusToastFingerprint === fingerprint) return;
        node.dataset.fokusToastFingerprint = fingerprint;
        show(message, node.dataset.tone || "info");
        node.hidden = true;
    };

    const bridgeAll = () => document.querySelectorAll(".fs-alert[role='status'][id$='-message']").forEach(bridge);
    window.FokusToast = { show, announce };

    window.addEventListener("fokus:backoffice-suspend", () => {
        suspended = true;
        active.forEach((instance, toast) => {
            try { instance.dispose(); } catch (_) { /* Remove every toast even if one cleanup fails. */ }
            toast.remove();
        });
        active.clear();
        document.querySelector("#backoffice-toast-container")?.replaceChildren();
        Object.values(regionIds).forEach((id) => document.getElementById(id)?.replaceChildren());
    });
    window.addEventListener("fokus:backoffice-resume", () => {
        suspended = false;
        bridgeAll();
    });

    document.addEventListener("DOMContentLoaded", () => {
        bridgeAll();
        new MutationObserver(bridgeAll).observe(document.body, {
            attributes: true,
            attributeFilter: ["data-tone", "hidden"],
            childList: true,
            characterData: true,
            subtree: true,
        });
    });
})();
