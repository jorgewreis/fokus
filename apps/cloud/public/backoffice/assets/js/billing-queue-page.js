import { C as e, _ as t, a as n, b as r, c as i, d as a, f as o, g as s, i as c, l, n as u, o as d, p as f, s as p, u as m, w as h } from "./react-shared-BWFN48VQ.js";
import { t as g } from "./react-shared-Ch0mWasS.js";
import { t as _ } from "./react-shared-DdE0tX5E.js";
// resources/js/backoffice/billing-queue/billing-queue.tsx
var v = e(), y = h(), b = f(), x = [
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
], S = Object.fromEntries(x.map(({ id: e, label: t }) => [e, t]));
function C({ context: e }) {
	let t = x.filter(({ permission: t }) => e.permissions.has(t)), [r, i] = (0, y.useState)(() => {
		let e = new URLSearchParams(location.search);
		return {
			kind: t.find(({ id: t }) => t === e.get("tipo"))?.id ?? null,
			term: e.get("q")?.trim() ?? "",
			page: Math.max(1, Math.trunc(Number(e.get("page"))) || 1)
		};
	}), a = (0, y.useRef)(null), { kind: l, term: f, page: h } = r, g = new URLSearchParams({
		...l && { kind: l },
		...f && { q: f }
	}), { data: v, error: S, loading: C, retry: D } = u(e, `/backoffice/billing/queue?${new URLSearchParams([...g, ["page", String(h)]])}`, "Não foi possível carregar a fila."), O = (e) => {
		let t = {
			...r,
			page: 1,
			...e
		}, n = new URLSearchParams({
			...t.kind && { tipo: t.kind },
			...t.term && { q: t.term },
			...t.page > 1 && { page: String(t.page) }
		});
		history.replaceState(history.state, "", `${location.pathname}${n.size ? `?${n}` : ""}`), i(t);
	}, k = (e) => {
		e.preventDefault(), O({ term: a.current?.value.trim() ?? "" });
	}, A = () => {
		a.current && (a.current.value = ""), a.current?.focus(), O({
			kind: null,
			term: ""
		});
	}, j = window.BackofficeCommands.find("nova-assinatura"), M = (e) => {
		j && o(e) && (e.preventDefault(), window.BackofficeCommands.run(j));
	}, N = Object.values(v?.counts ?? {}).reduce((e, t) => e + t, 0);
	return /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [
		/* @__PURE__ */ (0, b.jsxs)(c, {
			context: e,
			area: "Cobrança",
			title: "Fila de trabalho",
			description: "O que está atrasado, pendente ou divergente, em uma só fila.",
			children: [/* @__PURE__ */ (0, b.jsxs)("a", {
				className: "fs-btn fs-btn-outline-primary",
				href: `/api/backoffice/billing/queue/export${g.size ? `?${g}` : ""}`,
				download: !0,
				children: [/* @__PURE__ */ (0, b.jsx)("img", {
					src: "/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png",
					alt: ""
				}), "Exportar"]
			}), j && /* @__PURE__ */ (0, b.jsxs)("a", {
				className: "fs-btn fs-btn-primary",
				href: j.href,
				onClick: M,
				children: [/* @__PURE__ */ (0, b.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), j.label]
			})]
		}),
		v && /* @__PURE__ */ (0, b.jsx)(T, { summary: v.summary }),
		/* @__PURE__ */ (0, b.jsxs)(m, {
			id: "billing-queue-list",
			title: v ? `${s(v.meta.total, "item", "itens")} na fila` : "Itens na fila",
			subtitle: "Do mais urgente ao menos urgente.",
			children: [/* @__PURE__ */ (0, b.jsxs)("form", {
				className: "fs-filter-form backoffice-list-toolbar",
				role: "search",
				"aria-label": "Filtrar a fila",
				onSubmit: k,
				children: [
					t.length > 1 && /* @__PURE__ */ (0, b.jsxs)("div", {
						className: "backoffice-filters",
						role: "group",
						"aria-label": "Tipo de item",
						children: [/* @__PURE__ */ (0, b.jsx)(d, {
							label: "Tudo",
							total: v ? N : null,
							pressed: l === null,
							onClick: () => O({ kind: null })
						}), t.map(({ id: e, label: t }) => /* @__PURE__ */ (0, b.jsx)(d, {
							label: t[0],
							total: v?.counts[e] ?? null,
							pressed: l === e,
							onClick: () => O({ kind: e })
						}, e))]
					}),
					/* @__PURE__ */ (0, b.jsxs)("label", {
						className: "fs-form-label backoffice-list-field backoffice-list-field--search",
						htmlFor: "billing-queue-search",
						children: [/* @__PURE__ */ (0, b.jsx)("span", { children: "Empresa" }), /* @__PURE__ */ (0, b.jsxs)("span", {
							className: "fs-input-group fs-input-group-subtle",
							children: [/* @__PURE__ */ (0, b.jsx)("span", {
								className: "fs-input-group-text",
								"aria-hidden": "true",
								children: /* @__PURE__ */ (0, b.jsx)("img", {
									className: "fs-input-group-icon",
									src: "/backoffice/assets/icons/Search-Bar--Streamline-Ultimate.png",
									alt: ""
								})
							}), /* @__PURE__ */ (0, b.jsx)("input", {
								ref: a,
								className: "fs-form-control",
								id: "billing-queue-search",
								type: "search",
								placeholder: "Nome da empresa",
								maxLength: 150,
								autoComplete: "off",
								defaultValue: f
							})]
						})]
					}),
					/* @__PURE__ */ (0, b.jsxs)("div", {
						className: "backoffice-list-toolbar__actions",
						children: [/* @__PURE__ */ (0, b.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "submit",
							children: "Filtrar"
						}), (l || f) && /* @__PURE__ */ (0, b.jsx)("button", {
							className: "fs-btn backoffice-btn-ghost",
							type: "button",
							onClick: A,
							children: "Limpar filtros"
						})]
					})
				]
			}), S ? /* @__PURE__ */ (0, b.jsx)(p, {
				message: S,
				onRetry: D
			}) : v ? v.data.length === 0 ? /* @__PURE__ */ (0, b.jsx)(n, { children: w(t.length > 0, !!(l || f)) }) : /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [/* @__PURE__ */ (0, b.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": C,
				children: /* @__PURE__ */ (0, b.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "billing-queue-list",
					children: [/* @__PURE__ */ (0, b.jsx)("thead", { children: /* @__PURE__ */ (0, b.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, b.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Empresa"
						}),
						/* @__PURE__ */ (0, b.jsx)("th", {
							scope: "col",
							children: "O que houve"
						}),
						/* @__PURE__ */ (0, b.jsx)("th", {
							scope: "col",
							children: "Data"
						}),
						/* @__PURE__ */ (0, b.jsx)("th", {
							className: "backoffice-col--number",
							scope: "col",
							children: "Valor"
						}),
						/* @__PURE__ */ (0, b.jsx)("th", {
							scope: "col",
							children: "Efeito no Law"
						}),
						/* @__PURE__ */ (0, b.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, b.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, b.jsx)("tbody", { children: v.data.map((t) => /* @__PURE__ */ (0, b.jsx)(E, {
						context: e,
						item: t
					}, `${t.kind}:${t.id}`)) })]
				})
			}), /* @__PURE__ */ (0, b.jsxs)("div", {
				className: "backoffice-list-panel__footer",
				children: [/* @__PURE__ */ (0, b.jsx)("span", { children: s(v.meta.total, "item", "itens") }), /* @__PURE__ */ (0, b.jsx)(_, {
					label: "Paginação da fila",
					meta: v.meta,
					loading: C,
					onPage: (e) => O({ page: e })
				})]
			})] }) : /* @__PURE__ */ (0, b.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			})]
		})
	] });
}
var w = (e, t) => e ? t ? "Nenhum item encontrado com estes filtros." : "Nada atrasado, pendente ou divergente." : "O seu perfil não consulta assinaturas, reembolsos nem divergências, que formam a fila.";
function T({ summary: { overdue: e, upcoming: t, refunds: n, divergences: a } }) {
	return !e && !t && !n && a === null ? null : /* @__PURE__ */ (0, b.jsxs)("dl", {
		className: "backoffice-metrics",
		children: [
			e && /* @__PURE__ */ (0, b.jsx)(i, {
				label: "Em atraso",
				value: r(e.amount),
				note: s(e.count, "assinatura", "assinaturas")
			}),
			t && /* @__PURE__ */ (0, b.jsx)(i, {
				label: "A receber em 7 dias",
				value: r(t.amount),
				note: s(t.count, "renovação", "renovações")
			}),
			n && /* @__PURE__ */ (0, b.jsx)(i, {
				label: "Reembolsos a decidir",
				value: r(n.amount),
				note: s(n.count, "pedido", "pedidos")
			}),
			a !== null && /* @__PURE__ */ (0, b.jsx)(i, {
				label: "Divergências",
				value: a.toLocaleString("pt-BR"),
				note: "entre o Cloud e o Mercado Pago"
			})
		]
	});
}
function E({ context: e, item: n }) {
	let { law: i } = n, o = [n.product_name, n.plan_name].filter(Boolean).join(", ");
	return /* @__PURE__ */ (0, b.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, b.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Empresa",
			children: [/* @__PURE__ */ (0, b.jsx)("strong", { children: n.company_name }), o && /* @__PURE__ */ (0, b.jsx)("small", { children: o })]
		}),
		/* @__PURE__ */ (0, b.jsx)("td", {
			"data-label": "O que houve",
			children: /* @__PURE__ */ (0, b.jsxs)("div", {
				className: "billing-queue-event",
				children: [/* @__PURE__ */ (0, b.jsx)(a, {
					value: n.kind,
					labels: S
				}), /* @__PURE__ */ (0, b.jsxs)("div", { children: [/* @__PURE__ */ (0, b.jsx)("strong", { children: n.title }), n.note && /* @__PURE__ */ (0, b.jsx)("small", { children: n.note })] })]
			})
		}),
		/* @__PURE__ */ (0, b.jsx)("td", {
			"data-label": "Data",
			children: n.at ? t(n.at) : "Não informada"
		}),
		/* @__PURE__ */ (0, b.jsx)("td", {
			className: "backoffice-col--number",
			"data-label": "Valor",
			children: n.amount === null ? "Não informado" : r(n.amount)
		}),
		/* @__PURE__ */ (0, b.jsx)("td", {
			"data-label": "Efeito no Law",
			children: i ? /* @__PURE__ */ (0, b.jsxs)("div", { children: [/* @__PURE__ */ (0, b.jsx)("strong", { children: i.effect }), /* @__PURE__ */ (0, b.jsx)("small", { children: D(i) })] }) : "Nenhum"
		}),
		/* @__PURE__ */ (0, b.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações",
			children: /* @__PURE__ */ (0, b.jsx)(O, {
				context: e,
				item: n
			})
		})
	] });
}
var D = ({ until: e, units: n }) => {
	let r = n ? s(n, "unidade", "unidades") : null;
	return e ? `Até ${t(e)}, ${r ? `em ${r}` : "nenhuma unidade ligada"}` : r ? `Em ${r}` : "Nenhuma unidade ligada";
};
function O({ context: e, item: t }) {
	let n = g(e, t.kind, t.id, {
		id: t.company_id,
		name: t.company_name
	});
	return /* @__PURE__ */ (0, b.jsxs)(l, {
		className: "backoffice-link",
		context: e,
		page: n.page,
		href: n.href,
		search: n.search,
		children: [n.text, /* @__PURE__ */ (0, b.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" de ", t.company_name]
		})]
	});
}
// resources/js/backoffice/billing-queue/index.tsx
function k(e, t) {
	let n = e.querySelector("[data-billing-queue]");
	if (!n) throw Error("A fila de trabalho não encontrou o seu contêiner.");
	let r = (0, v.createRoot)(n);
	return r.render(/* @__PURE__ */ (0, b.jsx)(C, { context: t })), () => r.unmount();
}
export { k as mount };
