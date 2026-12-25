import { C as e, S as t, a as n, b as r, c as i, d as a, g as o, i as s, l as c, m as l, n as u, o as d, p as f, s as p, u as m, w as h } from "./react-shared-BWFN48VQ.js";
import { t as g } from "./react-shared-Ch0mWasS.js";
// resources/js/backoffice/today/today.tsx
var _ = e(), v = h(), y = f(), b = [
	{
		id: "cobranca",
		label: "Cobrança",
		list: {
			page: "billing-queue",
			href: "/backoffice/cobranca",
			text: "Ver a fila de cobrança",
			permission: "platform.payments.view"
		}
	},
	{
		id: "law",
		label: "Law",
		list: {
			page: "health",
			href: "/backoffice/saude",
			text: "Ver a situação dos envios",
			permission: "platform.audit.view_all"
		}
	},
	{
		id: "acessos",
		label: "Acessos",
		list: {
			page: "team-support",
			href: "/backoffice/suporte",
			text: "Ver o suporte",
			permission: "platform.companies.manage"
		}
	}
], x = () => (/* @__PURE__ */ new Date()).toLocaleDateString("pt-BR", {
	timeZone: "America/Bahia",
	weekday: "long",
	day: "numeric",
	month: "long"
});
function S({ context: e }) {
	let { data: t, error: n, loading: r, retry: i } = u(e, "/backoffice/dashboard", "Não foi possível carregar os assuntos do dia.");
	return /* @__PURE__ */ (0, y.jsxs)(y.Fragment, { children: [/* @__PURE__ */ (0, y.jsx)(s, {
		context: e,
		area: x(),
		title: "Hoje",
		description: t ? E(t.decisions) : "O que espera uma decisão e os números do dia."
	}), n ? /* @__PURE__ */ (0, y.jsx)(p, {
		message: n,
		onRetry: i
	}) : t ? /* @__PURE__ */ (0, y.jsxs)(y.Fragment, { children: [
		/* @__PURE__ */ (0, y.jsx)(D, { metrics: t.metrics }),
		/* @__PURE__ */ (0, y.jsx)(k, {
			context: e,
			decisions: t.decisions
		}),
		/* @__PURE__ */ (0, y.jsxs)("div", {
			className: "backoffice-columns today-columns",
			children: [/* @__PURE__ */ (0, y.jsx)(I, {
				context: e,
				upcoming: t.upcoming
			}), t.services && /* @__PURE__ */ (0, y.jsx)(R, {
				context: e,
				services: t.services
			})]
		})
	] }) : /* @__PURE__ */ (0, y.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: r ? "Carregando…" : ""
	})] });
}
var C = [
	"Nenhum",
	"Um",
	"Dois",
	"Três",
	"Quatro",
	"Cinco",
	"Seis",
	"Sete",
	"Oito",
	"Nove",
	"Dez"
], w = (e) => C[e] ?? e.toLocaleString("pt-BR"), T = (e) => Object.values(e).reduce((e, t) => e + t, 0);
function E({ counts: e, overdue: t }) {
	let n = T(e);
	return Object.keys(e).length === 0 ? "Os números do dia." : n === 0 ? "Nada espera uma decisão sua agora." : n === 1 ? `Um assunto espera uma decisão sua.${t ? " Já passou do prazo." : ""}` : `${w(n)} assuntos esperam uma decisão sua. ${w(t)} ${t === 0 ? "passou" : t === 1 ? "já passou" : "já passaram"} do prazo.`;
}
function D({ metrics: e }) {
	let { overdue: t, units: n } = e;
	return /* @__PURE__ */ (0, y.jsxs)("dl", {
		className: "backoffice-metrics",
		children: [
			/* @__PURE__ */ (0, y.jsx)(i, {
				label: "Receita recorrente",
				value: r(e.mrr),
				note: e.mrr_new > 0 ? `${r(e.mrr_new)} de assinaturas novas neste mês` : "Nenhuma assinatura nova neste mês"
			}),
			/* @__PURE__ */ (0, y.jsx)(i, {
				label: "Assinaturas ativas",
				value: e.active_subscriptions.toLocaleString("pt-BR"),
				note: e.new_subscriptions > 0 ? `${o(e.new_subscriptions, "nova", "novas")} neste mês` : "Nenhuma nova neste mês"
			}),
			t && /* @__PURE__ */ (0, y.jsx)(i, {
				label: "Em atraso",
				value: r(t.amount),
				note: o(t.count, "assinatura", "assinaturas")
			}),
			n && /* @__PURE__ */ (0, y.jsx)(i, {
				label: "Unidades ligadas ao Law",
				value: n.linked.toLocaleString("pt-BR"),
				note: O(n)
			})
		]
	});
}
var O = ({ total: e, stopped: t }) => e === 0 ? "Nenhuma cadastrada" : `de ${o(e, "cadastrada", "cadastradas")}; ${t === 0 ? "nenhuma parada" : o(t, "parada", "paradas")}`;
function k({ context: e, decisions: { counts: t, items: r } }) {
	let i = b.filter(({ id: e }) => t[e] !== void 0), [a, o] = (0, v.useState)(() => i.find(({ id: e }) => e === new URLSearchParams(location.search).get("area"))?.id ?? null);
	if (i.length === 0) return null;
	let s = (e) => {
		history.replaceState(history.state, "", `${location.pathname}${e ? `?area=${e}` : ""}`), o(e);
	}, l = r.filter((e) => !a || e.area === a), u = i.filter(({ id: e }) => (!a || e === a) && r.filter((t) => t.area === e).length < (t[e] ?? 0));
	return /* @__PURE__ */ (0, y.jsxs)(m, {
		id: "today-decisions",
		title: "Precisa de decisão",
		children: [
			i.length > 1 && /* @__PURE__ */ (0, y.jsxs)("div", {
				className: "backoffice-filters today-filters",
				role: "group",
				"aria-label": "Área",
				children: [/* @__PURE__ */ (0, y.jsx)(d, {
					label: "Tudo",
					total: T(t),
					pressed: a === null,
					onClick: () => s(null)
				}), i.map(({ id: e, label: n }) => /* @__PURE__ */ (0, y.jsx)(d, {
					label: n,
					total: t[e] ?? 0,
					pressed: a === e,
					onClick: () => s(e)
				}, e))]
			}),
			l.length === 0 ? /* @__PURE__ */ (0, y.jsx)(n, { children: a ? "Nenhum assunto pendente nesta área." : "Nenhum assunto pendente." }) : /* @__PURE__ */ (0, y.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				children: /* @__PURE__ */ (0, y.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "today-decisions",
					children: [/* @__PURE__ */ (0, y.jsx)("thead", { children: /* @__PURE__ */ (0, y.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, y.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Assunto"
						}),
						/* @__PURE__ */ (0, y.jsx)("th", {
							scope: "col",
							children: "Empresa"
						}),
						/* @__PURE__ */ (0, y.jsx)("th", {
							scope: "col",
							children: "Desde"
						}),
						/* @__PURE__ */ (0, y.jsx)("th", {
							scope: "col",
							children: "Prazo"
						}),
						/* @__PURE__ */ (0, y.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, y.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, y.jsx)("tbody", { children: l.map((t) => /* @__PURE__ */ (0, y.jsx)(A, {
						context: e,
						item: t
					}, `${t.kind}:${t.id}`)) })]
				})
			}),
			u.length > 0 && /* @__PURE__ */ (0, y.jsx)("div", {
				className: "backoffice-list-panel__footer today-footer",
				children: u.map(({ id: n, label: i, list: a }) => /* @__PURE__ */ (0, y.jsxs)("span", { children: [
					r.filter((e) => e.area === n).length,
					" de ",
					t[n]?.toLocaleString("pt-BR"),
					" em ",
					i,
					".",
					" ",
					e.permissions.has(a.permission) && /* @__PURE__ */ (0, y.jsx)(c, {
						className: "backoffice-link",
						context: e,
						page: a.page,
						href: a.href,
						children: a.text
					})
				] }, n))
			})
		]
	});
}
function A({ context: e, item: n }) {
	let { page: r, href: i, search: o, text: s } = P(e, n);
	return /* @__PURE__ */ (0, y.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, y.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Assunto",
			children: [/* @__PURE__ */ (0, y.jsx)("strong", { children: n.title }), /* @__PURE__ */ (0, y.jsx)("small", { children: j(n) })]
		}),
		/* @__PURE__ */ (0, y.jsx)("td", {
			"data-label": "Empresa",
			children: n.company.name
		}),
		/* @__PURE__ */ (0, y.jsx)("td", {
			"data-label": "Desde",
			children: n.since ? t(n.since) : "Sem registro"
		}),
		/* @__PURE__ */ (0, y.jsx)("td", {
			"data-label": "Prazo",
			children: n.overdue || n.due_at ? /* @__PURE__ */ (0, y.jsx)(a, {
				value: "prazo",
				labels: { prazo: N(n) }
			}) : "Sem prazo"
		}),
		/* @__PURE__ */ (0, y.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações",
			children: /* @__PURE__ */ (0, y.jsxs)(c, {
				className: "backoffice-link",
				context: e,
				page: r,
				href: i,
				search: o,
				children: [s, /* @__PURE__ */ (0, y.jsxs)("span", {
					className: "fs-u-visually-hidden",
					children: [" de ", n.company.name]
				})]
			})
		})
	] });
}
var j = ({ amount: e, note: t }) => e === null ? t : [r(e), t && t.charAt(0).toLowerCase() + t.slice(1)].filter(Boolean).join(", "), M = (e) => Date.parse(e.toLocaleDateString("en-CA", { timeZone: "America/Bahia" }));
function N({ overdue: e, due_at: t }) {
	if (e || !t) return ["Vencido", "danger"];
	let n = Math.round((M(new Date(t)) - M(/* @__PURE__ */ new Date())) / 864e5);
	return n <= 0 ? ["Vence hoje", "warning"] : n === 1 ? ["Vence amanhã", "warning"] : [`Em ${n} dias`, "secondary"];
}
function P(e, { kind: t, id: n, company: r }) {
	return t === "unidade" ? {
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(r.id)}&aba=unidades&unidade=${encodeURIComponent(n)}`,
		text: "Ver unidade"
	} : t === "recuperacao" ? {
		page: "team-support",
		href: "/backoffice/suporte",
		text: "Avaliar pedido"
	} : t === "chamado" ? {
		page: "team-support",
		href: "/backoffice/suporte",
		search: `?chamado=${encodeURIComponent(n)}`,
		text: "Atender chamado"
	} : g(e, t, n, r);
}
var F = [
	{
		id: "renewals",
		label: "Renovações de assinatura",
		page: "subscriptions",
		href: "/backoffice/assinaturas"
	},
	{
		id: "vouchers",
		label: "Vouchers que expiram",
		page: "vouchers",
		href: "/backoffice/vouchers"
	},
	{
		id: "company_invitations",
		label: "Convites de empresas sem aceite",
		page: "users",
		href: "/backoffice/usuarios"
	},
	{
		id: "admin_invitations",
		label: "Convites de administradores sem aceite",
		page: "team-admins",
		href: "/backoffice/administradores"
	}
];
function I({ context: e, upcoming: t }) {
	let n = F.filter(({ id: e }) => t[e] !== null);
	return n.length === 0 ? null : /* @__PURE__ */ (0, y.jsx)(m, {
		id: "today-upcoming",
		title: "Vencem nos próximos 7 dias",
		children: /* @__PURE__ */ (0, y.jsx)("dl", {
			className: "backoffice-facts",
			children: n.map(({ id: n, label: r, page: i, href: a }) => /* @__PURE__ */ (0, y.jsxs)("div", { children: [/* @__PURE__ */ (0, y.jsx)("dt", { children: /* @__PURE__ */ (0, y.jsx)(c, {
				className: "backoffice-link",
				context: e,
				page: i,
				href: a,
				children: r
			}) }), /* @__PURE__ */ (0, y.jsx)("dd", { children: t[n]?.toLocaleString("pt-BR") })] }, n))
		})
	});
}
var L = {
	law: "Fokus Law",
	mercado_pago: "Mercado Pago",
	email: "E-mail",
	lead_uso: "Uso do Fokus Lead",
	rotinas: "Rotinas agendadas"
};
function R({ context: e, services: t }) {
	return /* @__PURE__ */ (0, y.jsx)(m, {
		id: "today-services",
		title: "Situação dos serviços",
		action: /* @__PURE__ */ (0, y.jsx)(c, {
			className: "backoffice-link",
			context: e,
			page: "health",
			href: "/backoffice/saude",
			children: "Ver saúde"
		}),
		children: /* @__PURE__ */ (0, y.jsx)("dl", {
			className: "backoffice-facts",
			children: t.map(({ code: e, state: t }) => /* @__PURE__ */ (0, y.jsxs)("div", { children: [/* @__PURE__ */ (0, y.jsx)("dt", { children: L[e] ?? e }), /* @__PURE__ */ (0, y.jsx)("dd", { children: /* @__PURE__ */ (0, y.jsx)(a, {
				value: t,
				labels: l
			}) })] }, e))
		})
	});
}
// resources/js/backoffice/today/index.tsx
function z(e, t) {
	let n = e.querySelector("[data-today]");
	if (!n) throw Error("A página Hoje não encontrou onde ser desenhada.");
	let r = (0, _.createRoot)(n);
	return r.render(/* @__PURE__ */ (0, y.jsx)(S, { context: t })), () => r.unmount();
}
export { z as mount };
