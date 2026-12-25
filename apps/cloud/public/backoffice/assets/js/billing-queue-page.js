import { a as e, b as t, c as n, d as r, f as i, h as a, i as o, l as s, m as c, n as l, o as u, s as d, u as f, v as p, x as m } from "./react-shared-ARggOLlB.js";
import { t as h } from "./react-shared-BgJHWQ7D.js";
// resources/js/backoffice/billing-queue/billing-queue.tsx
var g = t(), _ = m(), v = i(), y = [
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
], b = Object.fromEntries(y.map(({ id: e, label: t }) => [e, t]));
function x({ context: t }) {
	let n = y.filter(({ permission: e }) => t.permissions.has(e)), [i, a] = (0, _.useState)(() => {
		let e = new URLSearchParams(location.search);
		return {
			kind: n.find(({ id: t }) => t === e.get("tipo"))?.id ?? null,
			term: e.get("q")?.trim() ?? "",
			page: Math.max(1, Math.trunc(Number(e.get("page"))) || 1)
		};
	}), d = (0, _.useRef)(null), { kind: f, term: p, page: m } = i, g = new URLSearchParams({
		...f && { kind: f },
		...p && { q: p }
	}), { data: b, error: x, loading: E, retry: D } = l(t, `/backoffice/billing/queue?${new URLSearchParams([...g, ["page", String(m)]])}`, "Não foi possível carregar a fila."), O = (e) => {
		let t = {
			...i,
			page: 1,
			...e
		}, n = new URLSearchParams({
			...t.kind && { tipo: t.kind },
			...t.term && { q: t.term },
			...t.page > 1 && { page: String(t.page) }
		});
		history.replaceState(history.state, "", `${location.pathname}${n.size ? `?${n}` : ""}`), a(t);
	}, k = (e) => {
		e.preventDefault(), O({ term: d.current?.value.trim() ?? "" });
	}, A = () => {
		d.current && (d.current.value = ""), d.current?.focus(), O({
			kind: null,
			term: ""
		});
	}, j = window.BackofficeCommands.find("nova-assinatura"), M = (e) => {
		j && r(e) && (e.preventDefault(), window.BackofficeCommands.run(j));
	}, N = Object.values(b?.counts ?? {}).reduce((e, t) => e + t, 0);
	return /* @__PURE__ */ (0, v.jsxs)(v.Fragment, { children: [
		/* @__PURE__ */ (0, v.jsxs)(o, {
			context: t,
			area: "Cobrança",
			title: "Fila de trabalho",
			description: "O que está atrasado, pendente ou divergente, em uma só fila.",
			children: [/* @__PURE__ */ (0, v.jsxs)("a", {
				className: "fs-btn fs-btn-outline-primary",
				href: `/api/backoffice/billing/queue/export${g.size ? `?${g}` : ""}`,
				download: !0,
				children: [/* @__PURE__ */ (0, v.jsx)("img", {
					src: "/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png",
					alt: ""
				}), "Exportar"]
			}), j && /* @__PURE__ */ (0, v.jsxs)("a", {
				className: "fs-btn fs-btn-primary",
				href: j.href,
				onClick: M,
				children: [/* @__PURE__ */ (0, v.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), j.label]
			})]
		}),
		b && /* @__PURE__ */ (0, v.jsx)(C, { summary: b.summary }),
		/* @__PURE__ */ (0, v.jsxs)(s, {
			id: "billing-queue-list",
			title: b ? `${c(b.meta.total, "item", "itens")} na fila` : "Itens na fila",
			subtitle: "Do mais urgente ao menos urgente.",
			children: [/* @__PURE__ */ (0, v.jsxs)("form", {
				className: "fs-filter-form backoffice-list-toolbar",
				role: "search",
				"aria-label": "Filtrar a fila",
				onSubmit: k,
				children: [
					n.length > 1 && /* @__PURE__ */ (0, v.jsxs)("div", {
						className: "billing-queue-kinds",
						role: "group",
						"aria-label": "Tipo de item",
						children: [/* @__PURE__ */ (0, v.jsx)(w, {
							label: "Tudo",
							total: b ? N : null,
							pressed: f === null,
							onClick: () => O({ kind: null })
						}), n.map(({ id: e, label: t }) => /* @__PURE__ */ (0, v.jsx)(w, {
							label: t[0],
							total: b?.counts[e] ?? null,
							pressed: f === e,
							onClick: () => O({ kind: e })
						}, e))]
					}),
					/* @__PURE__ */ (0, v.jsxs)("label", {
						className: "fs-form-label backoffice-list-field backoffice-list-field--search",
						htmlFor: "billing-queue-search",
						children: [/* @__PURE__ */ (0, v.jsx)("span", { children: "Empresa" }), /* @__PURE__ */ (0, v.jsxs)("span", {
							className: "fs-input-group fs-input-group-subtle",
							children: [/* @__PURE__ */ (0, v.jsx)("span", {
								className: "fs-input-group-text",
								"aria-hidden": "true",
								children: /* @__PURE__ */ (0, v.jsx)("img", {
									className: "fs-input-group-icon",
									src: "/backoffice/assets/icons/Search-Bar--Streamline-Ultimate.png",
									alt: ""
								})
							}), /* @__PURE__ */ (0, v.jsx)("input", {
								ref: d,
								className: "fs-form-control",
								id: "billing-queue-search",
								type: "search",
								placeholder: "Nome da empresa",
								maxLength: 150,
								autoComplete: "off",
								defaultValue: p
							})]
						})]
					}),
					/* @__PURE__ */ (0, v.jsxs)("div", {
						className: "backoffice-list-toolbar__actions",
						children: [/* @__PURE__ */ (0, v.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "submit",
							children: "Filtrar"
						}), (f || p) && /* @__PURE__ */ (0, v.jsx)("button", {
							className: "fs-btn backoffice-btn-ghost",
							type: "button",
							onClick: A,
							children: "Limpar filtros"
						})]
					})
				]
			}), x ? /* @__PURE__ */ (0, v.jsx)(u, {
				message: x,
				onRetry: D
			}) : b ? b.data.length === 0 ? /* @__PURE__ */ (0, v.jsx)(e, { children: S(n.length > 0, !!(f || p)) }) : /* @__PURE__ */ (0, v.jsxs)(v.Fragment, { children: [/* @__PURE__ */ (0, v.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": E,
				children: /* @__PURE__ */ (0, v.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "billing-queue-list",
					children: [/* @__PURE__ */ (0, v.jsx)("thead", { children: /* @__PURE__ */ (0, v.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, v.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Empresa"
						}),
						/* @__PURE__ */ (0, v.jsx)("th", {
							scope: "col",
							children: "O que houve"
						}),
						/* @__PURE__ */ (0, v.jsx)("th", {
							scope: "col",
							children: "Data"
						}),
						/* @__PURE__ */ (0, v.jsx)("th", {
							className: "backoffice-col--number",
							scope: "col",
							children: "Valor"
						}),
						/* @__PURE__ */ (0, v.jsx)("th", {
							scope: "col",
							children: "Efeito no Law"
						}),
						/* @__PURE__ */ (0, v.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, v.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, v.jsx)("tbody", { children: b.data.map((e) => /* @__PURE__ */ (0, v.jsx)(T, {
						context: t,
						item: e
					}, `${e.kind}:${e.id}`)) })]
				})
			}), /* @__PURE__ */ (0, v.jsxs)("div", {
				className: "backoffice-list-panel__footer",
				children: [/* @__PURE__ */ (0, v.jsx)("span", { children: c(b.meta.total, "item", "itens") }), /* @__PURE__ */ (0, v.jsx)(h, {
					label: "Paginação da fila",
					meta: b.meta,
					loading: E,
					onPage: (e) => O({ page: e })
				})]
			})] }) : /* @__PURE__ */ (0, v.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			})]
		})
	] });
}
var S = (e, t) => e ? t ? "Nenhum item encontrado com estes filtros." : "Nada atrasado, pendente ou divergente." : "O seu perfil não consulta assinaturas, reembolsos nem divergências, que formam a fila.";
function C({ summary: { overdue: e, upcoming: t, refunds: n, divergences: r } }) {
	return !e && !t && !n && r === null ? null : /* @__PURE__ */ (0, v.jsxs)("dl", {
		className: "backoffice-metrics",
		children: [
			e && /* @__PURE__ */ (0, v.jsx)(d, {
				label: "Em atraso",
				value: p(e.amount),
				note: c(e.count, "assinatura", "assinaturas")
			}),
			t && /* @__PURE__ */ (0, v.jsx)(d, {
				label: "A receber em 7 dias",
				value: p(t.amount),
				note: c(t.count, "renovação", "renovações")
			}),
			n && /* @__PURE__ */ (0, v.jsx)(d, {
				label: "Reembolsos a decidir",
				value: p(n.amount),
				note: c(n.count, "pedido", "pedidos")
			}),
			r !== null && /* @__PURE__ */ (0, v.jsx)(d, {
				label: "Divergências",
				value: r.toLocaleString("pt-BR"),
				note: "entre o Cloud e o Mercado Pago"
			})
		]
	});
}
function w({ label: e, total: t, pressed: n, onClick: r }) {
	return /* @__PURE__ */ (0, v.jsxs)("button", {
		className: "billing-queue-kind",
		type: "button",
		"aria-pressed": n,
		onClick: r,
		children: [e, t !== null && /* @__PURE__ */ (0, v.jsx)("span", { children: t.toLocaleString("pt-BR") })]
	});
}
function T({ context: e, item: t }) {
	let { law: n } = t, r = [t.product_name, t.plan_name].filter(Boolean).join(", ");
	return /* @__PURE__ */ (0, v.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, v.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Empresa",
			children: [/* @__PURE__ */ (0, v.jsx)("strong", { children: t.company_name }), r && /* @__PURE__ */ (0, v.jsx)("small", { children: r })]
		}),
		/* @__PURE__ */ (0, v.jsx)("td", {
			"data-label": "O que houve",
			children: /* @__PURE__ */ (0, v.jsxs)("div", {
				className: "billing-queue-event",
				children: [/* @__PURE__ */ (0, v.jsx)(f, {
					value: t.kind,
					labels: b
				}), /* @__PURE__ */ (0, v.jsxs)("div", { children: [/* @__PURE__ */ (0, v.jsx)("strong", { children: t.title }), t.note && /* @__PURE__ */ (0, v.jsx)("small", { children: t.note })] })]
			})
		}),
		/* @__PURE__ */ (0, v.jsx)("td", {
			"data-label": "Data",
			children: t.at ? a(t.at) : "Não informada"
		}),
		/* @__PURE__ */ (0, v.jsx)("td", {
			className: "backoffice-col--number",
			"data-label": "Valor",
			children: t.amount === null ? "Não informado" : p(t.amount)
		}),
		/* @__PURE__ */ (0, v.jsx)("td", {
			"data-label": "Efeito no Law",
			children: n ? /* @__PURE__ */ (0, v.jsxs)("div", { children: [/* @__PURE__ */ (0, v.jsx)("strong", { children: n.effect }), /* @__PURE__ */ (0, v.jsx)("small", { children: E(n) })] }) : "Nenhum"
		}),
		/* @__PURE__ */ (0, v.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações",
			children: /* @__PURE__ */ (0, v.jsx)(D, {
				context: e,
				item: t
			})
		})
	] });
}
var E = ({ until: e, units: t }) => {
	let n = t ? c(t, "unidade", "unidades") : null;
	return e ? `Até ${a(e)}, ${n ? `em ${n}` : "nenhuma unidade ligada"}` : n ? `Em ${n}` : "Nenhuma unidade ligada";
};
function D({ context: e, item: t }) {
	let r = encodeURIComponent(t.id), i = t.kind === "reembolso" ? {
		page: "refunds",
		href: "/backoffice/reembolsos",
		search: `?id=${r}`,
		text: "Abrir reembolso"
	} : t.kind === "divergencia" ? {
		page: "reconciliation",
		href: "/backoffice/conciliacao",
		search: `?id=${r}`,
		text: "Analisar divergência"
	} : e.permissions.has("platform.companies.view") ? {
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(t.company_id)}&aba=contrato`,
		text: "Abrir contrato"
	} : {
		page: "subscriptions",
		href: "/backoffice/assinaturas",
		search: `?q=${encodeURIComponent(t.company_name)}`,
		text: "Abrir contrato"
	};
	return /* @__PURE__ */ (0, v.jsxs)(n, {
		className: "billing-queue-open",
		context: e,
		page: i.page,
		href: i.href,
		search: i.search,
		children: [i.text, /* @__PURE__ */ (0, v.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" de ", t.company_name]
		})]
	});
}
// resources/js/backoffice/billing-queue/index.tsx
function O(e, t) {
	let n = e.querySelector("[data-billing-queue]");
	if (!n) throw Error("A fila de trabalho não encontrou o seu contêiner.");
	let r = (0, g.createRoot)(n);
	return r.render(/* @__PURE__ */ (0, v.jsx)(x, { context: t })), () => r.unmount();
}
export { O as mount };
