import { _ as e, a as t, c as n, d as r, f as i, g as a, h as o, i as s, m as c, n as l, o as u, p as d, r as f, s as p, t as m, u as h, v as g } from "./react-shared-DvN3Hcqv.js";
import { t as _ } from "./react-shared-IaQmzoIg.js";
// resources/js/backoffice/company-record/format.ts
var v = g(), y = e(), b = {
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
}, A = (e) => k[e] ?? a(e), j = {
	aceito: "Aceito",
	pendente: "Aguardando aceite",
	vencido: "O prazo venceu sem aceite"
}, M = ({ type: e, status: t, amount: n }) => {
	if (e === "cadastro") return null;
	if (e === "convite") return j[t] ?? a(t);
	let r = e === "pagamento" ? S[t]?.[0] ?? a(t) : a(t);
	return n === null ? r : `${r}, ${o(n)}`;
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
}, F = (e) => P[e] ?? a(e.replace(/^[a-z]+\./, "")), I = {
	gateway: "Mercado Pago",
	system: "Rotina do sistema",
	customer: "Pessoa da empresa"
}, L = ({ actor_name: e, actor_type: t }) => e ?? I[t] ?? "Não identificado", R = h();
function z({ context: e, id: t, title: n, subtitle: r, action: a, query: o, columns: c, row: u, empty: d, noun: m }) {
	let [h, g] = (0, v.useState)({
		query: o,
		page: 1
	}), y = h.query === o ? h.page : 1, { data: b, error: x, loading: S, retry: C } = l(e, `${o}&page=${y}`, "Não foi possível carregar esta lista.");
	return /* @__PURE__ */ (0, R.jsx)(p, {
		id: t,
		title: n,
		subtitle: r,
		action: a,
		children: x ? /* @__PURE__ */ (0, R.jsx)(s, {
			message: x,
			onRetry: C
		}) : b ? b.data.length === 0 ? /* @__PURE__ */ (0, R.jsx)(f, { children: d }) : /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [/* @__PURE__ */ (0, R.jsx)("div", {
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
			children: [/* @__PURE__ */ (0, R.jsx)("span", { children: i(b.meta.total, ...m) }), /* @__PURE__ */ (0, R.jsx)(_, {
				label: `Paginação: ${n}`,
				meta: b.meta,
				loading: S,
				onPage: (e) => g({
					query: o,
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
					children: c(e.created_at)
				})
			})
		] })
	});
}
// resources/js/backoffice/company-record/contract-tab.tsx
function H({ context: e, subscription: t }) {
	let { data: r, error: i, retry: a } = l(e, `/backoffice/subscriptions/${encodeURIComponent(t.id)}`, "Não foi possível carregar este contrato.");
	if (i) return /* @__PURE__ */ (0, R.jsx)(s, {
		message: i,
		onRetry: a
	});
	if (!r) return /* @__PURE__ */ (0, R.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: "Carregando…"
	});
	let u = (r.base_monthly_amount ?? 0) - (r.monthly_amount ?? 0), p = [
		["Plano", r.plan_name ?? "Plano sem nome"],
		["Ciclo", T[r.billing_cycle ?? ""] ?? "Não informado"],
		["Mensalidade", r.monthly_amount === null ? "Não informada" : o(r.monthly_amount)],
		["Desconto", r.monthly_amount !== null && u > 0 ? `${o(u)} por mês` : "Nenhum"],
		["Período atual", r.current_period_starts_at && r.current_period_ends_at ? `${d(r.current_period_starts_at)} a ${d(r.current_period_ends_at)}` : "Não informado"],
		...r.cancel_at ? [["Encerra em", d(r.cancel_at)]] : []
	];
	return /* @__PURE__ */ (0, R.jsxs)("div", {
		className: "company-record-contract",
		children: [
			/* @__PURE__ */ (0, R.jsx)("dl", {
				className: "company-record-facts",
				children: p.map(([e, t]) => /* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: e }), /* @__PURE__ */ (0, R.jsx)("dd", { children: t })] }, e))
			}),
			/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("h3", { children: "Itens contratados" }), r.items.length === 0 ? /* @__PURE__ */ (0, R.jsx)(f, { children: "Nenhum item informado." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
				className: "company-record-contracts",
				children: r.items.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsx)("div", { children: /* @__PURE__ */ (0, R.jsx)("strong", { children: e.name }) }), /* @__PURE__ */ (0, R.jsxs)("span", { children: [
					e.quantity,
					" × ",
					o(e.unit_price)
				] })] }, e.id))
			})] }),
			/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("h3", { children: "Mudanças do contrato" }), r.history.length === 0 ? /* @__PURE__ */ (0, R.jsx)(f, { children: "Nenhuma mudança registrada." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
				className: "company-record-contracts",
				children: r.history.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: A(e.type) }), /* @__PURE__ */ (0, R.jsxs)("span", { children: [c(e.created_at), e.reason && `, ${e.reason}`] })] }), /* @__PURE__ */ (0, R.jsx)(n, {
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
		id: "company-record-contracts",
		title: "Contratos",
		children: /* @__PURE__ */ (0, R.jsx)(f, { children: "Esta empresa ainda não tem assinatura." })
	});
	let a = `?${new URLSearchParams({ q: i.legal_name })}`;
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [r.map((t) => /* @__PURE__ */ (0, R.jsx)(p, {
		id: `company-record-contract-${t.id}`,
		title: t.product_name,
		action: /* @__PURE__ */ (0, R.jsx)(n, {
			value: t.status,
			labels: x
		}),
		children: /* @__PURE__ */ (0, R.jsx)(H, {
			context: e,
			subscription: t
		})
	}, t.id)), /* @__PURE__ */ (0, R.jsx)(u, {
		context: e,
		page: "subscriptions",
		href: "/backoffice/assinaturas",
		search: a,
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
function G({ context: e, companyId: t }) {
	return /* @__PURE__ */ (0, R.jsx)(z, {
		context: e,
		id: "company-record-payments",
		title: "Pagamentos",
		subtitle: "Todas as cobranças da empresa, da mais recente à mais antiga.",
		query: `/backoffice/payments?company_id=${encodeURIComponent(t)}&per_page=20`,
		columns: W,
		empty: "Nenhuma cobrança registrada para esta empresa.",
		noun: ["cobrança", "cobranças"],
		row: (e) => /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
			/* @__PURE__ */ (0, R.jsx)("th", {
				className: "backoffice-col--primary",
				scope: "row",
				"data-label": "Cobrança",
				children: c(e.created_at)
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				className: "backoffice-col--status",
				"data-label": "Status",
				children: /* @__PURE__ */ (0, R.jsx)(n, {
					value: e.status,
					labels: S
				})
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				className: "backoffice-col--number",
				"data-label": "Valor",
				children: o(e.amount)
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Período",
				children: e.billing_period_starts_at && e.billing_period_ends_at ? `${d(e.billing_period_starts_at)} a ${d(e.billing_period_ends_at)}` : "Não informado"
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Pago em",
				children: e.paid_at ? c(e.paid_at) : "Ainda não pago"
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
				e.valid_until && `, até ${r(e.valid_until.slice(0, 10))}`,
				e.status !== "ativo" && `, ${a(e.status).toLowerCase()}`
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
				children: [/* @__PURE__ */ (0, R.jsx)(n, {
					value: e.status,
					labels: w
				}), e.invitation_expires_at && /* @__PURE__ */ (0, R.jsxs)("small", { children: [
					new Date(e.invitation_expires_at) < /* @__PURE__ */ new Date() ? "Venceu em" : "Vence em",
					" ",
					c(e.invitation_expires_at)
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
function X({ record: e, onOpenUnit: a, onOpenPayments: s }) {
	let { company: l, law: u, subscriptions: m, activity: h } = e, g = m.filter((e) => e.status !== "encerrada"), _ = g.reduce((e, t) => e + (t.monthly_amount ?? 0), 0), v = u.units.filter((e) => e.state === "desatualizada"), y = u.units.filter((e) => e.state !== "sem_vinculo"), b = v[0], S = g.filter((e) => e.status === "inadimplente");
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		S.length > 0 && /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "company-record-notice",
			children: [/* @__PURE__ */ (0, R.jsx)("p", { children: /* @__PURE__ */ (0, R.jsx)("strong", { children: S.length === 1 ? `A assinatura do ${S[0]?.product_name} está inadimplente.` : `${S.length} assinaturas estão inadimplentes.` }) }), s && /* @__PURE__ */ (0, R.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: s,
				children: "Ver pagamentos"
			})]
		}),
		b && /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "company-record-notice",
			children: [/* @__PURE__ */ (0, R.jsxs)("p", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: v.length === 1 ? `A ${b.name} está desatualizada no Law.` : `${v.length} unidades estão desatualizadas no Law.` }), v.length === 1 && b.last_accepted_at && ` O último envio aceito foi em ${c(b.last_accepted_at, b.time_zone)}.`] }), /* @__PURE__ */ (0, R.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => a(b),
				children: "Ver unidade"
			})]
		}),
		/* @__PURE__ */ (0, R.jsxs)("dl", {
			className: "backoffice-metrics",
			children: [
				/* @__PURE__ */ (0, R.jsx)(t, {
					label: "Mensalidade",
					value: o(_),
					note: i(g.length, "assinatura em vigor", "assinaturas em vigor")
				}),
				/* @__PURE__ */ (0, R.jsx)(t, {
					label: "Pessoas ativas",
					value: e.people.toLocaleString("pt-BR"),
					note: "Com acesso à empresa"
				}),
				/* @__PURE__ */ (0, R.jsx)(t, {
					label: "Módulos do Law",
					value: String(u.contract?.modules.length ?? 0),
					note: u.contract?.plan_name ?? "Sem plano do Law"
				}),
				/* @__PURE__ */ (0, R.jsx)(t, {
					label: "Unidades ligadas",
					value: String(y.length),
					note: `de ${i(u.units.length, "unidade cadastrada", "unidades cadastradas")}`
				})
			]
		}),
		/* @__PURE__ */ (0, R.jsxs)("div", {
			className: "company-record-columns",
			children: [/* @__PURE__ */ (0, R.jsx)(p, {
				id: "company-record-activity",
				title: "O que aconteceu",
				subtitle: "Cadastro, convites, cobranças e mudanças de contrato mais recentes.",
				children: h.length === 0 ? /* @__PURE__ */ (0, R.jsx)(f, { children: "Nada registrado ainda." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "company-record-timeline",
					children: h.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsx)("time", {
						dateTime: e.at,
						children: c(e.at)
					}), /* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: A(e.type) }), /* @__PURE__ */ (0, R.jsx)("span", { children: M(e) })] })] }, e.id))
				})
			}), /* @__PURE__ */ (0, R.jsxs)("div", {
				className: "company-record-stack",
				children: [/* @__PURE__ */ (0, R.jsxs)(p, {
					id: "company-record-contract",
					title: "Contratos",
					children: [m.length === 0 ? /* @__PURE__ */ (0, R.jsx)(f, { children: "Esta empresa ainda não tem assinatura." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
						className: "company-record-contracts",
						children: m.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: e.plan_name ?? "Plano sem nome" }), /* @__PURE__ */ (0, R.jsxs)("span", { children: [e.product_name, e.monthly_amount !== null && `, ${o(e.monthly_amount)} por mês`] })] }), /* @__PURE__ */ (0, R.jsx)(n, {
							value: e.status,
							labels: x
						})] }, e.id))
					}), u.contract?.valid_until && /* @__PURE__ */ (0, R.jsxs)("p", {
						className: "company-record-footnote",
						children: [
							"Vigência do Law até ",
							r(u.contract.valid_until),
							"."
						]
					})]
				}), /* @__PURE__ */ (0, R.jsx)(p, {
					id: "company-record-details",
					title: "Cadastro",
					children: /* @__PURE__ */ (0, R.jsxs)("dl", {
						className: "company-record-facts",
						children: [
							/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: l.document_type === "cpf" ? "CPF" : "CNPJ" }), /* @__PURE__ */ (0, R.jsx)("dd", { children: l.document_masked })] }),
							/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: "Administração" }), /* @__PURE__ */ (0, R.jsx)("dd", { children: l.admin ? /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [l.admin.name, /* @__PURE__ */ (0, R.jsx)("span", { children: l.admin.email_masked })] }) : "Sem administrador ativo" })] }),
							/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: "Cliente desde" }), /* @__PURE__ */ (0, R.jsx)("dd", { children: l.created_at ? d(l.created_at) : "Não informado" })] })
						]
					})
				})]
			})]
		})
	] });
}
// resources/js/backoffice/company-record/units-tab.tsx
function Z({ record: e, selected: t, sending: r, onSelect: a, onResend: o }) {
	let { units: s, enabled: l } = e.law;
	if (!t) return /* @__PURE__ */ (0, R.jsx)(p, {
		id: "company-record-units",
		title: "Unidades no Fokus Law",
		children: /* @__PURE__ */ (0, R.jsx)(f, { children: "Esta empresa ainda não tem unidades do Fokus Law." })
	});
	let u = e.can_resend && l;
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		!l && /* @__PURE__ */ (0, R.jsx)("div", {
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
						u && /* @__PURE__ */ (0, R.jsx)("th", {
							className: "backoffice-col--actions",
							scope: "col",
							children: /* @__PURE__ */ (0, R.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, R.jsx)("tbody", { children: s.map((e) => /* @__PURE__ */ (0, R.jsxs)("tr", {
						"data-selected": e.id === t.id || void 0,
						children: [
							/* @__PURE__ */ (0, R.jsxs)("th", {
								className: "backoffice-col--primary",
								scope: "row",
								"data-label": "Unidade",
								children: [/* @__PURE__ */ (0, R.jsx)("button", {
									className: "company-record-unit",
									type: "button",
									"aria-pressed": e.id === t.id,
									onClick: () => a(e),
									children: e.name
								}), e.status !== "ativo" && /* @__PURE__ */ (0, R.jsx)("small", { children: "Unidade inativa" })]
							}),
							/* @__PURE__ */ (0, R.jsx)("td", {
								className: "backoffice-col--status",
								"data-label": "Situação no Law",
								children: /* @__PURE__ */ (0, R.jsx)(n, {
									value: e.state,
									labels: E
								})
							}),
							/* @__PURE__ */ (0, R.jsx)("td", {
								"data-label": "Último envio aceito",
								children: e.last_accepted_at ? c(e.last_accepted_at, e.time_zone) : "Nenhum"
							}),
							/* @__PURE__ */ (0, R.jsxs)("td", {
								className: "backoffice-col--number",
								"data-label": "Pessoas",
								children: [e.people.toLocaleString("pt-BR"), e.pending_people > 0 && /* @__PURE__ */ (0, R.jsx)("small", { children: i(e.pending_people, "acesso não recebido", "acessos não recebidos") })]
							}),
							u && /* @__PURE__ */ (0, R.jsx)("td", {
								className: "backoffice-col--actions",
								"data-label": "Ações",
								children: e.state !== "sem_vinculo" && /* @__PURE__ */ (0, R.jsx)("button", {
									className: "fs-btn fs-btn-outline-primary",
									type: "button",
									"aria-label": `Reenviar ${e.name}`,
									"aria-disabled": r !== null || void 0,
									onClick: () => r === null && o(e),
									children: r === e.id ? "Enviando" : "Reenviar"
								})
							})
						]
					}, e.id)) })]
				})
			})
		}),
		t.state === "sem_vinculo" ? /* @__PURE__ */ (0, R.jsx)(p, {
			id: "company-record-modules",
			title: t.name,
			children: /* @__PURE__ */ (0, R.jsx)(f, { children: "Esta unidade existe no Cloud, mas ainda não foi ligada a uma unidade do Law. Sem a ligação, nada é enviado." })
		}) : /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "company-record-columns",
			children: [/* @__PURE__ */ (0, R.jsxs)(p, {
				id: "company-record-modules",
				title: `Módulos da ${t.name}`,
				subtitle: "A situação no contrato e, ao lado, o que o Law já recebeu.",
				children: [t.modules.length === 0 ? /* @__PURE__ */ (0, R.jsx)(f, { children: "Nenhum módulo contratado." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "company-record-contracts",
					children: t.modules.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, R.jsx)("span", { children: e.state === "a_retirar" ? "Fora do contrato" : O[e.status] ?? e.status })] }), /* @__PURE__ */ (0, R.jsx)(n, {
						value: e.state,
						labels: D
					})] }, e.code))
				}), /* @__PURE__ */ (0, R.jsx)("p", {
					className: "company-record-footnote",
					children: "Processos, partes e documentos da unidade ficam apenas no Fokus Law."
				})]
			}), /* @__PURE__ */ (0, R.jsx)(p, {
				id: "company-record-deliveries",
				title: "Últimos envios",
				children: t.deliveries.length === 0 ? /* @__PURE__ */ (0, R.jsx)(f, { children: "Nenhum envio registrado ainda." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "company-record-timeline",
					children: t.deliveries.map((e) => {
						let { subject: n, result: r } = N(e);
						return /* @__PURE__ */ (0, R.jsxs)("li", {
							"data-status": e.status,
							children: [/* @__PURE__ */ (0, R.jsx)("time", {
								dateTime: e.attempted_at,
								children: c(e.attempted_at, t.time_zone)
							}), /* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: r }), /* @__PURE__ */ (0, R.jsx)("span", { children: n })] })]
						}, e.id);
					})
				})
			})]
		})
	] });
}
// resources/js/backoffice/company-record/company-record.tsx
var Q = [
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
function $({ context: e, companyId: t }) {
	let [r, i] = (0, v.useState)({ state: "loading" }), a = Q.filter(({ permission: t }) => t === null || e.permissions.has(t)), [o, c] = (0, v.useState)(() => a.find(({ id: e }) => e === new URLSearchParams(location.search).get("aba"))?.id ?? "resumo"), [l, f] = (0, v.useState)(null), [p, h] = (0, v.useState)(null), [g, _] = (0, v.useState)(null), y = (0, v.useRef)(/* @__PURE__ */ new Map()), x = (0, v.useCallback)(async () => {
		i({ state: "loading" });
		try {
			let n = await e.api.request(`/backoffice/companies/${encodeURIComponent(t)}/record`, { signal: e.signal });
			e.signal.aborted || i({
				state: "ready",
				record: n
			});
		} catch (t) {
			e.signal.aborted || i({
				state: "error",
				message: m(t, "Não foi possível carregar a empresa.")
			});
		}
	}, [t, e]);
	(0, v.useEffect)(() => {
		x();
	}, [x]);
	let S = (e, t = !1) => {
		c(e);
		let n = new URLSearchParams(location.search);
		e === "resumo" ? n.delete("aba") : n.set("aba", e), history.replaceState(history.state, "", `${location.pathname}?${n}`), t && y.current.get(e)?.focus();
	}, C = (e) => {
		let t = a.findIndex(({ id: e }) => e === o), n = {
			ArrowRight: t + 1,
			ArrowLeft: t - 1,
			Home: 0,
			End: a.length - 1
		}[e.key];
		if (n === void 0) return;
		e.preventDefault();
		let r = a.at(n % a.length);
		r && S(r.id, !0);
	}, w = async (n) => {
		h(n.id), _(null), f(n.id);
		try {
			let r = await e.api.request(`/backoffice/companies/${encodeURIComponent(t)}/law-units/${encodeURIComponent(n.id)}/resend`, { method: "POST" });
			if (e.signal.aborted) return;
			i((e) => e.state === "ready" ? {
				state: "ready",
				record: {
					...e.record,
					law: {
						...e.record.law,
						units: e.record.law.units.map((e) => e.id === n.id ? r.unit : e)
					}
				}
			} : e), _(r.accepted ? {
				ok: !0,
				text: `O Law recebeu os dados da ${n.name}.`
			} : {
				ok: !1,
				text: `O Law não confirmou todos os dados da ${n.name}. Veja o motivo em Últimos envios.`
			});
		} catch (t) {
			e.signal.aborted || _({
				ok: !1,
				text: m(t, "Não foi possível reenviar agora.")
			});
		} finally {
			e.signal.aborted || h(null);
		}
	}, T = /* @__PURE__ */ (0, R.jsx)(u, {
		context: e,
		page: "companies",
		href: "/backoffice/empresas",
		className: "company-record-back",
		children: "Voltar para Empresas"
	});
	if (r.state === "loading") return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		T,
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
		T,
		/* @__PURE__ */ (0, R.jsx)("h1", {
			className: "fs-u-visually-hidden",
			children: "Ficha da empresa"
		}),
		/* @__PURE__ */ (0, R.jsx)(s, {
			message: r.message,
			onRetry: () => void x()
		})
	] });
	let { record: E } = r, D = E.law.units, O = D.find((e) => e.id === l) ?? D.find((e) => e.state === "desatualizada") ?? D[0];
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		T,
		/* @__PURE__ */ (0, R.jsxs)("header", {
			className: "fs-page-layout backoffice-list-header",
			children: [/* @__PURE__ */ (0, R.jsxs)("div", {
				className: "fs-page-header-display",
				children: [
					/* @__PURE__ */ (0, R.jsx)("span", { children: "Ficha da empresa" }),
					/* @__PURE__ */ (0, R.jsx)("h1", { children: E.company.legal_name }),
					/* @__PURE__ */ (0, R.jsxs)("p", { children: [E.law.contract?.plan_name ?? "Sem plano do Fokus Law", E.company.created_at && `, cliente desde ${d(E.company.created_at)}`] })
				]
			}), /* @__PURE__ */ (0, R.jsx)(n, {
				value: E.company.status,
				labels: b
			})]
		}),
		/* @__PURE__ */ (0, R.jsx)("div", {
			className: "fs-tabs backoffice-list-tabs",
			role: "tablist",
			"aria-label": "Seções da ficha",
			onKeyDown: C,
			children: a.map(({ id: e, label: t }) => /* @__PURE__ */ (0, R.jsx)("button", {
				ref: (t) => {
					t && y.current.set(e, t);
				},
				className: `fs-nav-link${o === e ? " is-active" : ""}`,
				type: "button",
				role: "tab",
				id: `company-record-tab-${e}`,
				"aria-selected": o === e,
				"aria-controls": "company-record-panel",
				tabIndex: o === e ? 0 : -1,
				onClick: () => S(e),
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
			"aria-labelledby": `company-record-tab-${o}`,
			children: [
				o === "resumo" && /* @__PURE__ */ (0, R.jsx)(X, {
					record: E,
					onOpenUnit: (e) => {
						f(e.id), S("unidades", !0);
					},
					onOpenPayments: a.some(({ id: e }) => e === "pagamentos") ? () => S("pagamentos", !0) : null
				}),
				o === "unidades" && /* @__PURE__ */ (0, R.jsx)(Z, {
					record: E,
					selected: O,
					sending: p,
					onSelect: (e) => f(e.id),
					onResend: (e) => void w(e)
				}),
				o === "contrato" && /* @__PURE__ */ (0, R.jsx)(U, {
					context: e,
					record: E
				}),
				o === "pagamentos" && /* @__PURE__ */ (0, R.jsx)(G, {
					context: e,
					companyId: t
				}),
				o === "pessoas" && /* @__PURE__ */ (0, R.jsx)(Y, {
					context: e,
					companyId: t
				}),
				o === "auditoria" && /* @__PURE__ */ (0, R.jsx)(V, {
					context: e,
					companyId: t
				})
			]
		})
	] });
}
// resources/js/backoffice/company-record/index.tsx
function ee(e, t) {
	let n = e.querySelector("[data-company-record]");
	if (!n) throw Error("A ficha da empresa não encontrou o seu contêiner.");
	let r = new URLSearchParams(location.search).get("id"), i = (0, y.createRoot)(n);
	return i.render(r ? /* @__PURE__ */ (0, R.jsx)($, {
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
export { ee as mount };
