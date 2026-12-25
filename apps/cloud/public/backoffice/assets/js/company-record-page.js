import { C as e, _ as t, a as n, b as r, c as i, d as a, g as o, h as s, l as c, n as l, p as u, s as d, t as f, u as p, w as m, x as h, y as g } from "./react-shared-BWFN48VQ.js";
import { t as _ } from "./react-shared-DdE0tX5E.js";
// resources/js/backoffice/company-record/format.ts
var v = m(), y = e(), b = {
	ativa: ["Ativa", "success"],
	suspensa: ["Suspensa", "warning"],
	pendente: ["Pendente", "info"],
	encerrando: ["Em encerramento", "warning"],
	encerrada: ["Encerrada", "secondary"]
}, x = {
	ativa: ["Ativa", "success"],
	aguardando_pagamento: ["Aguardando pagamento", "info"],
	pendente: ["Pendente", "info"],
	inadimplente: ["Inadimplente", "danger"],
	suspensa: ["Suspensa", "warning"],
	cancelamento_agendado: ["Cancelamento agendado", "warning"],
	encerrada: ["Encerrada", "secondary"]
}, S = {
	aguardando_pagamento: ["Aguardando pagamento", "info"],
	aprovado: ["Pago", "success"],
	recusado: ["Recusado", "danger"],
	cancelado: ["Cancelado", "secondary"],
	estornado: ["Estornado", "secondary"],
	em_disputa: ["Em disputa", "warning"]
}, C = {
	aplicada: ["Aplicada", "success"],
	agendada: ["Agendada", "info"],
	falhou: ["Falhou", "danger"],
	aguardando_pagamento: ["Aguardando pagamento", "info"],
	aguardando_confirmacao: ["Aguardando confirmação", "warning"],
	cancelada: ["Cancelada", "secondary"]
}, w = {
	ativo: ["Ativo", "success"],
	pendente: ["Convite pendente", "info"],
	suspenso: ["Suspenso", "warning"],
	removido: ["Removido", "secondary"]
}, T = {
	monthly: "Mensal",
	annual: "Anual"
}, E = {
	atualizada: ["Atualizada", "success"],
	desatualizada: ["Desatualizada", "danger"],
	sem_envio: ["Aguardando o primeiro envio", "info"],
	sem_vinculo: ["Sem ligação", "secondary"]
}, D = {
	recebido: ["Recebido", "success"],
	aguardando: ["Aguardando envio", "warning"],
	a_retirar: ["Sai no próximo envio", "warning"]
}, O = {
	active: "Contratado",
	suspended: "Suspenso",
	expired: "Encerrado"
}, k = {
	cadastro: "Empresa cadastrada",
	convite: "Convite enviado",
	pagamento: "Pagamento",
	upgrade: "Mudança para plano maior",
	downgrade: "Mudança para plano menor",
	suspensao: "Suspensão",
	reativacao: "Reativação",
	cancelamento: "Cancelamento",
	cancelamento_imediato: "Cancelamento imediato",
	renovacao: "Renovação",
	override: "Ajuste manual de valor"
}, A = (e) => k[e] ?? h(e), j = {
	aceito: "Aceito",
	pendente: "Aguardando aceite",
	vencido: "O prazo venceu sem aceite"
}, M = ({ type: e, status: t, amount: n }) => {
	if (e === "cadastro") return null;
	if (e === "convite") return j[t] ?? h(t);
	let i = e === "pagamento" ? S[t]?.[0] ?? h(t) : h(t);
	return n === null ? i : `${i}, ${r(n)}`;
}, N = ({ kind: e, status: t, reason: n, http_status: r }) => {
	let i = e === "resumo" ? "Plano e módulos" : "Acesso de uma pessoa";
	return t === "aceito" ? {
		subject: i,
		result: "Aceito pelo Law"
	} : {
		subject: i,
		result: n === "sem_resposta" ? "O Law não respondeu" : `O Law recusou o envio${r ? ` (${r})` : ""}`
	};
}, P = {
	"backoffice.company_created": "Empresa cadastrada",
	"backoffice.company_updated": "Cadastro da empresa alterado",
	"backoffice.company_status_changed": "Situação da empresa alterada",
	"backoffice.company_viewed": "Ficha da empresa aberta",
	"backoffice.company_people_viewed": "Pessoas da empresa consultadas",
	"backoffice.external_user_invited": "Pessoa convidada",
	"backoffice.law_unit_linked": "Unidade ligada ao Law",
	"backoffice.law_unit_resent": "Dados da unidade reenviados ao Law",
	"backoffice.payment_viewed": "Pagamento consultado",
	"backoffice.refund_requested": "Reembolso solicitado",
	"backoffice.refund_viewed": "Reembolso consultado",
	"backoffice.reconciliation_detail_viewed": "Conciliação consultada",
	"backoffice.subscription_viewed": "Assinatura consultada",
	"backoffice.subscription_checkout_created": "Cobrança assistida criada",
	"backoffice.subscription_change_cancelled": "Mudança de contrato cancelada",
	"backoffice.subscription_free_voucher_activated": "Voucher gratuito ativado",
	"backoffice.subscription_public_name_updated": "Nome público da assinatura alterado",
	"backoffice.support_access_started": "Acesso de suporte iniciado",
	"backoffice.support_access_ended": "Acesso de suporte encerrado",
	"billing.payment_status_updated": "Situação do pagamento atualizada",
	"billing.payment_refunded": "Pagamento reembolsado",
	"billing.payment_reconciled": "Pagamento conciliado",
	"billing.reconciliation_alert_opened": "Alerta de conciliação aberto",
	"billing.refund_approved": "Reembolso aprovado",
	"billing.refund_refused": "Reembolso recusado",
	"billing.refund_executed": "Reembolso executado",
	"billing.subscription_status_updated": "Situação da assinatura atualizada",
	"billing.subscription_reconciled": "Assinatura conciliada",
	"billing.subscription_suspended_for_delinquency": "Assinatura suspensa por inadimplência",
	"billing.subscription_trial_expired": "Período de teste encerrado",
	subscription_change_applied: "Mudança de contrato aplicada"
}, F = (e) => P[e] ?? h(e.replace(/^[a-z]+\./, "")), I = {
	gateway: "Mercado Pago",
	system: "Rotina do sistema",
	customer: "Pessoa da empresa"
}, L = ({ actor_name: e, actor_type: t }) => e ?? I[t] ?? "Não identificado", R = u();
function z({ context: e, id: t, title: r, subtitle: i, action: a, query: s, columns: c, row: u, empty: f, noun: m }) {
	let [h, g] = (0, v.useState)({
		query: s,
		page: 1
	}), y = h.query === s ? h.page : 1, { data: b, error: x, loading: S, retry: C } = l(e, `${s}&page=${y}`, "Não foi possível carregar esta lista.");
	return /* @__PURE__ */ (0, R.jsx)(p, {
		id: t,
		title: r,
		subtitle: i,
		action: a,
		children: x ? /* @__PURE__ */ (0, R.jsx)(d, {
			message: x,
			onRetry: C
		}) : b ? b.data.length === 0 ? /* @__PURE__ */ (0, R.jsx)(n, { children: f }) : /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [/* @__PURE__ */ (0, R.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": S,
			children: /* @__PURE__ */ (0, R.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": t,
				children: [/* @__PURE__ */ (0, R.jsx)("thead", { children: /* @__PURE__ */ (0, R.jsx)("tr", { children: c.map(({ label: e, className: t }) => /* @__PURE__ */ (0, R.jsx)("th", {
					className: t,
					scope: "col",
					children: e
				}, e)) }) }), /* @__PURE__ */ (0, R.jsx)("tbody", { children: b.data.map((e) => /* @__PURE__ */ (0, R.jsx)("tr", { children: u(e) }, e.id)) })]
			})
		}), /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, R.jsx)("span", { children: o(b.meta.total, ...m) }), /* @__PURE__ */ (0, R.jsx)(_, {
				label: `Paginação: ${r}`,
				meta: b.meta,
				loading: S,
				onPage: (e) => g({
					query: s,
					page: e
				})
			})]
		})] }) : /* @__PURE__ */ (0, R.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/company-record/audit-tab.tsx
var B = [
	{
		label: "O que foi feito",
		className: "backoffice-col--primary"
	},
	{ label: "Quem fez" },
	{ label: "Quando" }
];
function V({ context: e, companyId: t }) {
	let [n, r] = (0, v.useState)(!1);
	return /* @__PURE__ */ (0, R.jsx)(z, {
		context: e,
		id: "company-record-audit",
		title: "Auditoria da empresa",
		subtitle: "Mudanças feitas pela equipe, pelo sistema e pelo meio de pagamento.",
		action: /* @__PURE__ */ (0, R.jsxs)("label", {
			className: "fs-check",
			children: [/* @__PURE__ */ (0, R.jsx)("input", {
				className: "fs-check-input",
				type: "checkbox",
				checked: n,
				onChange: (e) => r(e.target.checked)
			}), /* @__PURE__ */ (0, R.jsx)("span", {
				className: "fs-check-label",
				children: "Mostrar consultas"
			})]
		}),
		query: `/backoffice/companies/${encodeURIComponent(t)}/audit?views=${+!!n}`,
		columns: B,
		empty: "Nenhuma mudança registrada para esta empresa.",
		noun: ["registro", "registros"],
		row: (e) => /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
			/* @__PURE__ */ (0, R.jsx)("th", {
				className: "backoffice-col--primary",
				scope: "row",
				"data-label": "O que foi feito",
				children: F(e.action)
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Quem fez",
				children: L(e)
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Quando",
				children: /* @__PURE__ */ (0, R.jsx)("time", {
					dateTime: e.created_at,
					children: g(e.created_at)
				})
			})
		] })
	});
}
// resources/js/backoffice/company-record/contract-tab.tsx
function H({ context: e, subscription: i }) {
	let { data: o, error: s, retry: c } = l(e, `/backoffice/subscriptions/${encodeURIComponent(i.id)}`, "Não foi possível carregar este contrato.");
	if (s) return /* @__PURE__ */ (0, R.jsx)(d, {
		message: s,
		onRetry: c
	});
	if (!o) return /* @__PURE__ */ (0, R.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: "Carregando…"
	});
	let u = (o.base_monthly_amount ?? 0) - (o.monthly_amount ?? 0), f = [
		["Plano", o.plan_name ?? "Plano sem nome"],
		["Ciclo", T[o.billing_cycle ?? ""] ?? "Não informado"],
		["Mensalidade", o.monthly_amount === null ? "Não informada" : r(o.monthly_amount)],
		["Desconto", o.monthly_amount !== null && u > 0 ? `${r(u)} por mês` : "Nenhum"],
		["Período atual", o.current_period_starts_at && o.current_period_ends_at ? `${t(o.current_period_starts_at)} a ${t(o.current_period_ends_at)}` : "Não informado"],
		...o.cancel_at ? [["Encerra em", t(o.cancel_at)]] : []
	];
	return /* @__PURE__ */ (0, R.jsxs)("div", {
		className: "company-record-contract",
		children: [
			/* @__PURE__ */ (0, R.jsx)("dl", {
				className: "backoffice-facts",
				children: f.map(([e, t]) => /* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: e }), /* @__PURE__ */ (0, R.jsx)("dd", { children: t })] }, e))
			}),
			/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("h3", { children: "Itens contratados" }), o.items.length === 0 ? /* @__PURE__ */ (0, R.jsx)(n, { children: "Nenhum item informado." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
				className: "backoffice-entries",
				children: o.items.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsx)("div", { children: /* @__PURE__ */ (0, R.jsx)("strong", { children: e.name }) }), /* @__PURE__ */ (0, R.jsxs)("span", { children: [
					e.quantity,
					" × ",
					r(e.unit_price)
				] })] }, e.id))
			})] }),
			/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("h3", { children: "Mudanças do contrato" }), o.history.length === 0 ? /* @__PURE__ */ (0, R.jsx)(n, { children: "Nenhuma mudança registrada." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
				className: "backoffice-entries",
				children: o.history.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: A(e.type) }), /* @__PURE__ */ (0, R.jsxs)("span", { children: [g(e.created_at), e.reason && `, ${e.reason}`] })] }), /* @__PURE__ */ (0, R.jsx)(a, {
					value: e.status,
					labels: C
				})] }, e.id))
			})] })
		]
	});
}
function U({ context: e, record: t }) {
	let { subscriptions: r, company: i } = t;
	if (r.length === 0) return /* @__PURE__ */ (0, R.jsx)(p, {
		id: "backoffice-entries",
		title: "Contratos",
		children: /* @__PURE__ */ (0, R.jsx)(n, { children: "Esta empresa ainda não tem assinatura." })
	});
	let o = `?${new URLSearchParams({ q: i.legal_name })}`;
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [r.map((t) => /* @__PURE__ */ (0, R.jsx)(p, {
		id: `company-record-contract-${t.id}`,
		title: t.product_name,
		action: /* @__PURE__ */ (0, R.jsx)(a, {
			value: t.status,
			labels: x
		}),
		children: /* @__PURE__ */ (0, R.jsx)(H, {
			context: e,
			subscription: t
		})
	}, t.id)), /* @__PURE__ */ (0, R.jsx)(c, {
		context: e,
		page: "subscriptions",
		href: "/backoffice/assinaturas",
		search: o,
		className: "fs-btn fs-btn-outline-primary company-record-more",
		children: "Abrir em Assinaturas"
	})] });
}
// resources/js/backoffice/company-record/payments-tab.tsx
var W = [
	{
		label: "Cobrança",
		className: "backoffice-col--primary"
	},
	{
		label: "Status",
		className: "backoffice-col--status"
	},
	{
		label: "Valor",
		className: "backoffice-col--number"
	},
	{ label: "Período" },
	{ label: "Pago em" }
];
function G({ context: e, companyId: n }) {
	return /* @__PURE__ */ (0, R.jsx)(z, {
		context: e,
		id: "company-record-payments",
		title: "Pagamentos",
		subtitle: "Todas as cobranças da empresa, da mais recente à mais antiga.",
		query: `/backoffice/payments?company_id=${encodeURIComponent(n)}&per_page=20`,
		columns: W,
		empty: "Nenhuma cobrança registrada para esta empresa.",
		noun: ["cobrança", "cobranças"],
		row: (e) => /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
			/* @__PURE__ */ (0, R.jsx)("th", {
				className: "backoffice-col--primary",
				scope: "row",
				"data-label": "Cobrança",
				children: g(e.created_at)
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				className: "backoffice-col--status",
				"data-label": "Status",
				children: /* @__PURE__ */ (0, R.jsx)(a, {
					value: e.status,
					labels: S
				})
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				className: "backoffice-col--number",
				"data-label": "Valor",
				children: r(e.amount)
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Período",
				children: e.billing_period_starts_at && e.billing_period_ends_at ? `${t(e.billing_period_starts_at)} a ${t(e.billing_period_ends_at)}` : "Não informado"
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Pago em",
				children: e.paid_at ? g(e.paid_at) : "Ainda não pago"
			})
		] })
	});
}
// resources/js/backoffice/company-record/people-tab.tsx
var K = [
	{
		label: "Pessoa",
		className: "backoffice-col--primary"
	},
	{
		label: "Situação",
		className: "backoffice-col--status"
	},
	{ label: "Perfil na empresa" },
	{ label: "Unidades no Law" }
], q = {
	aceito: "O Law recebeu este acesso",
	falhou: "O Law não recebeu este acesso"
};
function J({ unit: e }) {
	return /* @__PURE__ */ (0, R.jsxs)("li", {
		"data-status": e.delivery ?? void 0,
		children: [
			/* @__PURE__ */ (0, R.jsx)("strong", { children: e.name }),
			/* @__PURE__ */ (0, R.jsxs)("span", { children: [
				e.role,
				e.valid_until && `, até ${s(e.valid_until.slice(0, 10))}`,
				e.status !== "ativo" && `, ${h(e.status).toLowerCase()}`
			] }),
			/* @__PURE__ */ (0, R.jsx)("span", {
				className: "company-record-delivery",
				children: e.delivery ? q[e.delivery] : "Sem envio registrado"
			})
		]
	});
}
function Y({ context: e, companyId: t }) {
	return /* @__PURE__ */ (0, R.jsx)(z, {
		context: e,
		id: "company-record-people",
		title: "Pessoas da empresa",
		subtitle: "Quem tem vínculo, em quais unidades atua e se o Law já recebeu cada acesso. Os perfis internos do Law são editados pela própria unidade.",
		query: `/backoffice/companies/${encodeURIComponent(t)}/people?per_page=20`,
		columns: K,
		empty: "Nenhuma pessoa vinculada a esta empresa.",
		noun: ["pessoa", "pessoas"],
		row: (e) => /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
			/* @__PURE__ */ (0, R.jsxs)("th", {
				className: "backoffice-col--primary",
				scope: "row",
				"data-label": "Pessoa",
				children: [e.name, /* @__PURE__ */ (0, R.jsx)("small", { children: e.email })]
			}),
			/* @__PURE__ */ (0, R.jsxs)("td", {
				className: "backoffice-col--status",
				"data-label": "Situação",
				children: [/* @__PURE__ */ (0, R.jsx)(a, {
					value: e.status,
					labels: w
				}), e.invitation_expires_at && /* @__PURE__ */ (0, R.jsxs)("small", { children: [
					new Date(e.invitation_expires_at) < /* @__PURE__ */ new Date() ? "Venceu em" : "Vence em",
					" ",
					g(e.invitation_expires_at)
				] })]
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Perfil na empresa",
				children: e.role
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Unidades no Law",
				children: e.units.length === 0 ? "Sem unidade" : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "company-record-units",
					children: e.units.map((e) => /* @__PURE__ */ (0, R.jsx)(J, { unit: e }, e.id))
				})
			})
		] })
	});
}
// resources/js/backoffice/company-record/summary-tab.tsx
function X({ context: e, record: l, onOpenUnit: u, onOpenPayments: d }) {
	let { company: f, law: m, subscriptions: h, activity: _, support: v } = l, y = h.filter((e) => e.status !== "encerrada"), b = y.reduce((e, t) => e + (t.monthly_amount ?? 0), 0), S = m.units.filter((e) => e.state === "desatualizada"), C = m.units.filter((e) => e.state !== "sem_vinculo"), w = S[0], T = y.filter((e) => e.status === "inadimplente");
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		T.length > 0 && /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "company-record-notice",
			children: [/* @__PURE__ */ (0, R.jsx)("p", { children: /* @__PURE__ */ (0, R.jsx)("strong", { children: T.length === 1 ? `A assinatura do ${T[0]?.product_name} está inadimplente.` : `${T.length} assinaturas estão inadimplentes.` }) }), d && /* @__PURE__ */ (0, R.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: d,
				children: "Ver pagamentos"
			})]
		}),
		w && /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "company-record-notice",
			children: [/* @__PURE__ */ (0, R.jsxs)("p", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: S.length === 1 ? `A ${w.name} está desatualizada no Law.` : `${S.length} unidades estão desatualizadas no Law.` }), S.length === 1 && w.last_accepted_at && ` O último envio aceito foi em ${g(w.last_accepted_at, w.time_zone)}.`] }), /* @__PURE__ */ (0, R.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => u(w),
				children: "Ver unidade"
			})]
		}),
		/* @__PURE__ */ (0, R.jsxs)("dl", {
			className: "backoffice-metrics",
			children: [
				/* @__PURE__ */ (0, R.jsx)(i, {
					label: "Mensalidade",
					value: r(b),
					note: o(y.length, "assinatura em vigor", "assinaturas em vigor")
				}),
				/* @__PURE__ */ (0, R.jsx)(i, {
					label: "Pessoas ativas",
					value: l.people.toLocaleString("pt-BR"),
					note: "Com acesso à empresa"
				}),
				/* @__PURE__ */ (0, R.jsx)(i, {
					label: "Módulos do Law",
					value: String(m.contract?.modules.length ?? 0),
					note: m.contract?.plan_name ?? "Sem plano do Law"
				}),
				/* @__PURE__ */ (0, R.jsx)(i, {
					label: "Unidades ligadas",
					value: String(C.length),
					note: `de ${o(m.units.length, "unidade cadastrada", "unidades cadastradas")}`
				})
			]
		}),
		/* @__PURE__ */ (0, R.jsxs)("div", {
			className: "backoffice-columns",
			children: [/* @__PURE__ */ (0, R.jsx)(p, {
				id: "company-record-activity",
				title: "O que aconteceu",
				subtitle: "Cadastro, convites, cobranças e mudanças de contrato mais recentes.",
				children: _.length === 0 ? /* @__PURE__ */ (0, R.jsx)(n, { children: "Nada registrado ainda." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "backoffice-timeline",
					children: _.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsx)("time", {
						dateTime: e.at,
						children: g(e.at)
					}), /* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: A(e.type) }), /* @__PURE__ */ (0, R.jsx)("span", { children: M(e) })] })] }, e.id))
				})
			}), /* @__PURE__ */ (0, R.jsxs)("div", {
				className: "company-record-stack",
				children: [
					v && /* @__PURE__ */ (0, R.jsx)(p, {
						id: "company-record-support",
						title: "Chamados",
						subtitle: v.open === 0 ? "Nenhum aberto" : o(v.open, "aberto", "abertos"),
						action: /* @__PURE__ */ (0, R.jsx)(c, {
							context: e,
							page: "team-support",
							href: "/backoffice/suporte",
							search: `?empresa=${encodeURIComponent(f.id)}`,
							className: "backoffice-link",
							children: "Abrir chamado"
						}),
						children: v.tickets.length > 0 && /* @__PURE__ */ (0, R.jsx)("ul", {
							className: "backoffice-entries",
							children: v.tickets.map((n) => /* @__PURE__ */ (0, R.jsx)("li", { children: /* @__PURE__ */ (0, R.jsxs)("div", { children: [
								/* @__PURE__ */ (0, R.jsx)(c, {
									context: e,
									page: "team-support",
									href: "/backoffice/suporte",
									search: `?chamado=${n.id}`,
									className: "backoffice-link",
									children: n.code
								}),
								/* @__PURE__ */ (0, R.jsx)("span", { children: n.subject }),
								/* @__PURE__ */ (0, R.jsxs)("span", { children: [
									n.unit ?? "Nenhuma unidade específica",
									", aberto em ",
									t(n.opened_at)
								] })
							] }) }, n.id))
						})
					}),
					/* @__PURE__ */ (0, R.jsxs)(p, {
						id: "company-record-contract",
						title: "Contratos",
						children: [h.length === 0 ? /* @__PURE__ */ (0, R.jsx)(n, { children: "Esta empresa ainda não tem assinatura." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
							className: "backoffice-entries",
							children: h.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: e.plan_name ?? "Plano sem nome" }), /* @__PURE__ */ (0, R.jsxs)("span", { children: [e.product_name, e.monthly_amount !== null && `, ${r(e.monthly_amount)} por mês`] })] }), /* @__PURE__ */ (0, R.jsx)(a, {
								value: e.status,
								labels: x
							})] }, e.id))
						}), m.contract?.valid_until && /* @__PURE__ */ (0, R.jsxs)("p", {
							className: "company-record-footnote",
							children: [
								"Vigência do Law até ",
								s(m.contract.valid_until),
								"."
							]
						})]
					}),
					/* @__PURE__ */ (0, R.jsx)(p, {
						id: "company-record-details",
						title: "Cadastro",
						children: /* @__PURE__ */ (0, R.jsxs)("dl", {
							className: "backoffice-facts",
							children: [
								/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: f.document_type === "cpf" ? "CPF" : "CNPJ" }), /* @__PURE__ */ (0, R.jsx)("dd", { children: f.document_masked })] }),
								/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: "Administração" }), /* @__PURE__ */ (0, R.jsx)("dd", { children: f.admin ? /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [f.admin.name, /* @__PURE__ */ (0, R.jsx)("span", { children: f.admin.email_masked })] }) : "Sem administrador ativo" })] }),
								/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: "Cliente desde" }), /* @__PURE__ */ (0, R.jsx)("dd", { children: f.created_at ? t(f.created_at) : "Não informado" })] })
							]
						})
					})
				]
			})]
		})
	] });
}
// resources/js/backoffice/company-record/link-unit.tsx
var Z = {
	sem_configuracao: "O envio ao Fokus Law não está configurado neste ambiente.",
	sem_resposta: "O Law não respondeu. Tente de novo em alguns minutos.",
	recusado: "O Law recusou a consulta das unidades. Confira a Saúde da plataforma."
};
function Q({ context: e, companyId: t, unit: r, busy: i, onLink: a }) {
	let { data: s, error: c, retry: u } = l(e, `/backoffice/companies/${encodeURIComponent(t)}/law-units/${encodeURIComponent(r.id)}/link`, "Não foi possível carregar as unidades do Law."), [f, m] = (0, v.useState)(""), h = s?.units ?? [], g = h.find(({ id: e }) => e === f), _ = [...new Set(h.map(({ organization: e }) => e))], y = async (t) => {
		if (t.preventDefault(), !g || i) return;
		let n = r.people === 0 ? "" : ` ${o(r.people, "pessoa desta unidade recebe", "pessoas desta unidade recebem")} acesso a ela.`, s = g.people === 0 ? "" : ` No Law, ${o(g.people, "pessoa já usa", "pessoas já usam")} esta unidade: confirme que é a mesma.`;
		await window.BackofficeDialog.confirm({
			title: `Ligar ${r.name} ao Law?`,
			message: `O plano e os módulos seguem para a unidade ${g.name} (${g.organization}) do Law.${n}${s} A ligação não pode ser desfeita por esta tela.`,
			confirmText: "Ligar unidade",
			variant: "primary"
		}) && !await a(r, g) && !e.signal.aborted && u();
	};
	return /* @__PURE__ */ (0, R.jsx)(p, {
		id: "company-record-modules",
		title: `Ligar ${r.name} ao Law`,
		subtitle: "Escolha a unidade que já existe no Fokus Law. Sem a ligação, nada é enviado.",
		children: c ? /* @__PURE__ */ (0, R.jsx)(d, {
			message: c,
			onRetry: u
		}) : s ? s.state === "normal" ? h.length === 0 ? /* @__PURE__ */ (0, R.jsxs)(n, { children: [s.linked > 0 ? "Todas as unidades do Law já estão ligadas a uma unidade do Cloud." : "O Law ainda não tem unidades ativas.", " Crie a unidade no Law e volte aqui para ligá-la."] }) : /* @__PURE__ */ (0, R.jsxs)("form", {
			className: "company-record-link",
			"aria-labelledby": "company-record-modules",
			onSubmit: (e) => void y(e),
			children: [
				/* @__PURE__ */ (0, R.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "company-record-law-unit",
					children: [/* @__PURE__ */ (0, R.jsx)("span", { children: "Unidade no Fokus Law" }), /* @__PURE__ */ (0, R.jsxs)("select", {
						className: "fs-form-select",
						id: "company-record-law-unit",
						value: g?.id ?? "",
						onChange: (e) => m(e.target.value),
						"aria-describedby": "company-record-law-unit-note",
						required: !0,
						children: [/* @__PURE__ */ (0, R.jsx)("option", {
							value: "",
							children: "Escolha a unidade"
						}), _.map((e) => /* @__PURE__ */ (0, R.jsx)("optgroup", {
							label: e,
							children: h.filter((t) => t.organization === e).map(({ id: e, name: t }) => /* @__PURE__ */ (0, R.jsx)("option", {
								value: e,
								children: t
							}, e))
						}, e))]
					})]
				}),
				/* @__PURE__ */ (0, R.jsx)("p", {
					id: "company-record-law-unit-note",
					children: g ? g.people === 0 ? `Organização: ${g.organization}. Ninguém tem acesso a esta unidade no Law ainda.` : `Organização: ${g.organization}. ${o(g.people, "pessoa já tem", "pessoas já têm")} acesso a esta unidade no Law.` : "Só aparecem as unidades que ainda não estão ligadas."
				}),
				/* @__PURE__ */ (0, R.jsx)("button", {
					className: "fs-btn fs-btn-primary",
					type: "submit",
					"aria-disabled": i || void 0,
					children: i ? "Ligando…" : "Ligar ao Law"
				})
			]
		}) : /* @__PURE__ */ (0, R.jsx)(d, {
			message: Z[s.state],
			onRetry: u
		}) : /* @__PURE__ */ (0, R.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/company-record/units-tab.tsx
function $({ company: e, support: t }, n) {
	if (!t?.law_account) return null;
	let r = t.by_unit[n.id];
	return r ? `?chamado=${r}&entrar=1` : e.status === "ativa" && n.status === "ativo" ? `?empresa=${encodeURIComponent(e.id)}&unidade=${encodeURIComponent(n.id)}&entrar=1` : null;
}
function ee({ context: e, record: t, selected: r, sending: i, onSelect: s, onResend: l, onLink: u }) {
	let { units: d, enabled: f } = t.law;
	if (!r) return /* @__PURE__ */ (0, R.jsx)(p, {
		id: "company-record-units",
		title: "Unidades no Fokus Law",
		children: /* @__PURE__ */ (0, R.jsx)(n, { children: "Esta empresa ainda não tem unidades do Fokus Law." })
	});
	let m = t.can_resend && f, h = $(t, r);
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		!f && /* @__PURE__ */ (0, R.jsx)("div", {
			className: "company-record-notice",
			children: /* @__PURE__ */ (0, R.jsx)("p", { children: "O envio ao Fokus Law não está configurado neste ambiente. Os dados abaixo mostram só o que já foi enviado." })
		}),
		/* @__PURE__ */ (0, R.jsx)(p, {
			id: "company-record-units",
			title: "Unidades no Fokus Law",
			subtitle: "Plano e módulos seguem para o Law a cada 15 minutos; os acessos, quando mudam.",
			children: /* @__PURE__ */ (0, R.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				children: /* @__PURE__ */ (0, R.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "company-record-units",
					children: [/* @__PURE__ */ (0, R.jsx)("thead", { children: /* @__PURE__ */ (0, R.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, R.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Unidade"
						}),
						/* @__PURE__ */ (0, R.jsx)("th", {
							className: "backoffice-col--status",
							scope: "col",
							children: "Situação no Law"
						}),
						/* @__PURE__ */ (0, R.jsx)("th", {
							scope: "col",
							children: "Último envio aceito"
						}),
						/* @__PURE__ */ (0, R.jsx)("th", {
							className: "backoffice-col--number",
							scope: "col",
							children: "Pessoas"
						}),
						m && /* @__PURE__ */ (0, R.jsx)("th", {
							className: "backoffice-col--actions",
							scope: "col",
							children: /* @__PURE__ */ (0, R.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, R.jsx)("tbody", { children: d.map((e) => /* @__PURE__ */ (0, R.jsxs)("tr", {
						"data-selected": e.id === r.id || void 0,
						children: [
							/* @__PURE__ */ (0, R.jsxs)("th", {
								className: "backoffice-col--primary",
								scope: "row",
								"data-label": "Unidade",
								children: [/* @__PURE__ */ (0, R.jsx)("button", {
									className: "company-record-unit",
									type: "button",
									"aria-pressed": e.id === r.id,
									onClick: () => s(e),
									children: e.name
								}), e.status !== "ativo" && /* @__PURE__ */ (0, R.jsx)("small", { children: "Unidade inativa" })]
							}),
							/* @__PURE__ */ (0, R.jsx)("td", {
								className: "backoffice-col--status",
								"data-label": "Situação no Law",
								children: /* @__PURE__ */ (0, R.jsx)(a, {
									value: e.state,
									labels: E
								})
							}),
							/* @__PURE__ */ (0, R.jsx)("td", {
								"data-label": "Último envio aceito",
								children: e.last_accepted_at ? g(e.last_accepted_at, e.time_zone) : "Nenhum"
							}),
							/* @__PURE__ */ (0, R.jsxs)("td", {
								className: "backoffice-col--number",
								"data-label": "Pessoas",
								children: [e.people.toLocaleString("pt-BR"), e.pending_people > 0 && /* @__PURE__ */ (0, R.jsx)("small", { children: o(e.pending_people, "acesso não recebido", "acessos não recebidos") })]
							}),
							m && /* @__PURE__ */ (0, R.jsx)("td", {
								className: "backoffice-col--actions",
								"data-label": "Ações",
								children: e.state !== "sem_vinculo" && /* @__PURE__ */ (0, R.jsx)("button", {
									className: "fs-btn fs-btn-outline-primary",
									type: "button",
									"aria-label": `Reenviar ${e.name}`,
									"aria-disabled": i !== null || void 0,
									onClick: () => i === null && l(e),
									children: i === e.id ? "Enviando" : "Reenviar"
								})
							})
						]
					}, e.id)) })]
				})
			})
		}),
		r.state === "sem_vinculo" && m && r.status === "ativo" ? /* @__PURE__ */ (0, R.jsx)(Q, {
			context: e,
			companyId: t.company.id,
			unit: r,
			busy: i !== null,
			onLink: u
		}, r.id) : r.state === "sem_vinculo" ? /* @__PURE__ */ (0, R.jsx)(p, {
			id: "company-record-modules",
			title: r.name,
			children: /* @__PURE__ */ (0, R.jsxs)(n, { children: ["Esta unidade existe no Cloud, mas ainda não foi ligada a uma unidade do Law. Sem a ligação, nada é enviado.", r.status !== "ativo" && " Reative a unidade para ligá-la."] })
		}) : /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "backoffice-columns",
			children: [/* @__PURE__ */ (0, R.jsxs)(p, {
				id: "company-record-modules",
				title: `Módulos da ${r.name}`,
				subtitle: "A situação no contrato e, ao lado, o que o Law já recebeu.",
				action: h && /* @__PURE__ */ (0, R.jsx)(c, {
					context: e,
					page: "team-support",
					href: "/backoffice/suporte",
					search: h,
					className: "fs-btn fs-btn-primary",
					children: "Abrir no Law"
				}),
				children: [r.modules.length === 0 ? /* @__PURE__ */ (0, R.jsx)(n, { children: "Nenhum módulo contratado." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "backoffice-entries",
					children: r.modules.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, R.jsx)("span", { children: e.state === "a_retirar" ? "Fora do contrato" : O[e.status] ?? e.status })] }), /* @__PURE__ */ (0, R.jsx)(a, {
						value: e.state,
						labels: D
					})] }, e.code))
				}), /* @__PURE__ */ (0, R.jsxs)("p", {
					className: "company-record-footnote",
					children: ["Processos, partes e documentos da unidade ficam apenas no Fokus Law.", t.support?.law_account === !1 && " Para abrir a unidade no Law, vincule a sua conta de suporte em Administradores."]
				})]
			}), /* @__PURE__ */ (0, R.jsx)(p, {
				id: "company-record-deliveries",
				title: "Últimos envios",
				children: r.deliveries.length === 0 ? /* @__PURE__ */ (0, R.jsx)(n, { children: "Nenhum envio registrado ainda." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "backoffice-timeline",
					children: r.deliveries.map((e) => {
						let { subject: t, result: n } = N(e);
						return /* @__PURE__ */ (0, R.jsxs)("li", {
							"data-status": e.status,
							children: [/* @__PURE__ */ (0, R.jsx)("time", {
								dateTime: e.attempted_at,
								children: g(e.attempted_at, r.time_zone)
							}), /* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: n }), /* @__PURE__ */ (0, R.jsx)("span", { children: t })] })]
						}, e.id);
					})
				})
			})]
		})
	] });
}
// resources/js/backoffice/company-record/company-record.tsx
var te = [
	{
		id: "resumo",
		label: "Resumo",
		permission: null
	},
	{
		id: "unidades",
		label: "Unidades",
		permission: null
	},
	{
		id: "contrato",
		label: "Contrato",
		permission: "platform.subscriptions.manage"
	},
	{
		id: "pagamentos",
		label: "Pagamentos",
		permission: "platform.payments.view"
	},
	{
		id: "pessoas",
		label: "Pessoas",
		permission: "platform.users.view"
	},
	{
		id: "auditoria",
		label: "Auditoria",
		permission: "platform.audit.view_commercial"
	}
];
function ne({ context: e, companyId: n }) {
	let [r, i] = (0, v.useState)({ state: "loading" }), o = te.filter(({ permission: t }) => t === null || e.permissions.has(t)), [s, l] = (0, v.useState)(() => o.find(({ id: e }) => e === new URLSearchParams(location.search).get("aba"))?.id ?? "resumo"), [u, p] = (0, v.useState)(() => new URLSearchParams(location.search).get("unidade")), [m, h] = (0, v.useState)(null), [g, _] = (0, v.useState)(null), y = (0, v.useRef)(/* @__PURE__ */ new Map()), x = (0, v.useCallback)(async () => {
		i({ state: "loading" });
		try {
			let t = await e.api.request(`/backoffice/companies/${encodeURIComponent(n)}/record`, { signal: e.signal });
			e.signal.aborted || i({
				state: "ready",
				record: t
			});
		} catch (t) {
			e.signal.aborted || i({
				state: "error",
				message: f(t, "Não foi possível carregar a empresa.")
			});
		}
	}, [n, e]);
	(0, v.useEffect)(() => {
		x();
	}, [x]);
	let S = (0, v.useRef)(!1);
	(0, v.useEffect)(() => {
		S.current && document.getElementById("company-record-modules")?.focus(), S.current = !1;
	}, [r]);
	let C = (e, t = !1) => {
		l(e);
		let n = new URLSearchParams(location.search);
		e === "resumo" ? n.delete("aba") : n.set("aba", e), n.delete("unidade"), history.replaceState(history.state, "", `${location.pathname}?${n}`), t && y.current.get(e)?.focus();
	}, w = (e) => {
		p(e);
		let t = new URLSearchParams(location.search);
		t.set("unidade", e), history.replaceState(history.state, "", `${location.pathname}?${t}`);
	}, T = (e) => {
		let t = o.findIndex(({ id: e }) => e === s), n = {
			ArrowRight: t + 1,
			ArrowLeft: t - 1,
			Home: 0,
			End: o.length - 1
		}[e.key];
		if (n === void 0) return;
		e.preventDefault();
		let r = o.at(n % o.length);
		r && C(r.id, !0);
	}, E = (e) => i((t) => t.state === "ready" ? {
		state: "ready",
		record: {
			...t.record,
			law: {
				...t.record.law,
				units: t.record.law.units.map((t) => t.id === e.id ? e : t)
			}
		}
	} : t), D = async (t) => {
		h(t.id), _(null), p(t.id);
		try {
			let r = await e.api.request(`/backoffice/companies/${encodeURIComponent(n)}/law-units/${encodeURIComponent(t.id)}/resend`, { method: "POST" });
			if (e.signal.aborted) return;
			E(r.unit), _(r.accepted ? {
				ok: !0,
				text: `O Law recebeu os dados da ${t.name}.`
			} : {
				ok: !1,
				text: `O Law não confirmou todos os dados da ${t.name}. Veja o motivo em Últimos envios.`
			});
		} catch (t) {
			e.signal.aborted || _({
				ok: !1,
				text: f(t, "Não foi possível reenviar agora.")
			});
		} finally {
			e.signal.aborted || h(null);
		}
	}, O = async (t, r) => {
		h(t.id), _(null), p(t.id);
		try {
			let i = await e.api.request(`/backoffice/companies/${encodeURIComponent(n)}/law-units/${encodeURIComponent(t.id)}/link`, {
				method: "POST",
				body: { law_unit: r.id }
			});
			if (e.signal.aborted) return !0;
			let a = `${t.name} foi ligada à unidade ${r.name} (${r.organization}) do Law`;
			return _(i.accepted ? {
				ok: !0,
				text: `${a}, que já recebeu o plano e os acessos.`
			} : {
				ok: !1,
				text: `${a}, mas ele não confirmou todos os dados. Veja o motivo em Últimos envios e reenvie.`
			}), S.current = !0, E(i.unit), !0;
		} catch (t) {
			if (e.signal.aborted) return !1;
			let n = t.status;
			return _({
				ok: !1,
				text: n === 503 || n && n < 500 && n !== 408 ? f(t, "O servidor recusou a ligação.") : "Não houve confirmação do servidor. Recarregue a ficha e confira a unidade antes de tentar de novo."
			}), !1;
		} finally {
			e.signal.aborted || h(null);
		}
	}, k = /* @__PURE__ */ (0, R.jsx)(c, {
		context: e,
		page: "companies",
		href: "/backoffice/empresas",
		className: "company-record-back",
		children: "Voltar para Empresas"
	});
	if (r.state === "loading") return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		k,
		/* @__PURE__ */ (0, R.jsx)("h1", {
			className: "fs-u-visually-hidden",
			children: "Ficha da empresa"
		}),
		/* @__PURE__ */ (0, R.jsx)("p", {
			className: "fs-alert fs-alert-info",
			role: "status",
			children: "Carregando a ficha da empresa…"
		})
	] });
	if (r.state === "error") return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		k,
		/* @__PURE__ */ (0, R.jsx)("h1", {
			className: "fs-u-visually-hidden",
			children: "Ficha da empresa"
		}),
		/* @__PURE__ */ (0, R.jsx)(d, {
			message: r.message,
			onRetry: () => void x()
		})
	] });
	let { record: A } = r, j = A.law.units, M = j.find((e) => e.id === u) ?? j.find((e) => e.state === "desatualizada") ?? j[0];
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		k,
		/* @__PURE__ */ (0, R.jsxs)("header", {
			className: "fs-page-layout backoffice-list-header",
			children: [/* @__PURE__ */ (0, R.jsxs)("div", {
				className: "fs-page-header-display",
				children: [
					/* @__PURE__ */ (0, R.jsx)("span", { children: "Ficha da empresa" }),
					/* @__PURE__ */ (0, R.jsx)("h1", { children: A.company.legal_name }),
					/* @__PURE__ */ (0, R.jsxs)("p", { children: [A.law.contract?.plan_name ?? "Sem plano do Fokus Law", A.company.created_at && `, cliente desde ${t(A.company.created_at)}`] })
				]
			}), /* @__PURE__ */ (0, R.jsx)(a, {
				value: A.company.status,
				labels: b
			})]
		}),
		/* @__PURE__ */ (0, R.jsx)("div", {
			className: "fs-tabs backoffice-list-tabs",
			role: "tablist",
			"aria-label": "Seções da ficha",
			onKeyDown: T,
			children: o.map(({ id: e, label: t }) => /* @__PURE__ */ (0, R.jsx)("button", {
				ref: (t) => {
					t && y.current.set(e, t);
				},
				className: `fs-nav-link${s === e ? " is-active" : ""}`,
				type: "button",
				role: "tab",
				id: `company-record-tab-${e}`,
				"aria-selected": s === e,
				"aria-controls": "company-record-panel",
				tabIndex: s === e ? 0 : -1,
				onClick: () => C(e),
				children: t
			}, e))
		}),
		/* @__PURE__ */ (0, R.jsx)("div", {
			className: g?.ok ? "fs-alert fs-alert-success" : "company-record-silent",
			role: "status",
			children: g?.ok && g.text
		}),
		g && !g.ok && /* @__PURE__ */ (0, R.jsx)("div", {
			className: "fs-alert fs-alert-danger",
			role: "alert",
			children: g.text
		}),
		/* @__PURE__ */ (0, R.jsxs)("div", {
			className: "company-record-panel",
			id: "company-record-panel",
			role: "tabpanel",
			"aria-labelledby": `company-record-tab-${s}`,
			children: [
				s === "resumo" && /* @__PURE__ */ (0, R.jsx)(X, {
					context: e,
					record: A,
					onOpenUnit: (e) => {
						C("unidades", !0), w(e.id);
					},
					onOpenPayments: o.some(({ id: e }) => e === "pagamentos") ? () => C("pagamentos", !0) : null
				}),
				s === "unidades" && /* @__PURE__ */ (0, R.jsx)(ee, {
					context: e,
					record: A,
					selected: M,
					sending: m,
					onSelect: (e) => w(e.id),
					onResend: (e) => void D(e),
					onLink: O
				}),
				s === "contrato" && /* @__PURE__ */ (0, R.jsx)(U, {
					context: e,
					record: A
				}),
				s === "pagamentos" && /* @__PURE__ */ (0, R.jsx)(G, {
					context: e,
					companyId: n
				}),
				s === "pessoas" && /* @__PURE__ */ (0, R.jsx)(Y, {
					context: e,
					companyId: n
				}),
				s === "auditoria" && /* @__PURE__ */ (0, R.jsx)(V, {
					context: e,
					companyId: n
				})
			]
		})
	] });
}
// resources/js/backoffice/company-record/index.tsx
function re(e, t) {
	let n = e.querySelector("[data-company-record]");
	if (!n) throw Error("A ficha da empresa não encontrou o seu contêiner.");
	let r = new URLSearchParams(location.search).get("id"), i = (0, y.createRoot)(n);
	return i.render(r ? /* @__PURE__ */ (0, R.jsx)(ne, {
		context: t,
		companyId: r
	}) : /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [/* @__PURE__ */ (0, R.jsx)("h1", {
		className: "fs-u-visually-hidden",
		children: "Ficha da empresa"
	}), /* @__PURE__ */ (0, R.jsx)("div", {
		className: "fs-alert fs-alert-danger",
		role: "alert",
		children: "Abra a ficha pela lista de empresas. Este endereço não informa qual empresa mostrar."
	})] })), () => i.unmount();
}
export { re as mount };
