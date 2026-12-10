// Cadastro do autenticador (TOTP) no acesso administrativo: QR code, chave manual com cópia e link para o celular.
// O QR é desenhado no navegador com libs/qrcode-generator.js (MIT); a chave só existe nesta resposta de login.
(() => {
  const SVG = "http://www.w3.org/2000/svg";

  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => (key === "text" ? (node.textContent = value) : node.setAttribute(key, value)));
    children.forEach((child) => node.append(child));
    return node;
  };

  const qrSvg = (uri) => {
    const qr = window.qrcode(0, "M");
    qr.addData(uri);
    qr.make();
    const count = qr.getModuleCount();
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", `0 0 ${count} ${count}`);
    svg.setAttribute("shape-rendering", "crispEdges");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "QR code para cadastrar o autenticador");
    let d = "";
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
      }
    }
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", "#242723");
    svg.append(path);
    return svg;
  };

  const copyText = async (text) => {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        // cai no método antigo abaixo
      }
    }
    const area = el("textarea", { readonly: "", "aria-hidden": "true", style: "position:fixed;opacity:0" });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {
      ok = false;
    }
    area.remove();
    return ok;
  };

  const mount = (container, { secret, uri }) => {
    container.replaceChildren();
    const step = (number, label) => el("div", { class: "totp-step" }, [el("b", { text: number }), document.createTextNode(label)]);

    const tabQr = el("button", { type: "button", role: "tab", "aria-selected": "true", "aria-controls": "totp-panel-qr", id: "totp-tab-qr", text: "QR CODE" });
    const tabKey = el("button", { type: "button", role: "tab", "aria-selected": "false", "aria-controls": "totp-panel-key", id: "totp-tab-key", tabindex: "-1", text: "CHAVE MANUAL" });
    const tabs = el("div", { class: "totp-tabs", role: "tablist", "aria-label": "Forma de cadastro" }, [tabQr, tabKey]);

    const qrBox = el("div", { class: "totp-qr" });
    qrBox.append(qrSvg(uri));
    const mobile = el("a", { class: "totp-link", href: uri, text: "Estou no celular: abrir no aplicativo" });
    const panelQr = el("div", { class: "totp-panel", role: "tabpanel", id: "totp-panel-qr", "aria-labelledby": "totp-tab-qr" }, [
      qrBox,
      el("p", { class: "totp-hint" }, [document.createTextNode("Abra o aplicativo, toque em “adicionar conta” e aponte a câmera."), el("br"), mobile]),
    ]);

    const copyButton = el("button", { type: "button", class: "totp-copy", text: "COPIAR" });
    const live = el("span", { class: "totp-live", role: "status", "aria-live": "polite" });
    const panelKey = el("div", { class: "totp-panel", role: "tabpanel", id: "totp-panel-key", "aria-labelledby": "totp-tab-key", hidden: "" }, [
      el("p", { class: "totp-hint", text: "No aplicativo, escolha “inserir chave de configuração” e cole esta chave (tipo: baseado em tempo)." }),
      el("div", { class: "totp-key" }, [el("code", { text: secret.match(/.{1,4}/g).join(" ") }), copyButton]),
      live,
    ]);

    const select = (showKey) => {
      tabQr.setAttribute("aria-selected", String(!showKey));
      tabKey.setAttribute("aria-selected", String(showKey));
      tabQr.tabIndex = showKey ? -1 : 0;
      tabKey.tabIndex = showKey ? 0 : -1;
      panelQr.hidden = showKey;
      panelKey.hidden = !showKey;
    };
    tabQr.addEventListener("click", () => select(false));
    tabKey.addEventListener("click", () => select(true));
    tabs.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const showKey = event.key === "ArrowRight";
      select(showKey);
      (showKey ? tabKey : tabQr).focus();
    });

    let timer = null;
    copyButton.addEventListener("click", async () => {
      const ok = await copyText(secret);
      copyButton.textContent = ok ? "COPIADO" : "COPIE À MÃO";
      copyButton.classList.toggle("is-copied", ok);
      live.textContent = ok ? "Chave copiada." : "Não foi possível copiar; selecione a chave e copie manualmente.";
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        copyButton.textContent = "COPIAR";
        copyButton.classList.remove("is-copied");
        live.textContent = "";
      }, 2000);
    });

    container.append(step("1", "CADASTRE O AUTENTICADOR"), tabs, panelQr, panelKey, step("2", "DIGITE O CÓDIGO DE 6 DÍGITOS"));
    container.hidden = false;
  };

  const clear = (container) => {
    container.replaceChildren();
    container.hidden = true;
  };

  window.FokusTotpEnroll = { mount, clear };
})();
