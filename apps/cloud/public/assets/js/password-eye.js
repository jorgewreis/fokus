// Olho dentro do campo de senha: mostra ou oculta o texto sem perder a posição do cursor.
document.querySelectorAll("[data-password-eye]").forEach((button) => {
  const input = document.getElementById(button.getAttribute("aria-controls"));
  const show = (visible) => {
    const { selectionStart, selectionEnd } = input;
    input.type = visible ? "text" : "password";
    input.setSelectionRange(selectionStart, selectionEnd);
    const label = visible ? "Ocultar senha" : "Mostrar senha";
    button.setAttribute("aria-pressed", String(visible));
    button.setAttribute("aria-label", label);
    button.title = label;
  };
  // O campo mantém o foco no clique: no celular o teclado não fecha.
  ["pointerdown", "mousedown"].forEach((type) => button.addEventListener(type, (event) => event.preventDefault()));
  button.addEventListener("click", () => show(input.type === "password"));
  // A senha não segue à vista enquanto o acesso é conferido, nem quando o formulário é limpo.
  ["submit", "reset"].forEach((type) => input.form.addEventListener(type, () => show(false)));
});
