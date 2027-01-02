import { S as e, T as t, _ as n, a as r, b as i, c as a, d as o, f as s, g as c, l, m as u, n as d, r as f, t as p, u as m, v as h, w as g, x as _ } from "./react-shared-8uTN4gXr.js";
import { t as v } from "./react-shared-DZ91j4MP.js";
// resources/js/backoffice/company-record/format.ts
var y = t(), b = g(), x = {
	ativa: ["Ativa", "success"],
	suspensa: ["Suspensa", "warning"],
	pendente: ["Pendente", "info"],
	encerrando: ["Em encerramento", "warning"],
	encerrada: ["Encerrada", "secondary"]
}, S = {
	ativa: ["Ativa", "success"],
	aguardando_pagamento: ["Aguardando pagamento", "info"],
	pendente: ["Pendente", "info"],
	inadimplente: ["Inadimplente", "danger"],
	suspensa: ["Suspensa", "warning"],
	cancelamento_agendado: ["Cancelamento agendado", "warning"],
	encerrada: ["Encerrada", "secondary"]
}, C = {
	aguardando_pagamento: ["Aguardando pagamento", "info"],
	aprovado: ["Pago", "success"],
	recusado: ["Recusado", "danger"],
	cancelado: ["Cancelado", "secondary"],
	estornado: ["Estornado", "secondary"],
	em_disputa: ["Em disputa", "warning"]
}, w = {
	aplicada: ["Aplicada", "success"],
	agendada: ["Agendada", "info"],
	falhou: ["Falhou", "danger"],
	aguardando_pagamento: ["Aguardando pagamento", "info"],
	aguardando_confirmacao: ["Aguardando confirmação", "warning"],
	cancelada: ["Cancelada", "secondary"]
}, T = {
	ativo: ["Ativo", "success"],
	pendente: ["Convite pendente", "info"],
	suspenso: ["Suspenso", "warning"],
	removido: ["Removido", "secondary"]
}, E = {
	monthly: "Mensal",
	annual: "Anual"
}, D = {
	atualizada: ["Atualizada", "success"],
	desatualizada: ["Desatualizada", "danger"],
	sem_envio: ["Aguardando o primeiro envio", "info"],
	sem_vinculo: ["Sem ligação", "secondary"]
}, O = {
	recebido: ["Recebido", "success"],
	aguardando: ["Aguardando envio", "warning"],
	a_retirar: ["Sai no próximo envio", "warning"]
}, k = {
	active: "Contratado",
	suspended: "Suspenso",
	expired: "Encerrado"
}, A = {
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
}, j = (t) => A[t] ?? e(t), M = {
	aceito: "Aceito",
	pendente: "Aguardando aceite",
	vencido: "O prazo venceu sem aceite"
}, N = ({ type: t, status: n, amount: r }) => {
	if (t === "cadastro") return null;
	if (t === "convite") return M[n] ?? e(n);
	let i = t === "pagamento" ? C[n]?.[0] ?? e(n) : e(n);
	return r === null ? i : `${i}, ${_(r)}`;
}, P = ({ kind: e, status: t, reason: n, http_status: r }) => {
	let i = e === "resumo" ? "Plano e módulos" : "Acesso de uma pessoa";
	return t === "aceito" ? {
		subject: i,
		result: "Aceito pelo Law"
	} : {
		subject: i,
		result: n === "sem_resposta" ? "O Law não respondeu" : `O Law recusou o envio${r ? ` (${r})` : ""}`
	};
}, ee = {
	"backoffice.company_created": "Empresa cadastrada",
	"backoffice.company_updated": "Cadastro da empresa alterado",
	"backoffice.company_status_changed": "Situação da empresa alterada",
	"backoffice.company_viewed": "Ficha da empresa aberta",
	"backoffice.company_people_viewed": "Pessoas da empresa consultadas",
	"backoffice.external_user_invited": "Pessoa convidada",
	"backoffice.law_unit_linked": "Unidade ligada ao Law",
	"backoffice.law_message_credits_granted": "Créditos do WhatsApp concedidos",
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
}, te = (t) => ee[t] ?? e(t.replace(/^[a-z]+\./, "")), F = {
	gateway: "Mercado Pago",
	system: "Rotina do sistema",
	customer: "Pessoa da empresa"
}, I = ({ actor_name: e, actor_type: t }) => e ?? F[t] ?? "Não identificado", L = u();
function R({ context: e, id: t, title: i, subtitle: s, action: c, query: l, columns: u, row: f, empty: p, noun: m }) {
	let [h, g] = (0, y.useState)({
		query: l,
		page: 1
	}), _ = h.query === l ? h.page : 1, { data: b, error: x, loading: S, retry: C } = d(e, `${l}&page=${_}`, "Não foi possível carregar esta lista.");
	return /* @__PURE__ */ (0, L.jsx)(o, {
		id: t,
		title: i,
		subtitle: s,
		action: c,
		children: x ? /* @__PURE__ */ (0, L.jsx)(a, {
			message: x,
			onRetry: C
		}) : b ? b.data.length === 0 ? /* @__PURE__ */ (0, L.jsx)(r, { children: p }) : /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [/* @__PURE__ */ (0, L.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": S,
			children: /* @__PURE__ */ (0, L.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": t,
				children: [/* @__PURE__ */ (0, L.jsx)("thead", { children: /* @__PURE__ */ (0, L.jsx)("tr", { children: u.map(({ label: e, className: t }) => /* @__PURE__ */ (0, L.jsx)("th", {
					className: t,
					scope: "col",
					children: e
				}, e)) }) }), /* @__PURE__ */ (0, L.jsx)("tbody", { children: b.data.map((e) => /* @__PURE__ */ (0, L.jsx)("tr", { children: f(e) }, e.id)) })]
			})
		}), /* @__PURE__ */ (0, L.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, L.jsx)("span", { children: n(b.meta.total, ...m) }), /* @__PURE__ */ (0, L.jsx)(v, {
				label: `Paginação: ${i}`,
				meta: b.meta,
				loading: S,
				onPage: (e) => g({
					query: l,
					page: e
				})
			})]
		})] }) : /* @__PURE__ */ (0, L.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/company-record/audit-tab.tsx
var z = [
	{
		label: "O que foi feito",
		className: "backoffice-col--primary"
	},
	{ label: "Quem fez" },
	{ label: "Quando" }
];
function B({ context: e, companyId: t }) {
	let [n, r] = (0, y.useState)(!1);
	return /* @__PURE__ */ (0, L.jsx)(R, {
		context: e,
		id: "company-record-audit",
		title: "Auditoria da empresa",
		subtitle: "Mudanças feitas pela equipe, pelo sistema e pelo meio de pagamento.",
		action: /* @__PURE__ */ (0, L.jsxs)("label", {
			className: "fs-check",
			children: [/* @__PURE__ */ (0, L.jsx)("input", {
				className: "fs-check-input",
				type: "checkbox",
				checked: n,
				onChange: (e) => r(e.target.checked)
			}), /* @__PURE__ */ (0, L.jsx)("span", {
				className: "fs-check-label",
				children: "Mostrar consultas"
			})]
		}),
		query: `/backoffice/companies/${encodeURIComponent(t)}/audit?views=${+!!n}`,
		columns: z,
		empty: "Nenhuma mudança registrada para esta empresa.",
		noun: ["registro", "registros"],
		row: (e) => /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
			/* @__PURE__ */ (0, L.jsx)("th", {
				className: "backoffice-col--primary",
				scope: "row",
				"data-label": "O que foi feito",
				children: te(e.action)
			}),
			/* @__PURE__ */ (0, L.jsx)("td", {
				"data-label": "Quem fez",
				children: I(e)
			}),
			/* @__PURE__ */ (0, L.jsx)("td", {
				"data-label": "Quando",
				children: /* @__PURE__ */ (0, L.jsx)("time", {
					dateTime: e.created_at,
					children: i(e.created_at)
				})
			})
		] })
	});
}
// resources/js/backoffice/company-record/contract-tab.tsx
function V({ context: e, subscription: t }) {
	let { data: n, error: o, retry: c } = d(e, `/backoffice/subscriptions/${encodeURIComponent(t.id)}`, "Não foi possível carregar este contrato.");
	if (o) return /* @__PURE__ */ (0, L.jsx)(a, {
		message: o,
		onRetry: c
	});
	if (!n) return /* @__PURE__ */ (0, L.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: "Carregando…"
	});
	let l = (n.base_monthly_amount ?? 0) - (n.monthly_amount ?? 0), u = [
		["Plano", n.plan_name ?? "Plano sem nome"],
		["Ciclo", E[n.billing_cycle ?? ""] ?? "Não informado"],
		["Mensalidade", n.monthly_amount === null ? "Não informada" : _(n.monthly_amount)],
		["Desconto", n.monthly_amount !== null && l > 0 ? `${_(l)} por mês` : "Nenhum"],
		["Período atual", n.current_period_starts_at && n.current_period_ends_at ? `${h(n.current_period_starts_at)} a ${h(n.current_period_ends_at)}` : "Não informado"],
		...n.cancel_at ? [["Encerra em", h(n.cancel_at)]] : []
	];
	return /* @__PURE__ */ (0, L.jsxs)("div", {
		className: "company-record-contract",
		children: [
			/* @__PURE__ */ (0, L.jsx)("dl", {
				className: "backoffice-facts",
				children: u.map(([e, t]) => /* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("dt", { children: e }), /* @__PURE__ */ (0, L.jsx)("dd", { children: t })] }, e))
			}),
			/* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("h3", { children: "Itens contratados" }), n.items.length === 0 ? /* @__PURE__ */ (0, L.jsx)(r, { children: "Nenhum item informado." }) : /* @__PURE__ */ (0, L.jsx)("ul", {
				className: "backoffice-entries",
				children: n.items.map((e) => /* @__PURE__ */ (0, L.jsxs)("li", { children: [/* @__PURE__ */ (0, L.jsx)("div", { children: /* @__PURE__ */ (0, L.jsx)("strong", { children: e.name }) }), /* @__PURE__ */ (0, L.jsxs)("span", { children: [
					e.quantity,
					" × ",
					_(e.unit_price)
				] })] }, e.id))
			})] }),
			/* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("h3", { children: "Mudanças do contrato" }), n.history.length === 0 ? /* @__PURE__ */ (0, L.jsx)(r, { children: "Nenhuma mudança registrada." }) : /* @__PURE__ */ (0, L.jsx)("ul", {
				className: "backoffice-entries",
				children: n.history.map((e) => /* @__PURE__ */ (0, L.jsxs)("li", { children: [/* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("strong", { children: j(e.type) }), /* @__PURE__ */ (0, L.jsxs)("span", { children: [i(e.created_at), e.reason && `, ${e.reason}`] })] }), /* @__PURE__ */ (0, L.jsx)(s, {
					value: e.status,
					labels: w
				})] }, e.id))
			})] })
		]
	});
}
function H({ context: e, record: t }) {
	let { subscriptions: n, company: i } = t;
	if (n.length === 0) return /* @__PURE__ */ (0, L.jsx)(o, {
		id: "backoffice-entries",
		title: "Contratos",
		children: /* @__PURE__ */ (0, L.jsx)(r, { children: "Esta empresa ainda não tem assinatura." })
	});
	let a = `?${new URLSearchParams({ q: i.legal_name })}`;
	return /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [n.map((t) => /* @__PURE__ */ (0, L.jsx)(o, {
		id: `company-record-contract-${t.id}`,
		title: t.product_name,
		action: /* @__PURE__ */ (0, L.jsx)(s, {
			value: t.status,
			labels: S
		}),
		children: /* @__PURE__ */ (0, L.jsx)(V, {
			context: e,
			subscription: t
		})
	}, t.id)), /* @__PURE__ */ (0, L.jsx)(m, {
		context: e,
		page: "subscriptions",
		href: "/backoffice/assinaturas",
		search: a,
		className: "fs-btn fs-btn-outline-primary company-record-more",
		children: "Abrir em Assinaturas"
	})] });
}
// resources/js/backoffice/company-record/payments-tab.tsx
var U = [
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
function W({ context: e, companyId: t }) {
	return /* @__PURE__ */ (0, L.jsx)(R, {
		context: e,
		id: "company-record-payments",
		title: "Pagamentos",
		subtitle: "Todas as cobranças da empresa, da mais recente à mais antiga.",
		query: `/backoffice/payments?company_id=${encodeURIComponent(t)}&per_page=20`,
		columns: U,
		empty: "Nenhuma cobrança registrada para esta empresa.",
		noun: ["cobrança", "cobranças"],
		row: (e) => /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
			/* @__PURE__ */ (0, L.jsx)("th", {
				className: "backoffice-col--primary",
				scope: "row",
				"data-label": "Cobrança",
				children: i(e.created_at)
			}),
			/* @__PURE__ */ (0, L.jsx)("td", {
				className: "backoffice-col--status",
				"data-label": "Status",
				children: /* @__PURE__ */ (0, L.jsx)(s, {
					value: e.status,
					labels: C
				})
			}),
			/* @__PURE__ */ (0, L.jsx)("td", {
				className: "backoffice-col--number",
				"data-label": "Valor",
				children: _(e.amount)
			}),
			/* @__PURE__ */ (0, L.jsx)("td", {
				"data-label": "Período",
				children: e.billing_period_starts_at && e.billing_period_ends_at ? `${h(e.billing_period_starts_at)} a ${h(e.billing_period_ends_at)}` : "Não informado"
			}),
			/* @__PURE__ */ (0, L.jsx)("td", {
				"data-label": "Pago em",
				children: e.paid_at ? i(e.paid_at) : "Ainda não pago"
			})
		] })
	});
}
// resources/js/backoffice/company-record/people-tab.tsx
var G = [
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
], K = {
	aceito: "O Law recebeu este acesso",
	falhou: "O Law não recebeu este acesso"
};
function q({ unit: t }) {
	return /* @__PURE__ */ (0, L.jsxs)("li", {
		"data-status": t.delivery ?? void 0,
		children: [
			/* @__PURE__ */ (0, L.jsx)("strong", { children: t.name }),
			/* @__PURE__ */ (0, L.jsxs)("span", { children: [
				t.role,
				t.valid_until && `, até ${c(t.valid_until.slice(0, 10))}`,
				t.status !== "ativo" && `, ${e(t.status).toLowerCase()}`
			] }),
			/* @__PURE__ */ (0, L.jsx)("span", {
				className: "company-record-delivery",
				children: t.delivery ? K[t.delivery] : "Sem envio registrado"
			})
		]
	});
}
function J({ context: e, companyId: t }) {
	return /* @__PURE__ */ (0, L.jsx)(R, {
		context: e,
		id: "company-record-people",
		title: "Pessoas da empresa",
		subtitle: "Quem tem vínculo, em quais unidades atua e se o Law já recebeu cada acesso. Os perfis internos do Law são editados pela própria unidade.",
		query: `/backoffice/companies/${encodeURIComponent(t)}/people?per_page=20`,
		columns: G,
		empty: "Nenhuma pessoa vinculada a esta empresa.",
		noun: ["pessoa", "pessoas"],
		row: (e) => /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
			/* @__PURE__ */ (0, L.jsxs)("th", {
				className: "backoffice-col--primary",
				scope: "row",
				"data-label": "Pessoa",
				children: [e.name, /* @__PURE__ */ (0, L.jsx)("small", { children: e.email })]
			}),
			/* @__PURE__ */ (0, L.jsxs)("td", {
				className: "backoffice-col--status",
				"data-label": "Situação",
				children: [/* @__PURE__ */ (0, L.jsx)(s, {
					value: e.status,
					labels: T
				}), e.invitation_expires_at && /* @__PURE__ */ (0, L.jsxs)("small", { children: [
					new Date(e.invitation_expires_at) < /* @__PURE__ */ new Date() ? "Venceu em" : "Vence em",
					" ",
					i(e.invitation_expires_at)
				] })]
			}),
			/* @__PURE__ */ (0, L.jsx)("td", {
				"data-label": "Perfil na empresa",
				children: e.role
			}),
			/* @__PURE__ */ (0, L.jsx)("td", {
				"data-label": "Unidades no Law",
				children: e.units.length === 0 ? "Sem unidade" : /* @__PURE__ */ (0, L.jsx)("ul", {
					className: "company-record-units",
					children: e.units.map((e) => /* @__PURE__ */ (0, L.jsx)(q, { unit: e }, e.id))
				})
			})
		] })
	});
}
// resources/js/backoffice/company-record/summary-tab.tsx
function Y({ context: e, record: t, onOpenUnit: a, onOpenPayments: u }) {
	let { company: d, law: f, subscriptions: p, activity: g, support: v } = t, y = p.filter((e) => e.status !== "encerrada"), b = y.reduce((e, t) => e + (t.monthly_amount ?? 0), 0), x = f.units.filter((e) => e.state === "desatualizada"), C = f.units.filter((e) => e.state !== "sem_vinculo"), w = x[0], T = y.filter((e) => e.status === "inadimplente");
	return /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
		T.length > 0 && /* @__PURE__ */ (0, L.jsxs)("div", {
			className: "company-record-notice",
			children: [/* @__PURE__ */ (0, L.jsx)("p", { children: /* @__PURE__ */ (0, L.jsx)("strong", { children: T.length === 1 ? `A assinatura do ${T[0]?.product_name} está inadimplente.` : `${T.length} assinaturas estão inadimplentes.` }) }), u && /* @__PURE__ */ (0, L.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: u,
				children: "Ver pagamentos"
			})]
		}),
		w && /* @__PURE__ */ (0, L.jsxs)("div", {
			className: "company-record-notice",
			children: [/* @__PURE__ */ (0, L.jsxs)("p", { children: [/* @__PURE__ */ (0, L.jsx)("strong", { children: x.length === 1 ? `A ${w.name} está desatualizada no Law.` : `${x.length} unidades estão desatualizadas no Law.` }), x.length === 1 && w.last_accepted_at && ` O último envio aceito foi em ${i(w.last_accepted_at, w.time_zone)}.`] }), /* @__PURE__ */ (0, L.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => a(w),
				children: "Ver unidade"
			})]
		}),
		/* @__PURE__ */ (0, L.jsxs)("dl", {
			className: "backoffice-metrics",
			children: [
				/* @__PURE__ */ (0, L.jsx)(l, {
					label: "Mensalidade",
					value: _(b),
					note: n(y.length, "assinatura em vigor", "assinaturas em vigor")
				}),
				/* @__PURE__ */ (0, L.jsx)(l, {
					label: "Pessoas ativas",
					value: t.people.toLocaleString("pt-BR"),
					note: "Com acesso à empresa"
				}),
				/* @__PURE__ */ (0, L.jsx)(l, {
					label: "Módulos do Law",
					value: String(f.contract?.modules.length ?? 0),
					note: f.contract?.plan_name ?? "Sem plano do Law"
				}),
				/* @__PURE__ */ (0, L.jsx)(l, {
					label: "Unidades ligadas",
					value: String(C.length),
					note: `de ${n(f.units.length, "unidade cadastrada", "unidades cadastradas")}`
				})
			]
		}),
		/* @__PURE__ */ (0, L.jsxs)("div", {
			className: "backoffice-columns",
			children: [/* @__PURE__ */ (0, L.jsx)(o, {
				id: "company-record-activity",
				title: "O que aconteceu",
				subtitle: "Cadastro, convites, cobranças e mudanças de contrato mais recentes.",
				children: g.length === 0 ? /* @__PURE__ */ (0, L.jsx)(r, { children: "Nada registrado ainda." }) : /* @__PURE__ */ (0, L.jsx)("ul", {
					className: "backoffice-timeline",
					children: g.map((e) => /* @__PURE__ */ (0, L.jsxs)("li", { children: [/* @__PURE__ */ (0, L.jsx)("time", {
						dateTime: e.at,
						children: i(e.at)
					}), /* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("strong", { children: j(e.type) }), /* @__PURE__ */ (0, L.jsx)("span", { children: N(e) })] })] }, e.id))
				})
			}), /* @__PURE__ */ (0, L.jsxs)("div", {
				className: "company-record-stack",
				children: [
					v && /* @__PURE__ */ (0, L.jsx)(o, {
						id: "company-record-support",
						title: "Chamados",
						subtitle: v.open === 0 ? "Nenhum aberto" : n(v.open, "aberto", "abertos"),
						action: /* @__PURE__ */ (0, L.jsx)(m, {
							context: e,
							page: "team-support",
							href: "/backoffice/suporte",
							search: `?empresa=${encodeURIComponent(d.id)}`,
							className: "backoffice-link",
							children: "Abrir chamado"
						}),
						children: v.tickets.length > 0 && /* @__PURE__ */ (0, L.jsx)("ul", {
							className: "backoffice-entries",
							children: v.tickets.map((t) => /* @__PURE__ */ (0, L.jsx)("li", { children: /* @__PURE__ */ (0, L.jsxs)("div", { children: [
								/* @__PURE__ */ (0, L.jsx)(m, {
									context: e,
									page: "team-support",
									href: "/backoffice/suporte",
									search: `?chamado=${t.id}`,
									className: "backoffice-link",
									children: t.code
								}),
								/* @__PURE__ */ (0, L.jsx)("span", { children: t.subject }),
								/* @__PURE__ */ (0, L.jsxs)("span", { children: [
									t.unit ?? "Nenhuma unidade específica",
									", aberto em ",
									h(t.opened_at)
								] })
							] }) }, t.id))
						})
					}),
					/* @__PURE__ */ (0, L.jsxs)(o, {
						id: "company-record-contract",
						title: "Contratos",
						children: [p.length === 0 ? /* @__PURE__ */ (0, L.jsx)(r, { children: "Esta empresa ainda não tem assinatura." }) : /* @__PURE__ */ (0, L.jsx)("ul", {
							className: "backoffice-entries",
							children: p.map((e) => /* @__PURE__ */ (0, L.jsxs)("li", { children: [/* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("strong", { children: e.plan_name ?? "Plano sem nome" }), /* @__PURE__ */ (0, L.jsxs)("span", { children: [e.product_name, e.monthly_amount !== null && `, ${_(e.monthly_amount)} por mês`] })] }), /* @__PURE__ */ (0, L.jsx)(s, {
								value: e.status,
								labels: S
							})] }, e.id))
						}), f.contract?.valid_until && /* @__PURE__ */ (0, L.jsxs)("p", {
							className: "company-record-footnote",
							children: [
								"Vigência do Law até ",
								c(f.contract.valid_until),
								"."
							]
						})]
					}),
					/* @__PURE__ */ (0, L.jsx)(o, {
						id: "company-record-details",
						title: "Cadastro",
						children: /* @__PURE__ */ (0, L.jsxs)("dl", {
							className: "backoffice-facts",
							children: [
								/* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("dt", { children: d.document_type === "cpf" ? "CPF" : "CNPJ" }), /* @__PURE__ */ (0, L.jsx)("dd", { children: d.document_masked })] }),
								/* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("dt", { children: "Administração" }), /* @__PURE__ */ (0, L.jsx)("dd", { children: d.admin ? /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [d.admin.name, /* @__PURE__ */ (0, L.jsx)("span", { children: d.admin.email_masked })] }) : "Sem administrador ativo" })] }),
								/* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("dt", { children: "Cliente desde" }), /* @__PURE__ */ (0, L.jsx)("dd", { children: d.created_at ? h(d.created_at) : "Não informado" })] })
							]
						})
					})
				]
			})]
		})
	] });
}
// resources/js/backoffice/company-record/link-unit.tsx
var X = {
	sem_configuracao: "O envio ao Fokus Law não está configurado neste ambiente.",
	sem_resposta: "O Law não respondeu. Tente de novo em alguns minutos.",
	recusado: "O Law recusou a consulta das unidades. Confira a Saúde da plataforma."
};
function Z({ context: e, companyId: t, unit: i, busy: s, onLink: c }) {
	let { data: l, error: u, retry: f } = d(e, `/backoffice/companies/${encodeURIComponent(t)}/law-units/${encodeURIComponent(i.id)}/link`, "Não foi possível carregar as unidades do Law."), [p, m] = (0, y.useState)(""), h = l?.units ?? [], g = h.find(({ id: e }) => e === p), _ = [...new Set(h.map(({ organization: e }) => e))], v = async (t) => {
		if (t.preventDefault(), !g || s) return;
		let r = i.people === 0 ? "" : ` ${n(i.people, "pessoa desta unidade recebe", "pessoas desta unidade recebem")} acesso a ela.`, a = g.people === 0 ? "" : ` No Law, ${n(g.people, "pessoa já usa", "pessoas já usam")} esta unidade: confirme que é a mesma.`;
		await window.BackofficeDialog.confirm({
			title: `Ligar ${i.name} ao Law?`,
			message: `O plano e os módulos seguem para a unidade ${g.name} (${g.organization}) do Law.${r}${a} A ligação não pode ser desfeita por esta tela.`,
			confirmText: "Ligar unidade",
			variant: "primary"
		}) && !await c(i, g) && !e.signal.aborted && f();
	};
	return /* @__PURE__ */ (0, L.jsx)(o, {
		id: "company-record-modules",
		title: `Ligar ${i.name} ao Law`,
		subtitle: "Escolha a unidade que já existe no Fokus Law. Sem a ligação, nada é enviado.",
		children: u ? /* @__PURE__ */ (0, L.jsx)(a, {
			message: u,
			onRetry: f
		}) : l ? l.state === "normal" ? h.length === 0 ? /* @__PURE__ */ (0, L.jsxs)(r, { children: [l.linked > 0 ? "Todas as unidades do Law já estão ligadas a uma unidade do Cloud." : "O Law ainda não tem unidades ativas.", " Crie a unidade no Law e volte aqui para ligá-la."] }) : /* @__PURE__ */ (0, L.jsxs)("form", {
			className: "company-record-link",
			"aria-labelledby": "company-record-modules",
			onSubmit: (e) => void v(e),
			children: [
				/* @__PURE__ */ (0, L.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "company-record-law-unit",
					children: [/* @__PURE__ */ (0, L.jsx)("span", { children: "Unidade no Fokus Law" }), /* @__PURE__ */ (0, L.jsxs)("select", {
						className: "fs-form-select",
						id: "company-record-law-unit",
						value: g?.id ?? "",
						onChange: (e) => m(e.target.value),
						"aria-describedby": "company-record-law-unit-note",
						required: !0,
						children: [/* @__PURE__ */ (0, L.jsx)("option", {
							value: "",
							children: "Escolha a unidade"
						}), _.map((e) => /* @__PURE__ */ (0, L.jsx)("optgroup", {
							label: e,
							children: h.filter((t) => t.organization === e).map(({ id: e, name: t }) => /* @__PURE__ */ (0, L.jsx)("option", {
								value: e,
								children: t
							}, e))
						}, e))]
					})]
				}),
				/* @__PURE__ */ (0, L.jsx)("p", {
					id: "company-record-law-unit-note",
					children: g ? g.people === 0 ? `Organização: ${g.organization}. Ninguém tem acesso a esta unidade no Law ainda.` : `Organização: ${g.organization}. ${n(g.people, "pessoa já tem", "pessoas já têm")} acesso a esta unidade no Law.` : "Só aparecem as unidades que ainda não estão ligadas."
				}),
				/* @__PURE__ */ (0, L.jsx)("button", {
					className: "fs-btn fs-btn-primary",
					type: "submit",
					"aria-disabled": s || void 0,
					children: s ? "Ligando…" : "Ligar ao Law"
				})
			]
		}) : /* @__PURE__ */ (0, L.jsx)(a, {
			message: X[l.state],
			onRetry: f
		}) : /* @__PURE__ */ (0, L.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/company-record/credit-sales.tsx
var ne = {
	aguardando_pagamento: ["Aguardando pagamento", "warning"],
	pago: ["Paga", "success"],
	devolvendo: ["Devolução em andamento", "warning"],
	devolvido: ["Devolvida", "secondary"],
	estornado: ["Desfeita no Mercado Pago", "danger"]
}, Q = (e) => n(e, "crédito", "créditos");
function re({ sales: e, timeZone: t }) {
	let a = (e) => e.status === "devolvido" ? `${_(e.refund_amount ?? 0)} devolvidos, por ${Q(e.revoked_credits ?? 0)} sem uso.` : e.status === "devolvendo" ? e.refund_refused ? "O Mercado Pago recusou a devolução. Há nova tentativa a cada 6 horas." : "O valor volta pelo Mercado Pago." : e.status === "estornado" ? e.revoked_credits === null ? "Aguardando o Law retirar os créditos." : `${n(e.revoked_credits, "crédito retirado", "créditos retirados")} do saldo.` : e.status === "pago" ? `${e.expires_at ? `Vale até ${h(e.expires_at)}.` : ""}${e.delivered ? "" : " Aguardando o Law receber os créditos."}`.trim() : null;
	return /* @__PURE__ */ (0, L.jsxs)(o, {
		id: "company-record-credit-sales",
		title: "Compras de créditos",
		subtitle: "Feitas pelo administrador da unidade, no Law. Não entram nos relatórios financeiros.",
		children: [/* @__PURE__ */ (0, L.jsx)(r, { children: e.pack ? /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
			"Pacote mensal: ",
			/* @__PURE__ */ (0, L.jsx)("strong", { children: Q(e.pack.credits) }),
			" por ",
			_(e.pack.amount),
			", desde ",
			h(e.pack.created_at),
			".",
			!e.pack.confirmed && " O Mercado Pago ainda não confirmou o valor novo da fatura."
		] }) : "Sem pacote mensal." }), e.orders.length === 0 ? /* @__PURE__ */ (0, L.jsx)(r, { children: "Nenhuma compra registrada." }) : /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [/* @__PURE__ */ (0, L.jsxs)(r, { children: [
			"Recebido: ",
			/* @__PURE__ */ (0, L.jsx)("strong", { children: _(e.received) }),
			". Devolvido: ",
			_(e.refunded),
			"."
		] }), /* @__PURE__ */ (0, L.jsx)("ul", {
			className: "backoffice-entries",
			children: e.orders.map((e) => {
				let n = a(e);
				return /* @__PURE__ */ (0, L.jsxs)("li", { children: [/* @__PURE__ */ (0, L.jsxs)("div", { children: [
					/* @__PURE__ */ (0, L.jsxs)("strong", { children: [
						Q(e.credits),
						", ",
						_(e.amount)
					] }),
					/* @__PURE__ */ (0, L.jsxs)("span", { children: [
						e.kind === "monthly" ? "Pacote mensal" : "Recarga avulsa",
						", ",
						i(e.paid_at ?? e.created_at, t)
					] }),
					n && /* @__PURE__ */ (0, L.jsx)("span", { children: n })
				] }), /* @__PURE__ */ (0, L.jsx)(s, {
					value: e.status,
					labels: ne
				})] }, e.id);
			})
		})] })]
	});
}
// resources/js/backoffice/company-record/message-credits.tsx
var ie = {
	sem_configuracao: "O envio ao Fokus Law não está configurado neste ambiente.",
	sem_resposta: "O Law não respondeu: o saldo não pôde ser consultado agora.",
	recusado: "O Law recusou a consulta do saldo. Confira a Saúde da plataforma."
}, $ = (e) => n(e, "crédito", "créditos");
function ae({ context: e, companyId: t, unit: n, canGrant: c }) {
	let l = `/backoffice/companies/${encodeURIComponent(t)}/law-units/${encodeURIComponent(n.id)}/message-credits`, { data: u, error: m, retry: h } = d(e, l, "Não foi possível carregar os créditos."), [g, _] = (0, y.useState)(null), [v, b] = (0, y.useState)(""), [x, S] = (0, y.useState)(""), [C, w] = (0, y.useState)(!1), [T, E] = (0, y.useState)(null), D = (0, y.useRef)(null), O = g ?? u, k = async (t) => {
		if (t.preventDefault(), C) return;
		let r = Number(v);
		if (await window.BackofficeDialog.confirm({
			title: `Conceder ${$(r)}?`,
			message: `A cortesia vai para ${n.name}. Cada crédito vale uma mensagem de WhatsApp. A concessão não pode ser desfeita por esta tela.`,
			confirmText: "Conceder",
			variant: "primary"
		}) && !e.signal.aborted) {
			w(!0), E(null), D.current ??= crypto.randomUUID();
			try {
				let t = await e.api.request(l, {
					method: "POST",
					body: {
						request_id: D.current,
						amount: r,
						reason: x
					}
				});
				if (e.signal.aborted) return;
				D.current = null, _(t), b(""), S(""), E({
					tone: "success",
					text: t.state === "normal" ? `${n.name} recebeu ${$(r)}.` : "Concessão registrada. O Law ainda não confirmou; o envio se repete a cada 5 minutos."
				});
			} catch (t) {
				if (e.signal.aborted) return;
				let n = t.status, r = n !== void 0 && n < 500 && n !== 408;
				r && (D.current = null), n === 409 && (_(null), h()), E({
					tone: "danger",
					text: r ? p(t, "O servidor recusou a concessão.") : "Não houve confirmação. Tente de novo sem mudar os campos: o pedido não se repete."
				});
			} finally {
				e.signal.aborted || w(!1);
			}
		}
	};
	return /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [/* @__PURE__ */ (0, L.jsx)(o, {
		id: "company-record-credits",
		title: "Créditos do WhatsApp",
		subtitle: "Cada crédito vale uma mensagem. O saldo é lido no Law na hora.",
		children: m && !O ? /* @__PURE__ */ (0, L.jsx)(a, {
			message: m,
			onRetry: h
		}) : O ? /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
			O.state === "normal" ? /* @__PURE__ */ (0, L.jsxs)(r, { children: [
				"Saldo: ",
				/* @__PURE__ */ (0, L.jsx)("strong", { children: $(O.balance ?? 0) }),
				", de ",
				(O.granted ?? 0).toLocaleString("pt-BR"),
				" recebidos."
			] }) : /* @__PURE__ */ (0, L.jsx)(r, { children: ie[O.state] }),
			O.grants.length > 0 && /* @__PURE__ */ (0, L.jsx)("ul", {
				className: "backoffice-entries",
				children: O.grants.map((e) => /* @__PURE__ */ (0, L.jsxs)("li", { children: [/* @__PURE__ */ (0, L.jsxs)("div", { children: [
					/* @__PURE__ */ (0, L.jsxs)("strong", { children: [$(e.amount), " de cortesia"] }),
					/* @__PURE__ */ (0, L.jsx)("span", { children: e.reason }),
					/* @__PURE__ */ (0, L.jsxs)("span", { children: [i(e.created_at, n.time_zone), e.created_by && `, por ${e.created_by}`] })
				] }), /* @__PURE__ */ (0, L.jsx)(s, {
					value: e.delivered ? "sim" : "nao",
					labels: {
						sim: ["No Law", "success"],
						nao: ["Aguardando o Law", "warning"]
					}
				})] }, e.id))
			}),
			c && n.status === "ativo" && /* @__PURE__ */ (0, L.jsxs)("form", {
				className: "company-record-link",
				"aria-label": "Conceder cortesia",
				onSubmit: (e) => void k(e),
				children: [
					/* @__PURE__ */ (0, L.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "company-record-credit-amount",
						children: [/* @__PURE__ */ (0, L.jsx)("span", { children: "Quantidade de créditos" }), /* @__PURE__ */ (0, L.jsx)("input", {
							className: "fs-form-control",
							id: "company-record-credit-amount",
							type: "number",
							inputMode: "numeric",
							min: 1,
							max: O.max_courtesy,
							step: 1,
							required: !0,
							value: v,
							onChange: (e) => b(e.target.value)
						})]
					}),
					/* @__PURE__ */ (0, L.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "company-record-credit-reason",
						children: [/* @__PURE__ */ (0, L.jsx)("span", { children: "Motivo (só a equipe vê)" }), /* @__PURE__ */ (0, L.jsx)("input", {
							className: "fs-form-control",
							id: "company-record-credit-reason",
							type: "text",
							minLength: 5,
							maxLength: 300,
							required: !0,
							value: x,
							onChange: (e) => S(e.target.value)
						})]
					}),
					/* @__PURE__ */ (0, L.jsxs)("p", { children: [
						"Até ",
						O.max_courtesy.toLocaleString("pt-BR"),
						" por vez."
					] }),
					/* @__PURE__ */ (0, L.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "submit",
						"aria-disabled": C || void 0,
						children: C ? "Concedendo…" : "Conceder cortesia"
					})
				]
			}),
			T && /* @__PURE__ */ (0, L.jsx)(f, { ...T })
		] }) : /* @__PURE__ */ (0, L.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	}), O?.sales && /* @__PURE__ */ (0, L.jsx)(re, {
		sales: O.sales,
		timeZone: n.time_zone
	})] });
}
// resources/js/backoffice/company-record/units-tab.tsx
function oe({ company: e, support: t }, n) {
	if (!t?.law_account) return null;
	let r = t.by_unit[n.id];
	return r ? `?chamado=${r}&entrar=1` : e.status === "ativa" && n.status === "ativo" ? `?empresa=${encodeURIComponent(e.id)}&unidade=${encodeURIComponent(n.id)}&entrar=1` : null;
}
function se({ context: e, record: t, selected: a, sending: c, onSelect: l, onResend: u, onLink: d }) {
	let { units: f, enabled: p } = t.law;
	if (!a) return /* @__PURE__ */ (0, L.jsx)(o, {
		id: "company-record-units",
		title: "Unidades no Fokus Law",
		children: /* @__PURE__ */ (0, L.jsx)(r, { children: "Esta empresa ainda não tem unidades do Fokus Law." })
	});
	let h = t.can_resend && p, g = oe(t, a);
	return /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
		!p && /* @__PURE__ */ (0, L.jsx)("div", {
			className: "company-record-notice",
			children: /* @__PURE__ */ (0, L.jsx)("p", { children: "O envio ao Fokus Law não está configurado neste ambiente. Os dados abaixo mostram só o que já foi enviado." })
		}),
		/* @__PURE__ */ (0, L.jsx)(o, {
			id: "company-record-units",
			title: "Unidades no Fokus Law",
			subtitle: "Plano e módulos seguem para o Law a cada 15 minutos; os acessos, quando mudam.",
			children: /* @__PURE__ */ (0, L.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				children: /* @__PURE__ */ (0, L.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "company-record-units",
					children: [/* @__PURE__ */ (0, L.jsx)("thead", { children: /* @__PURE__ */ (0, L.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, L.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Unidade"
						}),
						/* @__PURE__ */ (0, L.jsx)("th", {
							className: "backoffice-col--status",
							scope: "col",
							children: "Situação no Law"
						}),
						/* @__PURE__ */ (0, L.jsx)("th", {
							scope: "col",
							children: "Último envio aceito"
						}),
						/* @__PURE__ */ (0, L.jsx)("th", {
							className: "backoffice-col--number",
							scope: "col",
							children: "Pessoas"
						}),
						h && /* @__PURE__ */ (0, L.jsx)("th", {
							className: "backoffice-col--actions",
							scope: "col",
							children: /* @__PURE__ */ (0, L.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, L.jsx)("tbody", { children: f.map((e) => /* @__PURE__ */ (0, L.jsxs)("tr", {
						"data-selected": e.id === a.id || void 0,
						children: [
							/* @__PURE__ */ (0, L.jsxs)("th", {
								className: "backoffice-col--primary",
								scope: "row",
								"data-label": "Unidade",
								children: [/* @__PURE__ */ (0, L.jsx)("button", {
									className: "company-record-unit",
									type: "button",
									"aria-pressed": e.id === a.id,
									onClick: () => l(e),
									children: e.name
								}), e.status !== "ativo" && /* @__PURE__ */ (0, L.jsx)("small", { children: "Unidade inativa" })]
							}),
							/* @__PURE__ */ (0, L.jsx)("td", {
								className: "backoffice-col--status",
								"data-label": "Situação no Law",
								children: /* @__PURE__ */ (0, L.jsx)(s, {
									value: e.state,
									labels: D
								})
							}),
							/* @__PURE__ */ (0, L.jsx)("td", {
								"data-label": "Último envio aceito",
								children: e.last_accepted_at ? i(e.last_accepted_at, e.time_zone) : "Nenhum"
							}),
							/* @__PURE__ */ (0, L.jsxs)("td", {
								className: "backoffice-col--number",
								"data-label": "Pessoas",
								children: [e.people.toLocaleString("pt-BR"), e.pending_people > 0 && /* @__PURE__ */ (0, L.jsx)("small", { children: n(e.pending_people, "acesso não recebido", "acessos não recebidos") })]
							}),
							h && /* @__PURE__ */ (0, L.jsx)("td", {
								className: "backoffice-col--actions",
								"data-label": "Ações",
								children: e.state !== "sem_vinculo" && /* @__PURE__ */ (0, L.jsx)("button", {
									className: "fs-btn fs-btn-outline-primary",
									type: "button",
									"aria-label": `Reenviar ${e.name}`,
									"aria-disabled": c !== null || void 0,
									onClick: () => c === null && u(e),
									children: c === e.id ? "Enviando" : "Reenviar"
								})
							})
						]
					}, e.id)) })]
				})
			})
		}),
		a.state === "sem_vinculo" && h && a.status === "ativo" ? /* @__PURE__ */ (0, L.jsx)(Z, {
			context: e,
			companyId: t.company.id,
			unit: a,
			busy: c !== null,
			onLink: d
		}, a.id) : a.state === "sem_vinculo" ? /* @__PURE__ */ (0, L.jsx)(o, {
			id: "company-record-modules",
			title: a.name,
			children: /* @__PURE__ */ (0, L.jsxs)(r, { children: ["Esta unidade existe no Cloud, mas ainda não foi ligada a uma unidade do Law. Sem a ligação, nada é enviado.", a.status !== "ativo" && " Reative a unidade para ligá-la."] })
		}) : /* @__PURE__ */ (0, L.jsxs)("div", {
			className: "backoffice-columns",
			children: [/* @__PURE__ */ (0, L.jsxs)(o, {
				id: "company-record-modules",
				title: `Módulos da ${a.name}`,
				subtitle: "A situação no contrato e, ao lado, o que o Law já recebeu.",
				action: g && /* @__PURE__ */ (0, L.jsx)(m, {
					context: e,
					page: "team-support",
					href: "/backoffice/suporte",
					search: g,
					className: "fs-btn fs-btn-primary",
					children: "Abrir no Law"
				}),
				children: [a.modules.length === 0 ? /* @__PURE__ */ (0, L.jsx)(r, { children: "Nenhum módulo contratado." }) : /* @__PURE__ */ (0, L.jsx)("ul", {
					className: "backoffice-entries",
					children: a.modules.map((e) => /* @__PURE__ */ (0, L.jsxs)("li", { children: [/* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, L.jsx)("span", { children: e.state === "a_retirar" ? "Fora do contrato" : k[e.status] ?? e.status })] }), /* @__PURE__ */ (0, L.jsx)(s, {
						value: e.state,
						labels: O
					})] }, e.code))
				}), /* @__PURE__ */ (0, L.jsxs)("p", {
					className: "company-record-footnote",
					children: ["Processos, partes e documentos da unidade ficam apenas no Fokus Law.", t.support?.law_account === !1 && " Para abrir a unidade no Law, vincule a sua conta de suporte em Administradores."]
				})]
			}), /* @__PURE__ */ (0, L.jsx)(o, {
				id: "company-record-deliveries",
				title: "Últimos envios",
				children: a.deliveries.length === 0 ? /* @__PURE__ */ (0, L.jsx)(r, { children: "Nenhum envio registrado ainda." }) : /* @__PURE__ */ (0, L.jsx)("ul", {
					className: "backoffice-timeline",
					children: a.deliveries.map((e) => {
						let { subject: t, result: n } = P(e);
						return /* @__PURE__ */ (0, L.jsxs)("li", {
							"data-status": e.status,
							children: [/* @__PURE__ */ (0, L.jsx)("time", {
								dateTime: e.attempted_at,
								children: i(e.attempted_at, a.time_zone)
							}), /* @__PURE__ */ (0, L.jsxs)("div", { children: [/* @__PURE__ */ (0, L.jsx)("strong", { children: n }), /* @__PURE__ */ (0, L.jsx)("span", { children: t })] })]
						}, e.id);
					})
				})
			})]
		}),
		a.state !== "sem_vinculo" && /* @__PURE__ */ (0, L.jsx)(ae, {
			context: e,
			companyId: t.company.id,
			unit: a,
			canGrant: h
		}, a.id)
	] });
}
// resources/js/backoffice/company-record/company-record.tsx
var ce = [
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
function le({ context: e, companyId: t }) {
	let [n, r] = (0, y.useState)({ state: "loading" }), i = ce.filter(({ permission: t }) => t === null || e.permissions.has(t)), [o, c] = (0, y.useState)(() => i.find(({ id: e }) => e === new URLSearchParams(location.search).get("aba"))?.id ?? "resumo"), [l, u] = (0, y.useState)(() => new URLSearchParams(location.search).get("unidade")), [d, f] = (0, y.useState)(null), [g, _] = (0, y.useState)(null), v = (0, y.useRef)(/* @__PURE__ */ new Map()), b = (0, y.useCallback)(async () => {
		r({ state: "loading" });
		try {
			let n = await e.api.request(`/backoffice/companies/${encodeURIComponent(t)}/record`, { signal: e.signal });
			e.signal.aborted || r({
				state: "ready",
				record: n
			});
		} catch (t) {
			e.signal.aborted || r({
				state: "error",
				message: p(t, "Não foi possível carregar a empresa.")
			});
		}
	}, [t, e]);
	(0, y.useEffect)(() => {
		b();
	}, [b]);
	let S = (0, y.useRef)(!1);
	(0, y.useEffect)(() => {
		S.current && document.getElementById("company-record-modules")?.focus(), S.current = !1;
	}, [n]);
	let C = (e, t = !1) => {
		c(e);
		let n = new URLSearchParams(location.search);
		e === "resumo" ? n.delete("aba") : n.set("aba", e), n.delete("unidade"), history.replaceState(history.state, "", `${location.pathname}?${n}`), t && v.current.get(e)?.focus();
	}, w = (e) => {
		u(e);
		let t = new URLSearchParams(location.search);
		t.set("unidade", e), history.replaceState(history.state, "", `${location.pathname}?${t}`);
	}, T = (e) => {
		let t = i.findIndex(({ id: e }) => e === o), n = {
			ArrowRight: t + 1,
			ArrowLeft: t - 1,
			Home: 0,
			End: i.length - 1
		}[e.key];
		if (n === void 0) return;
		e.preventDefault();
		let r = i.at(n % i.length);
		r && C(r.id, !0);
	}, E = (e) => r((t) => t.state === "ready" ? {
		state: "ready",
		record: {
			...t.record,
			law: {
				...t.record.law,
				units: t.record.law.units.map((t) => t.id === e.id ? e : t)
			}
		}
	} : t), D = async (n) => {
		f(n.id), _(null), u(n.id);
		try {
			let r = await e.api.request(`/backoffice/companies/${encodeURIComponent(t)}/law-units/${encodeURIComponent(n.id)}/resend`, { method: "POST" });
			if (e.signal.aborted) return;
			E(r.unit), _(r.accepted ? {
				ok: !0,
				text: `O Law recebeu os dados da ${n.name}.`
			} : {
				ok: !1,
				text: `O Law não confirmou todos os dados da ${n.name}. Veja o motivo em Últimos envios.`
			});
		} catch (t) {
			e.signal.aborted || _({
				ok: !1,
				text: p(t, "Não foi possível reenviar agora.")
			});
		} finally {
			e.signal.aborted || f(null);
		}
	}, O = async (n, r) => {
		f(n.id), _(null), u(n.id);
		try {
			let i = await e.api.request(`/backoffice/companies/${encodeURIComponent(t)}/law-units/${encodeURIComponent(n.id)}/link`, {
				method: "POST",
				body: { law_unit: r.id }
			});
			if (e.signal.aborted) return !0;
			let a = `${n.name} foi ligada à unidade ${r.name} (${r.organization}) do Law`;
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
				text: n === 503 || n && n < 500 && n !== 408 ? p(t, "O servidor recusou a ligação.") : "Não houve confirmação do servidor. Recarregue a ficha e confira a unidade antes de tentar de novo."
			}), !1;
		} finally {
			e.signal.aborted || f(null);
		}
	}, k = /* @__PURE__ */ (0, L.jsx)(m, {
		context: e,
		page: "companies",
		href: "/backoffice/empresas",
		className: "company-record-back",
		children: "Voltar para Empresas"
	});
	if (n.state === "loading") return /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
		k,
		/* @__PURE__ */ (0, L.jsx)("h1", {
			className: "fs-u-visually-hidden",
			children: "Ficha da empresa"
		}),
		/* @__PURE__ */ (0, L.jsx)("p", {
			className: "fs-alert fs-alert-info",
			role: "status",
			children: "Carregando a ficha da empresa…"
		})
	] });
	if (n.state === "error") return /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
		k,
		/* @__PURE__ */ (0, L.jsx)("h1", {
			className: "fs-u-visually-hidden",
			children: "Ficha da empresa"
		}),
		/* @__PURE__ */ (0, L.jsx)(a, {
			message: n.message,
			onRetry: () => void b()
		})
	] });
	let { record: A } = n, j = A.law.units, M = j.find((e) => e.id === l) ?? j.find((e) => e.state === "desatualizada") ?? j[0];
	return /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [
		k,
		/* @__PURE__ */ (0, L.jsxs)("header", {
			className: "fs-page-layout backoffice-list-header",
			children: [/* @__PURE__ */ (0, L.jsxs)("div", {
				className: "fs-page-header-display",
				children: [
					/* @__PURE__ */ (0, L.jsx)("span", { children: "Ficha da empresa" }),
					/* @__PURE__ */ (0, L.jsx)("h1", { children: A.company.legal_name }),
					/* @__PURE__ */ (0, L.jsxs)("p", { children: [A.law.contract?.plan_name ?? "Sem plano do Fokus Law", A.company.created_at && `, cliente desde ${h(A.company.created_at)}`] })
				]
			}), /* @__PURE__ */ (0, L.jsx)(s, {
				value: A.company.status,
				labels: x
			})]
		}),
		/* @__PURE__ */ (0, L.jsx)("div", {
			className: "fs-tabs backoffice-list-tabs",
			role: "tablist",
			"aria-label": "Seções da ficha",
			onKeyDown: T,
			children: i.map(({ id: e, label: t }) => /* @__PURE__ */ (0, L.jsx)("button", {
				ref: (t) => {
					t && v.current.set(e, t);
				},
				className: `fs-nav-link${o === e ? " is-active" : ""}`,
				type: "button",
				role: "tab",
				id: `company-record-tab-${e}`,
				"aria-selected": o === e,
				"aria-controls": "company-record-panel",
				tabIndex: o === e ? 0 : -1,
				onClick: () => C(e),
				children: t
			}, e))
		}),
		/* @__PURE__ */ (0, L.jsx)("div", {
			className: g?.ok ? "fs-alert fs-alert-success" : "company-record-silent",
			role: "status",
			children: g?.ok && g.text
		}),
		g && !g.ok && /* @__PURE__ */ (0, L.jsx)("div", {
			className: "fs-alert fs-alert-danger",
			role: "alert",
			children: g.text
		}),
		/* @__PURE__ */ (0, L.jsxs)("div", {
			className: "company-record-panel",
			id: "company-record-panel",
			role: "tabpanel",
			"aria-labelledby": `company-record-tab-${o}`,
			children: [
				o === "resumo" && /* @__PURE__ */ (0, L.jsx)(Y, {
					context: e,
					record: A,
					onOpenUnit: (e) => {
						C("unidades", !0), w(e.id);
					},
					onOpenPayments: i.some(({ id: e }) => e === "pagamentos") ? () => C("pagamentos", !0) : null
				}),
				o === "unidades" && /* @__PURE__ */ (0, L.jsx)(se, {
					context: e,
					record: A,
					selected: M,
					sending: d,
					onSelect: (e) => w(e.id),
					onResend: (e) => void D(e),
					onLink: O
				}),
				o === "contrato" && /* @__PURE__ */ (0, L.jsx)(H, {
					context: e,
					record: A
				}),
				o === "pagamentos" && /* @__PURE__ */ (0, L.jsx)(W, {
					context: e,
					companyId: t
				}),
				o === "pessoas" && /* @__PURE__ */ (0, L.jsx)(J, {
					context: e,
					companyId: t
				}),
				o === "auditoria" && /* @__PURE__ */ (0, L.jsx)(B, {
					context: e,
					companyId: t
				})
			]
		})
	] });
}
// resources/js/backoffice/company-record/index.tsx
function ue(e, t) {
	let n = e.querySelector("[data-company-record]");
	if (!n) throw Error("A ficha da empresa não encontrou o seu contêiner.");
	let r = new URLSearchParams(location.search).get("id"), i = (0, b.createRoot)(n);
	return i.render(r ? /* @__PURE__ */ (0, L.jsx)(le, {
		context: t,
		companyId: r
	}) : /* @__PURE__ */ (0, L.jsxs)(L.Fragment, { children: [/* @__PURE__ */ (0, L.jsx)("h1", {
		className: "fs-u-visually-hidden",
		children: "Ficha da empresa"
	}), /* @__PURE__ */ (0, L.jsx)("div", {
		className: "fs-alert fs-alert-danger",
		role: "alert",
		children: "Abra a ficha pela lista de empresas. Este endereço não informa qual empresa mostrar."
	})] })), () => i.unmount();
}
export { ue as mount };
