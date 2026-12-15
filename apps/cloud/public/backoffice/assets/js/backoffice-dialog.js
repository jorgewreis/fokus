/**
 * Diálogo de confirmação do backoffice (REI-792, etapa 5b).
 *
 * Uma única primitiva, em <dialog> nativo aberto com showModal(), no lugar do
 * FokusStyles.confirm. O contrato é o mesmo que o backoffice já usava:
 *
 *     const confirmed = await window.BackofficeDialog.confirm({
 *         title, message, confirmText, cancelText, variant, returnFocus,
 *     });
 *
 * Regras de resposta (Promise<boolean>):
 * - só o botão de confirmar devolve true;
 * - Esc, clique no fundo escurecido e o botão de cancelar (inclusive com Enter,
 *   que é onde o foco começa) devolvem false;
 * - um segundo pedido enquanto há um diálogo aberto, o backoffice suspenso
 *   (bfcache) ou o documento inerte devolvem false sem abrir nada.
 *
 * Foco: começa em Cancelar e, ao fechar, volta ao elemento que abriu o
 * diálogo; se ele saiu do DOM, vai para `returnFocus` (elemento ou função),
 * para um elemento com o mesmo id ou para a área da página.
 *
 * O showModal() deixa o resto da página inerte e põe o diálogo na camada do
 * topo (sem z-index). Teclas e cliques dentro do diálogo não chegam aos
 * ouvintes do documento: os overlays do Fokus Styles (drawer, modal) e os
 * atalhos do shell não reagem ao Esc nem ao clique que pertence ao diálogo.
 * CSP: sem script nem atributo de evento inline; o markup é montado com
 * createElement e textContent.
 */
(() => {
    "use strict";

    const buttonVariants = { danger: "fs-btn-danger", warning: "fs-btn-warning", primary: "fs-btn-primary" };
    const confirmValue = "confirm";
    const cancelValue = "cancel";
    let sequence = 0;
    let current = null;
    let suspended = false;

    const isInert = (element) => {
        for (let node = element; node; node = node.parentElement) {
            if (node.inert) return true;
        }
        return false;
    };

    const canFocus = (element) => Boolean(element)
        && element.isConnected
        && typeof element.focus === "function"
        && !element.disabled
        && !isInert(element);

    const resolveTarget = (value) => (typeof value === "function" ? value() : value) || null;

    // O elemento que abriu o diálogo pode ter sido redesenhado (lista recarregada).
    const returnTarget = ({ opener, openerId, returnFocus }) => {
        if (canFocus(opener)) return opener;
        const preferred = resolveTarget(returnFocus);
        if (canFocus(preferred)) return preferred;
        const sameId = openerId ? document.getElementById(openerId) : null;
        if (canFocus(sameId)) return sameId;
        const pageContent = document.getElementById("page-content");
        return canFocus(pageContent) ? pageContent : null;
    };

    const element = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };

    function build({ title, message, confirmText, cancelText, variant }) {
        const id = `backoffice-dialog-${++sequence}`;
        const dialog = element("dialog", "backoffice-dialog");
        dialog.id = id;
        dialog.dataset.variant = variant;
        dialog.setAttribute("role", "alertdialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-labelledby", `${id}-title`);

        const content = element("div", "fs-modal-content backoffice-dialog__content");
        const body = element("div", "fs-modal-body backoffice-dialog__body");
        const heading = element("h2", "fs-modal-title backoffice-dialog__title", title);
        heading.id = `${id}-title`;
        body.append(heading);
        if (message) {
            const description = element("p", "backoffice-dialog__message", message);
            description.id = `${id}-message`;
            dialog.setAttribute("aria-describedby", description.id);
            body.append(description);
        }

        const footer = element("div", "fs-modal-footer backoffice-dialog__footer");
        const cancel = element("button", "fs-btn fs-btn-outline-primary", cancelText);
        cancel.type = "button";
        cancel.dataset.dialogAction = cancelValue;
        // Ação destrutiva ou não, o foco começa na saída segura.
        cancel.autofocus = true;
        const confirm = element("button", `fs-btn ${buttonVariants[variant]}`, confirmText);
        confirm.type = "button";
        confirm.dataset.dialogAction = confirmValue;
        footer.append(cancel, confirm);

        content.append(body, footer);
        dialog.append(content);
        return { dialog, cancel, confirm };
    }

    // Clique fora da caixa do diálogo, no fundo escurecido.
    const isBackdropClick = (dialog, event) => {
        if (event.target !== dialog) return false;
        const box = dialog.getBoundingClientRect();
        return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
    };

    function confirm(options = {}) {
        const settings = {
            title: String(options.title || "Tem certeza?"),
            message: options.message ? String(options.message) : "",
            confirmText: String(options.confirmText || "Confirmar"),
            cancelText: String(options.cancelText || "Cancelar"),
            variant: Object.hasOwn(buttonVariants, options.variant) ? options.variant : "danger",
        };
        // Com o backoffice suspenso (bfcache) a página inteira está inerte: um
        // diálogo aberto agora não receberia foco e prenderia quem espera a resposta.
        // Diálogo já fechado (Esc, Cancelar) cujo evento "close" ainda não chegou: o
        // navegador o entrega depois, numa tarefa à parte. Sem resolver aqui, um pedido
        // logo em seguida (Esc e Enter em sequência, por exemplo) seria recusado sem abrir.
        if (current && !current.dialog.open) current.settle();
        if (suspended || isInert(document.documentElement) || current) return Promise.resolve(false);

        // Pedido feito pelo próprio Esc (fechar o drawer com um lote pendente, por
        // exemplo): sem isto o navegador entregaria o mesmo Esc ao diálogo recém-aberto.
        const trigger = window.event;
        if (trigger?.type === "keydown" && trigger.key === "Escape") trigger.preventDefault();

        const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
            ? document.activeElement
            : null;
        const focusContext = { opener, openerId: opener?.id || "", returnFocus: options.returnFocus };
        const { dialog, cancel, confirm: confirmButton } = build(settings);

        return new Promise((resolve) => {
            let settled = false;

            const onKeydown = (event) => {
                // Esc fecha só o diálogo: o drawer por baixo e os atalhos do shell não reagem.
                event.stopPropagation();
                if (event.key !== "Tab") return;
                // Tab e Shift+Tab circulam entre os dois botões, sem sair para o navegador.
                const first = cancel;
                const last = confirmButton;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                } else if (document.activeElement !== first && document.activeElement !== last) {
                    event.preventDefault();
                    first.focus();
                }
            };

            // Fase de captura na janela: o clique do diálogo para aqui e não chega ao
            // "clique fora" dos overlays do Fokus Styles, que fecharia o drawer de baixo.
            const onClick = (event) => {
                if (!dialog.contains(event.target)) return;
                event.stopPropagation();
                if (confirmButton.contains(event.target)) dialog.close(confirmValue);
                else if (cancel.contains(event.target) || isBackdropClick(dialog, event)) dialog.close(cancelValue);
                else return;
                // A resposta sai já no clique, sem esperar o evento close, que o navegador
                // entrega numa tarefa seguinte: um pedido feito nesse intervalo (trocar de
                // página logo depois de "Continuar no lote") receberia a resposta antiga.
                finish({ restoreFocus: !suspended });
            };
            // Esc: o evento cancel chega antes de o navegador fechar o diálogo.
            const onCancel = () => {
                dialog.returnValue = cancelValue;
                queueMicrotask(() => finish({ restoreFocus: !suspended }));
            };

            const finish = ({ restoreFocus = true } = {}) => {
                if (settled) return;
                settled = true;
                const confirmed = dialog.returnValue === confirmValue;
                window.removeEventListener("click", onClick, true);
                dialog.removeEventListener("keydown", onKeydown);
                dialog.removeEventListener("close", onClose);
                dialog.removeEventListener("cancel", onCancel);
                if (dialog.open) dialog.close(cancelValue);
                dialog.remove();
                current = null;
                if (restoreFocus) returnTarget(focusContext)?.focus();
                resolve(confirmed);
            };
            const onClose = () => finish({ restoreFocus: !suspended });

            dialog.addEventListener("keydown", onKeydown);
            dialog.addEventListener("close", onClose);
            dialog.addEventListener("cancel", onCancel);
            window.addEventListener("click", onClick, true);
            document.body.append(dialog);
            current = {
                dialog,
                settle: () => finish({ restoreFocus: !suspended }),
                dismiss: () => {
                    dialog.returnValue = cancelValue;
                    finish({ restoreFocus: false });
                },
            };
            dialog.showModal();
            cancel.focus();
        });
    }

    // A guarda do bfcache deixa o <html> inerte e anuncia a suspensão: o diálogo
    // aberto responde "não" e sai, para não ficar inerte por cima da página restaurada.
    window.addEventListener("fokus:backoffice-suspend", () => {
        suspended = true;
        current?.dismiss();
    });
    window.addEventListener("fokus:backoffice-resume", () => {
        suspended = false;
    });

    window.BackofficeDialog = Object.freeze({
        confirm,
        isOpen: () => Boolean(current),
    });
})();
