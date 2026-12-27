import { T as e, t } from "./react-shared-8uTN4gXr.js";
// resources/js/backoffice/shared/use-action.ts
var n = e(), r = !1;
function i(e, i, a = "a situação da conta") {
	let [o, s] = (0, n.useState)(!1), [c, l] = (0, n.useState)(null);
	return {
		busy: o,
		notice: c,
		run: async (n, { method: o = "POST", body: c, done: u, onDone: d }) => {
			if (r) return l({
				tone: "danger",
				text: "Há uma alteração em andamento. Aguarde o resultado antes de enviar outra."
			}), !1;
			r = !0, s(!0), l(null);
			try {
				let t = await e.api.request(n, {
					method: o,
					body: c
				});
				return !e.signal.aborted && (l(typeof u == "function" ? u(t) : {
					tone: "success",
					text: t.message ?? u
				}), d?.(t), i(), !0);
			} catch (n) {
				if (e.signal.aborted) return !1;
				let r = n.status, o = r && r < 500 && r !== 408;
				return l({
					tone: "danger",
					text: o ? t(n, "O servidor recusou a alteração.") : `Não houve confirmação do servidor. Antes de tentar de novo, confira ${a}.`
				}), o || i(), !1;
			} finally {
				r = !1, e.signal.aborted || s(!1);
			}
		},
		clear: () => l(null)
	};
}
export { i as t };
