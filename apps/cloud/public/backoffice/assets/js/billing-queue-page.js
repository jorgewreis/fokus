import { _ as e, a as t, c as n, f as r, h as i, i as a, l as o, n as s, o as c, p as l, r as u, s as d, u as f, v as p } from "./react-shared-DvN3Hcqv.js";
import { t as m } from "./react-shared-IaQmzoIg.js";
// resources/js/backoffice/billing-queue/billing-queue.tsx
var h = e(), g = p(), _ = f(), v = [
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
], y = Object.fromEntries(v.map(({ id: e, label: t }) => [e, t]));
function b({ context: e }) {
	let t = v.filter(({ permission: t }) => e.permissions.has(t)), [n, i] = (0, g.useState)(() => {
		let e = new URLSearchParams(location.search);
		return {
			kind: t.find(({ id: t }) => t === e.get("tipo"))?.id ?? null,
			term: e.get("q")?.trim() ?? "",
			page: Math.max(1, Math.trunc(Number(e.get("page"))) || 1)
		};
	}), c = (0, g.useRef)(null), { kind: l, term: f, page: p } = n, h = new URLSearchParams({
		...l && { kind: l },
		...f && { q: f }
	}), { data: y, error: b, loading: T, retry: E } = s(e, `/backoffice/billing/queue?${new URLSearchParams([...h, ["page", String(p)]])}`, "Não foi possível carregar a fila."), D = (e) => {
		let t = {
			...n,
			page: 1,
			...e
		}, r = new URLSearchParams({
			...t.kind && { tipo: t.kind },
			...t.term && { q: t.term },
			...t.page > 1 && { page: String(t.page) }
		});
		history.replaceState(history.state, "", `${location.pathname}${r.size ? `?${r}` : ""}`), i(t);
	}, O = (e) => {
		e.preventDefault(), D({ term: c.current?.value.trim() ?? "" });
	}, k = () => {
		c.current && (c.current.value = ""), c.current?.focus(), D({
			kind: null,
			term: ""
		});
	}, A = window.BackofficeCommands.find("nova-assinatura"), j = (e) => {
		A && o(e) && (e.preventDefault(), window.BackofficeCommands.run(A));
	}, M = Object.values(y?.counts ?? {}).reduce((e, t) => e + t, 0);
	return /* @__PURE__ */ (0, _.jsxs)(_.Fragment, { children: [
		/* @__PURE__ */ (0, _.jsxs)("header", {
			className: "fs-page-layout backoffice-list-header",
			children: [/* @__PURE__ */ (0, _.jsxs)("div", {
				className: "fs-page-header-display",
				children: [
					/* @__PURE__ */ (0, _.jsx)("span", { children: "Cobrança" }),
					/* @__PURE__ */ (0, _.jsx)("h1", {
						id: "billing-queue-title",
						children: "Fila de trabalho"
					}),
					/* @__PURE__ */ (0, _.jsx)("p", { children: "O que está atrasado, pendente ou divergente, em uma só fila." })
				]
			}), /* @__PURE__ */ (0, _.jsxs)("div", {
				className: "billing-queue-actions",
				children: [/* @__PURE__ */ (0, _.jsxs)("a", {
					className: "fs-btn fs-btn-outline-primary",
					href: `/api/backoffice/billing/queue/export${h.size ? `?${h}` : ""}`,
					download: !0,
					children: [/* @__PURE__ */ (0, _.jsx)("img", {
						src: "/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png",
						alt: ""
					}), "Exportar"]
				}), A && /* @__PURE__ */ (0, _.jsxs)("a", {
					className: "fs-btn fs-btn-primary",
					href: A.href,
					onClick: j,
					children: [/* @__PURE__ */ (0, _.jsx)("img", {
						src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
						alt: ""
					}), A.label]
				})]
			})]
		}),
		/* @__PURE__ */ (0, _.jsx)("div", {
			className: "billing-queue-tabs",
			dangerouslySetInnerHTML: { __html: e.areaTabs }
		}),
		y && /* @__PURE__ */ (0, _.jsx)(S, { summary: y.summary }),
		/* @__PURE__ */ (0, _.jsxs)(d, {
			id: "billing-queue-list",
			title: y ? `${r(y.meta.total, "item", "itens")} na fila` : "Itens na fila",
			subtitle: "Do mais urgente ao menos urgente.",
			children: [/* @__PURE__ */ (0, _.jsxs)("form", {
				className: "fs-filter-form backoffice-list-toolbar",
				role: "search",
				"aria-label": "Filtrar a fila",
				onSubmit: O,
				children: [
					t.length > 1 && /* @__PURE__ */ (0, _.jsxs)("div", {
						className: "billing-queue-kinds",
						role: "group",
						"aria-label": "Tipo de item",
						children: [/* @__PURE__ */ (0, _.jsx)(C, {
							label: "Tudo",
							total: y ? M : null,
							pressed: l === null,
							onClick: () => D({ kind: null })
						}), t.map(({ id: e, label: t }) => /* @__PURE__ */ (0, _.jsx)(C, {
							label: t[0],
							total: y?.counts[e] ?? null,
							pressed: l === e,
							onClick: () => D({ kind: e })
						}, e))]
					}),
					/* @__PURE__ */ (0, _.jsxs)("label", {
						className: "fs-form-label backoffice-list-field backoffice-list-field--search",
						htmlFor: "billing-queue-search",
						children: [/* @__PURE__ */ (0, _.jsx)("span", { children: "Empresa" }), /* @__PURE__ */ (0, _.jsxs)("span", {
							className: "fs-input-group fs-input-group-subtle",
							children: [/* @__PURE__ */ (0, _.jsx)("span", {
								className: "fs-input-group-text",
								"aria-hidden": "true",
								children: /* @__PURE__ */ (0, _.jsx)("img", {
									className: "fs-input-group-icon",
									src: "/backoffice/assets/icons/Search-Bar--Streamline-Ultimate.png",
									alt: ""
								})
							}), /* @__PURE__ */ (0, _.jsx)("input", {
								ref: c,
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
					/* @__PURE__ */ (0, _.jsxs)("div", {
						className: "backoffice-list-toolbar__actions",
						children: [/* @__PURE__ */ (0, _.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "submit",
							children: "Filtrar"
						}), (l || f) && /* @__PURE__ */ (0, _.jsx)("button", {
							className: "fs-btn backoffice-btn-ghost",
							type: "button",
							onClick: k,
							children: "Limpar filtros"
						})]
					})
				]
			}), b ? /* @__PURE__ */ (0, _.jsx)(a, {
				message: b,
				onRetry: E
			}) : y ? y.data.length === 0 ? /* @__PURE__ */ (0, _.jsx)(u, { children: x(t.length > 0, !!(l || f)) }) : /* @__PURE__ */ (0, _.jsxs)(_.Fragment, { children: [/* @__PURE__ */ (0, _.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": T,
				children: /* @__PURE__ */ (0, _.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "billing-queue-list",
					children: [/* @__PURE__ */ (0, _.jsx)("thead", { children: /* @__PURE__ */ (0, _.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, _.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Empresa"
						}),
						/* @__PURE__ */ (0, _.jsx)("th", {
							scope: "col",
							children: "O que houve"
						}),
						/* @__PURE__ */ (0, _.jsx)("th", {
							scope: "col",
							children: "Data"
						}),
						/* @__PURE__ */ (0, _.jsx)("th", {
							className: "backoffice-col--number",
							scope: "col",
							children: "Valor"
						}),
						/* @__PURE__ */ (0, _.jsx)("th", {
							scope: "col",
							children: "Efeito no Law"
						}),
						/* @__PURE__ */ (0, _.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, _.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, _.jsx)("tbody", { children: y.data.map((t) => /* @__PURE__ */ (0, _.jsx)(w, {
						context: e,
						item: t
					}, `${t.kind}:${t.id}`)) })]
				})
			}), /* @__PURE__ */ (0, _.jsxs)("div", {
				className: "backoffice-list-panel__footer",
				children: [/* @__PURE__ */ (0, _.jsx)("span", { children: r(y.meta.total, "item", "itens") }), /* @__PURE__ */ (0, _.jsx)(m, {
					label: "Paginação da fila",
					meta: y.meta,
					loading: T,
					onPage: (e) => D({ page: e })
				})]
			})] }) : /* @__PURE__ */ (0, _.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			})]
		})
	] });
}
var x = (e, t) => e ? t ? "Nenhum item encontrado com estes filtros." : "Nada atrasado, pendente ou divergente." : "O seu perfil não consulta assinaturas, reembolsos nem divergências, que formam a fila.";
function S({ summary: { overdue: e, upcoming: n, refunds: a, divergences: o } }) {
	return !e && !n && !a && o === null ? null : /* @__PURE__ */ (0, _.jsxs)("dl", {
		className: "backoffice-metrics",
		children: [
			e && /* @__PURE__ */ (0, _.jsx)(t, {
				label: "Em atraso",
				value: i(e.amount),
				note: r(e.count, "assinatura", "assinaturas")
			}),
			n && /* @__PURE__ */ (0, _.jsx)(t, {
				label: "A receber em 7 dias",
				value: i(n.amount),
				note: r(n.count, "renovação", "renovações")
			}),
			a && /* @__PURE__ */ (0, _.jsx)(t, {
				label: "Reembolsos a decidir",
				value: i(a.amount),
				note: r(a.count, "pedido", "pedidos")
			}),
			o !== null && /* @__PURE__ */ (0, _.jsx)(t, {
				label: "Divergências",
				value: o.toLocaleString("pt-BR"),
				note: "entre o Cloud e o Mercado Pago"
			})
		]
	});
}
function C({ label: e, total: t, pressed: n, onClick: r }) {
	return /* @__PURE__ */ (0, _.jsxs)("button", {
		className: "billing-queue-kind",
		type: "button",
		"aria-pressed": n,
		onClick: r,
		children: [e, t !== null && /* @__PURE__ */ (0, _.jsx)("span", { children: t.toLocaleString("pt-BR") })]
	});
}
function w({ context: e, item: t }) {
	let { law: r } = t, a = [t.product_name, t.plan_name].filter(Boolean).join(", ");
	return /* @__PURE__ */ (0, _.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, _.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Empresa",
			children: [/* @__PURE__ */ (0, _.jsx)("strong", { children: t.company_name }), a && /* @__PURE__ */ (0, _.jsx)("small", { children: a })]
		}),
		/* @__PURE__ */ (0, _.jsx)("td", {
			"data-label": "O que houve",
			children: /* @__PURE__ */ (0, _.jsxs)("div", {
				className: "billing-queue-event",
				children: [/* @__PURE__ */ (0, _.jsx)(n, {
					value: t.kind,
					labels: y
				}), /* @__PURE__ */ (0, _.jsxs)("div", { children: [/* @__PURE__ */ (0, _.jsx)("strong", { children: t.title }), t.note && /* @__PURE__ */ (0, _.jsx)("small", { children: t.note })] })]
			})
		}),
		/* @__PURE__ */ (0, _.jsx)("td", {
			"data-label": "Data",
			children: t.at ? l(t.at) : "Não informada"
		}),
		/* @__PURE__ */ (0, _.jsx)("td", {
			className: "backoffice-col--number",
			"data-label": "Valor",
			children: t.amount === null ? "Não informado" : i(t.amount)
		}),
		/* @__PURE__ */ (0, _.jsx)("td", {
			"data-label": "Efeito no Law",
			children: r ? /* @__PURE__ */ (0, _.jsxs)("div", { children: [/* @__PURE__ */ (0, _.jsx)("strong", { children: r.effect }), /* @__PURE__ */ (0, _.jsx)("small", { children: T(r) })] }) : "Nenhum"
		}),
		/* @__PURE__ */ (0, _.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações",
			children: /* @__PURE__ */ (0, _.jsx)(E, {
				context: e,
				item: t
			})
		})
	] });
}
var T = ({ until: e, units: t }) => {
	let n = t ? r(t, "unidade", "unidades") : null;
	return e ? `Até ${l(e)}, ${n ? `em ${n}` : "nenhuma unidade ligada"}` : n ? `Em ${n}` : "Nenhuma unidade ligada";
};
function E({ context: e, item: t }) {
	let n = encodeURIComponent(t.id), r = t.kind === "reembolso" ? {
		page: "refunds",
		href: "/backoffice/reembolsos",
		search: `?id=${n}`,
		text: "Abrir reembolso"
	} : t.kind === "divergencia" ? {
		page: "reconciliation",
		href: "/backoffice/conciliacao",
		search: `?id=${n}`,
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
	return /* @__PURE__ */ (0, _.jsxs)(c, {
		className: "billing-queue-open",
		context: e,
		page: r.page,
		href: r.href,
		search: r.search,
		children: [r.text, /* @__PURE__ */ (0, _.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" de ", t.company_name]
		})]
	});
}
// resources/js/backoffice/billing-queue/index.tsx
function D(e, t) {
	let n = e.querySelector("[data-billing-queue]");
	if (!n) throw Error("A fila de trabalho não encontrou o seu contêiner.");
	let r = (0, h.createRoot)(n);
	return r.render(/* @__PURE__ */ (0, _.jsx)(b, { context: t })), () => r.unmount();
}
export { D as mount };
