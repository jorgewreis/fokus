const form = document.querySelector("#activation");
const message = document.querySelector("#message");
const token = new URLSearchParams(location.search).get("token");
const notify = (text, tone) => { window.FokusToast?.show(text, tone); message.hidden = true; };
form.addEventListener("submit", async (event) => { event.preventDefault(); if (!FokusForm.validate(form)) return; FokusForm.setLoading(form, true); try { const data = await FokusApi.request("/backoffice/auth/activate-invitation", { method: "POST", body: { ...Object.fromEntries(new FormData(form)), token } }); notify(data.mfa_required ? "Senha criada. Falta o código do autenticador." : data.message, "success"); setTimeout(() => location.replace(`/?acesso=administrativo${data.mfa_required ? "&etapa=codigo" : ""}`), 1200); } catch (error) { notify(error.message || "Nao foi possivel ativar a conta.", "danger"); } finally { FokusForm.setLoading(form, false); } });
