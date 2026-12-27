import { T as e, _ as t, a as n, c as r, d as i, f as a, i as o, l as s, m as c, n as l, o as u, p as d, s as f, u as p, v as m, w as h, x as g } from "./react-shared-8uTN4gXr.js";
import { t as _ } from "./react-shared-Ch0mWasS.js";
import { t as v } from "./react-shared-DZ91j4MP.js";
// resources/js/backoffice/billing-queue/billing-queue.tsx
var y = h(), b = e(), x = c(), S = [
	{
		id: "atraso",
		label: ["Atraso", "danger"],
		permission: "platform.subscriptions.manage"
	},
	{
		id: "divergencia",
		label: ["Divergência", "warning"],
		permission: "platform.reconciliation.view"
	},
	{
		id: "reembolso",
		label: ["Reembolso", "info"],
		permission: "platform.refunds.request"
	},
	{
		id: "pendente",
		label: ["Pendente", "secondary"],
		permission: "platform.subscriptions.manage"
	}
], C = Object.fromEntries(S.map(({ id: e, label: t }) => [e, t]));
function w({ context: e }) {
	let a = S.filter(({ permission: t }) => e.permissions.has(t)), [s, c] = (0, b.useState)(() => {
		let e = new URLSearchParams(location.search);
		return {
			kind: a.find(({ id: t }) => t === e.get("tipo"))?.id ?? null,
			term: e.get("q")?.trim() ?? "",
			page: Math.max(1, Math.trunc(Number(e.get("page"))) || 1)
		};
	}), p = (0, b.useRef)(null), { kind: m, term: h, page: g } = s, _ = new URLSearchParams({
		...m && { kind: m },
		...h && { q: h }
	}), { data: y, error: C, loading: w, retry: O } = l(e, `/backoffice/billing/queue?${new URLSearchParams([..._, ["page", String(g)]])}`, "Não foi possível carregar a fila."), k = (e) => {
		let t = {
			...s,
			page: 1,
			...e
		}, n = new URLSearchParams({
			...t.kind && { tipo: t.kind },
			...t.term && { q: t.term },
			...t.page > 1 && { page: String(t.page) }
		});
		history.replaceState(history.state, "", `${location.pathname}${n.size ? `?${n}` : ""}`), c(t);
	}, A = (e) => {
		e.preventDefault(), k({ term: p.current?.value.trim() ?? "" });
	}, j = () => {
		p.current && (p.current.value = ""), p.current?.focus(), k({
			kind: null,
			term: ""
		});
	}, M = window.BackofficeCommands.find("nova-assinatura"), N = (e) => {
		M && d(e) && (e.preventDefault(), window.BackofficeCommands.run(M));
	}, P = Object.values(y?.counts ?? {}).reduce((e, t) => e + t, 0);
	return /* @__PURE__ */ (0, x.jsxs)(x.Fragment, { children: [
		/* @__PURE__ */ (0, x.jsxs)(o, {
			context: e,
			title: "Fila de trabalho",
			description: "O que está atrasado, pendente ou divergente, em uma só fila.",
			children: [/* @__PURE__ */ (0, x.jsxs)("a", {
				className: "fs-btn fs-btn-outline-primary",
				href: `/api/backoffice/billing/queue/export${_.size ? `?${_}` : ""}`,
				download: !0,
				children: [/* @__PURE__ */ (0, x.jsx)("img", {
					src: "/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png",
					alt: ""
				}), "Exportar"]
			}), M && /* @__PURE__ */ (0, x.jsxs)("a", {
				className: "fs-btn fs-btn-primary",
				href: M.href,
				onClick: N,
				children: [/* @__PURE__ */ (0, x.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), M.label]
			})]
		}),
		y && /* @__PURE__ */ (0, x.jsx)(E, { summary: y.summary }),
		/* @__PURE__ */ (0, x.jsxs)(i, {
			id: "billing-queue-list",
			title: y ? `${t(y.meta.total, "item", "itens")} na fila` : "Itens na fila",
			subtitle: "Do mais urgente ao menos urgente.",
			children: [
				/* @__PURE__ */ (0, x.jsx)(f, {
					id: "billing-queue-search",
					label: "Filtrar a fila",
					searchRef: p,
					onSubmit: A,
					onClear: j,
					filtered: !!(m || h),
					search: {
						label: "Empresa",
						placeholder: "Nome da empresa",
						maxLength: 150,
						value: h
					}
				}),
				a.length > 1 && /* @__PURE__ */ (0, x.jsxs)("div", {
					className: "backoffice-filters billing-queue-kinds",
					role: "group",
					"aria-label": "Tipo de item",
					children: [/* @__PURE__ */ (0, x.jsx)(u, {
						label: "Tudo",
						total: y ? P : null,
						pressed: m === null,
						onClick: () => k({ kind: null })
					}), a.map(({ id: e, label: t }) => /* @__PURE__ */ (0, x.jsx)(u, {
						label: t[0],
						total: y?.counts[e] ?? null,
						pressed: m === e,
						onClick: () => k({ kind: e })
					}, e))]
				}),
				C ? /* @__PURE__ */ (0, x.jsx)(r, {
					message: C,
					onRetry: O
				}) : y ? y.data.length === 0 ? /* @__PURE__ */ (0, x.jsx)(n, { children: T(a.length > 0, !!(m || h)) }) : /* @__PURE__ */ (0, x.jsxs)(x.Fragment, { children: [/* @__PURE__ */ (0, x.jsx)("div", {
					className: "fs-table-responsive backoffice-data-table",
					"aria-busy": w,
					children: /* @__PURE__ */ (0, x.jsxs)("table", {
						className: "fs-table fs-table-records fs-table-hover",
						"aria-labelledby": "billing-queue-list",
						children: [/* @__PURE__ */ (0, x.jsx)("thead", { children: /* @__PURE__ */ (0, x.jsxs)("tr", { children: [
							/* @__PURE__ */ (0, x.jsx)("th", {
								className: "backoffice-col--primary",
								scope: "col",
								children: "Empresa"
							}),
							/* @__PURE__ */ (0, x.jsx)("th", {
								scope: "col",
								children: "O que houve"
							}),
							/* @__PURE__ */ (0, x.jsx)("th", {
								scope: "col",
								children: "Data"
							}),
							/* @__PURE__ */ (0, x.jsx)("th", {
								className: "backoffice-col--number",
								scope: "col",
								children: "Valor"
							}),
							/* @__PURE__ */ (0, x.jsx)("th", {
								scope: "col",
								children: "Efeito no Law"
							}),
							/* @__PURE__ */ (0, x.jsx)("th", {
								className: "backoffice-col--action",
								scope: "col",
								children: /* @__PURE__ */ (0, x.jsx)("span", {
									className: "fs-u-visually-hidden",
									children: "Ações"
								})
							})
						] }) }), /* @__PURE__ */ (0, x.jsx)("tbody", { children: y.data.map((t) => /* @__PURE__ */ (0, x.jsx)(D, {
							context: e,
							item: t
						}, `${t.kind}:${t.id}`)) })]
					})
				}), /* @__PURE__ */ (0, x.jsxs)("div", {
					className: "backoffice-list-panel__footer",
					children: [/* @__PURE__ */ (0, x.jsx)("span", { children: t(y.meta.total, "item", "itens") }), /* @__PURE__ */ (0, x.jsx)(v, {
						label: "Paginação da fila",
						meta: y.meta,
						loading: w,
						onPage: (e) => k({ page: e })
					})]
				})] }) : /* @__PURE__ */ (0, x.jsx)("p", {
					className: "backoffice-list-note",
					role: "status",
					children: "Carregando…"
				})
			]
		})
	] });
}
var T = (e, t) => e ? t ? "Nenhum item encontrado com estes filtros." : "Nada atrasado, pendente ou divergente." : "O seu perfil não consulta assinaturas, reembolsos nem divergências, que formam a fila.";
function E({ summary: { overdue: e, upcoming: n, refunds: r, divergences: i } }) {
	return !e && !n && !r && i === null ? null : /* @__PURE__ */ (0, x.jsxs)("dl", {
		className: "backoffice-metrics",
		children: [
			e && /* @__PURE__ */ (0, x.jsx)(s, {
				label: "Em atraso",
				value: g(e.amount),
				note: t(e.count, "assinatura", "assinaturas")
			}),
			n && /* @__PURE__ */ (0, x.jsx)(s, {
				label: "A receber em 7 dias",
				value: g(n.amount),
				note: t(n.count, "renovação", "renovações")
			}),
			r && /* @__PURE__ */ (0, x.jsx)(s, {
				label: "Reembolsos a decidir",
				value: g(r.amount),
				note: t(r.count, "pedido", "pedidos")
			}),
			i !== null && /* @__PURE__ */ (0, x.jsx)(s, {
				label: "Divergências",
				value: i.toLocaleString("pt-BR"),
				note: "entre o Cloud e o Mercado Pago"
			})
		]
	});
}
function D({ context: e, item: t }) {
	let { law: n } = t, r = [t.product_name, t.plan_name].filter(Boolean).join(", ");
	return /* @__PURE__ */ (0, x.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, x.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Empresa",
			children: [/* @__PURE__ */ (0, x.jsx)("strong", { children: t.company_name }), r && /* @__PURE__ */ (0, x.jsx)("small", { children: r })]
		}),
		/* @__PURE__ */ (0, x.jsx)("td", {
			"data-label": "O que houve",
			children: /* @__PURE__ */ (0, x.jsxs)("div", {
				className: "billing-queue-event",
				children: [/* @__PURE__ */ (0, x.jsx)(a, {
					value: t.kind,
					labels: C
				}), /* @__PURE__ */ (0, x.jsxs)("div", { children: [/* @__PURE__ */ (0, x.jsx)("strong", { children: t.title }), t.note && /* @__PURE__ */ (0, x.jsx)("small", { children: t.note })] })]
			})
		}),
		/* @__PURE__ */ (0, x.jsx)("td", {
			"data-label": "Data",
			children: t.at ? m(t.at) : "Não informada"
		}),
		/* @__PURE__ */ (0, x.jsx)("td", {
			className: "backoffice-col--number",
			"data-label": "Valor",
			children: t.amount === null ? "Não informado" : g(t.amount)
		}),
		/* @__PURE__ */ (0, x.jsx)("td", {
			"data-label": "Efeito no Law",
			children: n ? /* @__PURE__ */ (0, x.jsxs)("div", { children: [/* @__PURE__ */ (0, x.jsx)("strong", { children: n.effect }), /* @__PURE__ */ (0, x.jsx)("small", { children: O(n) })] }) : "Nenhum"
		}),
		/* @__PURE__ */ (0, x.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações",
			children: /* @__PURE__ */ (0, x.jsx)(k, {
				context: e,
				item: t
			})
		})
	] });
}
var O = ({ until: e, units: n }) => {
	let r = n ? t(n, "unidade", "unidades") : null;
	return e ? `Até ${m(e)}, ${r ? `em ${r}` : "nenhuma unidade ligada"}` : r ? `Em ${r}` : "Nenhuma unidade ligada";
};
function k({ context: e, item: t }) {
	let n = _(e, t.kind, t.id, {
		id: t.company_id,
		name: t.company_name
	});
	return /* @__PURE__ */ (0, x.jsxs)(p, {
		className: "backoffice-link",
		context: e,
		page: n.page,
		href: n.href,
		search: n.search,
		children: [n.text, /* @__PURE__ */ (0, x.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" de ", t.company_name]
		})]
	});
}
// resources/js/backoffice/billing-queue/index.tsx
function A(e, t) {
	let n = e.querySelector("[data-billing-queue]");
	if (!n) throw Error("A fila de trabalho não encontrou o seu contêiner.");
	let r = (0, y.createRoot)(n);
	return r.render(/* @__PURE__ */ (0, x.jsx)(w, { context: t })), () => r.unmount();
}
export { A as mount };
