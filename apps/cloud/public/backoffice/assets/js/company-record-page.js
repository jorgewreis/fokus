import { _ as e, a as t, b as n, c as r, f as i, g as a, h as o, l as s, m as c, n as l, o as u, p as d, s as f, t as p, u as m, v as h, y as g } from "./react-shared--t8ZLAtA.js";
import { t as _ } from "./react-shared-Bcg67Tj8.js";
// resources/js/backoffice/company-record/format.ts
var v = n(), y = g(), b = {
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
}, M = ({ type: t, status: n, amount: r }) => {
	if (t === "cadastro") return null;
	if (t === "convite") return j[n] ?? h(n);
	let i = t === "pagamento" ? S[n]?.[0] ?? h(n) : h(n);
	return r === null ? i : `${i}, ${e(r)}`;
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
}, F = (e) => P[e] ?? h(e.replace(/^[a-z]+\./, "")), I = {
	gateway: "Mercado Pago",
	system: "Rotina do sistema",
	customer: "Pessoa da empresa"
}, L = ({ actor_name: e, actor_type: t }) => e ?? I[t] ?? "Não identificado", R = i();
function z({ context: e, id: n, title: r, subtitle: i, action: a, query: o, columns: d, row: f, empty: p, noun: m }) {
	let [h, g] = (0, v.useState)({
		query: o,
		page: 1
	}), y = h.query === o ? h.page : 1, { data: b, error: x, loading: S, retry: C } = l(e, `${o}&page=${y}`, "Não foi possível carregar esta lista.");
	return /* @__PURE__ */ (0, R.jsx)(s, {
		id: n,
		title: r,
		subtitle: i,
		action: a,
		children: x ? /* @__PURE__ */ (0, R.jsx)(u, {
			message: x,
			onRetry: C
		}) : b ? b.data.length === 0 ? /* @__PURE__ */ (0, R.jsx)(t, { children: p }) : /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [/* @__PURE__ */ (0, R.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": S,
			children: /* @__PURE__ */ (0, R.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": n,
				children: [/* @__PURE__ */ (0, R.jsx)("thead", { children: /* @__PURE__ */ (0, R.jsx)("tr", { children: d.map(({ label: e, className: t }) => /* @__PURE__ */ (0, R.jsx)("th", {
					className: t,
					scope: "col",
					children: e
				}, e)) }) }), /* @__PURE__ */ (0, R.jsx)("tbody", { children: b.data.map((e) => /* @__PURE__ */ (0, R.jsx)("tr", { children: f(e) }, e.id)) })]
			})
		}), /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, R.jsx)("span", { children: c(b.meta.total, ...m) }), /* @__PURE__ */ (0, R.jsx)(_, {
				label: `Paginação: ${r}`,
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
					children: a(e.created_at)
				})
			})
		] })
	});
}
// resources/js/backoffice/company-record/contract-tab.tsx
function H({ context: n, subscription: r }) {
	let { data: i, error: s, retry: c } = l(n, `/backoffice/subscriptions/${encodeURIComponent(r.id)}`, "Não foi possível carregar este contrato.");
	if (s) return /* @__PURE__ */ (0, R.jsx)(u, {
		message: s,
		onRetry: c
	});
	if (!i) return /* @__PURE__ */ (0, R.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: "Carregando…"
	});
	let d = (i.base_monthly_amount ?? 0) - (i.monthly_amount ?? 0), f = [
		["Plano", i.plan_name ?? "Plano sem nome"],
		["Ciclo", T[i.billing_cycle ?? ""] ?? "Não informado"],
		["Mensalidade", i.monthly_amount === null ? "Não informada" : e(i.monthly_amount)],
		["Desconto", i.monthly_amount !== null && d > 0 ? `${e(d)} por mês` : "Nenhum"],
		["Período atual", i.current_period_starts_at && i.current_period_ends_at ? `${o(i.current_period_starts_at)} a ${o(i.current_period_ends_at)}` : "Não informado"],
		...i.cancel_at ? [["Encerra em", o(i.cancel_at)]] : []
	];
	return /* @__PURE__ */ (0, R.jsxs)("div", {
		className: "company-record-contract",
		children: [
			/* @__PURE__ */ (0, R.jsx)("dl", {
				className: "backoffice-facts",
				children: f.map(([e, t]) => /* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: e }), /* @__PURE__ */ (0, R.jsx)("dd", { children: t })] }, e))
			}),
			/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("h3", { children: "Itens contratados" }), i.items.length === 0 ? /* @__PURE__ */ (0, R.jsx)(t, { children: "Nenhum item informado." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
				className: "backoffice-entries",
				children: i.items.map((t) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsx)("div", { children: /* @__PURE__ */ (0, R.jsx)("strong", { children: t.name }) }), /* @__PURE__ */ (0, R.jsxs)("span", { children: [
					t.quantity,
					" × ",
					e(t.unit_price)
				] })] }, t.id))
			})] }),
			/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("h3", { children: "Mudanças do contrato" }), i.history.length === 0 ? /* @__PURE__ */ (0, R.jsx)(t, { children: "Nenhuma mudança registrada." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
				className: "backoffice-entries",
				children: i.history.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: A(e.type) }), /* @__PURE__ */ (0, R.jsxs)("span", { children: [a(e.created_at), e.reason && `, ${e.reason}`] })] }), /* @__PURE__ */ (0, R.jsx)(m, {
					value: e.status,
					labels: C
				})] }, e.id))
			})] })
		]
	});
}
function U({ context: e, record: n }) {
	let { subscriptions: i, company: a } = n;
	if (i.length === 0) return /* @__PURE__ */ (0, R.jsx)(s, {
		id: "backoffice-entries",
		title: "Contratos",
		children: /* @__PURE__ */ (0, R.jsx)(t, { children: "Esta empresa ainda não tem assinatura." })
	});
	let o = `?${new URLSearchParams({ q: a.legal_name })}`;
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [i.map((t) => /* @__PURE__ */ (0, R.jsx)(s, {
		id: `company-record-contract-${t.id}`,
		title: t.product_name,
		action: /* @__PURE__ */ (0, R.jsx)(m, {
			value: t.status,
			labels: x
		}),
		children: /* @__PURE__ */ (0, R.jsx)(H, {
			context: e,
			subscription: t
		})
	}, t.id)), /* @__PURE__ */ (0, R.jsx)(r, {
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
function G({ context: t, companyId: n }) {
	return /* @__PURE__ */ (0, R.jsx)(z, {
		context: t,
		id: "company-record-payments",
		title: "Pagamentos",
		subtitle: "Todas as cobranças da empresa, da mais recente à mais antiga.",
		query: `/backoffice/payments?company_id=${encodeURIComponent(n)}&per_page=20`,
		columns: W,
		empty: "Nenhuma cobrança registrada para esta empresa.",
		noun: ["cobrança", "cobranças"],
		row: (t) => /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
			/* @__PURE__ */ (0, R.jsx)("th", {
				className: "backoffice-col--primary",
				scope: "row",
				"data-label": "Cobrança",
				children: a(t.created_at)
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				className: "backoffice-col--status",
				"data-label": "Status",
				children: /* @__PURE__ */ (0, R.jsx)(m, {
					value: t.status,
					labels: S
				})
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				className: "backoffice-col--number",
				"data-label": "Valor",
				children: e(t.amount)
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Período",
				children: t.billing_period_starts_at && t.billing_period_ends_at ? `${o(t.billing_period_starts_at)} a ${o(t.billing_period_ends_at)}` : "Não informado"
			}),
			/* @__PURE__ */ (0, R.jsx)("td", {
				"data-label": "Pago em",
				children: t.paid_at ? a(t.paid_at) : "Ainda não pago"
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
				e.valid_until && `, até ${d(e.valid_until.slice(0, 10))}`,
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
				children: [/* @__PURE__ */ (0, R.jsx)(m, {
					value: e.status,
					labels: w
				}), e.invitation_expires_at && /* @__PURE__ */ (0, R.jsxs)("small", { children: [
					new Date(e.invitation_expires_at) < /* @__PURE__ */ new Date() ? "Venceu em" : "Vence em",
					" ",
					a(e.invitation_expires_at)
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
function X({ context: n, record: i, onOpenUnit: l, onOpenPayments: u }) {
	let { company: p, law: h, subscriptions: g, activity: _, support: v } = i, y = g.filter((e) => e.status !== "encerrada"), b = y.reduce((e, t) => e + (t.monthly_amount ?? 0), 0), S = h.units.filter((e) => e.state === "desatualizada"), C = h.units.filter((e) => e.state !== "sem_vinculo"), w = S[0], T = y.filter((e) => e.status === "inadimplente");
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		T.length > 0 && /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "company-record-notice",
			children: [/* @__PURE__ */ (0, R.jsx)("p", { children: /* @__PURE__ */ (0, R.jsx)("strong", { children: T.length === 1 ? `A assinatura do ${T[0]?.product_name} está inadimplente.` : `${T.length} assinaturas estão inadimplentes.` }) }), u && /* @__PURE__ */ (0, R.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: u,
				children: "Ver pagamentos"
			})]
		}),
		w && /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "company-record-notice",
			children: [/* @__PURE__ */ (0, R.jsxs)("p", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: S.length === 1 ? `A ${w.name} está desatualizada no Law.` : `${S.length} unidades estão desatualizadas no Law.` }), S.length === 1 && w.last_accepted_at && ` O último envio aceito foi em ${a(w.last_accepted_at, w.time_zone)}.`] }), /* @__PURE__ */ (0, R.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => l(w),
				children: "Ver unidade"
			})]
		}),
		/* @__PURE__ */ (0, R.jsxs)("dl", {
			className: "backoffice-metrics",
			children: [
				/* @__PURE__ */ (0, R.jsx)(f, {
					label: "Mensalidade",
					value: e(b),
					note: c(y.length, "assinatura em vigor", "assinaturas em vigor")
				}),
				/* @__PURE__ */ (0, R.jsx)(f, {
					label: "Pessoas ativas",
					value: i.people.toLocaleString("pt-BR"),
					note: "Com acesso à empresa"
				}),
				/* @__PURE__ */ (0, R.jsx)(f, {
					label: "Módulos do Law",
					value: String(h.contract?.modules.length ?? 0),
					note: h.contract?.plan_name ?? "Sem plano do Law"
				}),
				/* @__PURE__ */ (0, R.jsx)(f, {
					label: "Unidades ligadas",
					value: String(C.length),
					note: `de ${c(h.units.length, "unidade cadastrada", "unidades cadastradas")}`
				})
			]
		}),
		/* @__PURE__ */ (0, R.jsxs)("div", {
			className: "backoffice-columns",
			children: [/* @__PURE__ */ (0, R.jsx)(s, {
				id: "company-record-activity",
				title: "O que aconteceu",
				subtitle: "Cadastro, convites, cobranças e mudanças de contrato mais recentes.",
				children: _.length === 0 ? /* @__PURE__ */ (0, R.jsx)(t, { children: "Nada registrado ainda." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "backoffice-timeline",
					children: _.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsx)("time", {
						dateTime: e.at,
						children: a(e.at)
					}), /* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: A(e.type) }), /* @__PURE__ */ (0, R.jsx)("span", { children: M(e) })] })] }, e.id))
				})
			}), /* @__PURE__ */ (0, R.jsxs)("div", {
				className: "company-record-stack",
				children: [
					v && /* @__PURE__ */ (0, R.jsx)(s, {
						id: "company-record-support",
						title: "Chamados",
						subtitle: v.open === 0 ? "Nenhum aberto" : c(v.open, "aberto", "abertos"),
						action: /* @__PURE__ */ (0, R.jsx)(r, {
							context: n,
							page: "team-support",
							href: "/backoffice/suporte",
							search: `?empresa=${encodeURIComponent(p.id)}`,
							className: "backoffice-link",
							children: "Abrir chamado"
						}),
						children: v.tickets.length > 0 && /* @__PURE__ */ (0, R.jsx)("ul", {
							className: "backoffice-entries",
							children: v.tickets.map((e) => /* @__PURE__ */ (0, R.jsx)("li", { children: /* @__PURE__ */ (0, R.jsxs)("div", { children: [
								/* @__PURE__ */ (0, R.jsx)(r, {
									context: n,
									page: "team-support",
									href: "/backoffice/suporte",
									search: `?chamado=${e.id}`,
									className: "backoffice-link",
									children: e.code
								}),
								/* @__PURE__ */ (0, R.jsx)("span", { children: e.subject }),
								/* @__PURE__ */ (0, R.jsxs)("span", { children: [
									e.unit ?? "Nenhuma unidade específica",
									", aberto em ",
									o(e.opened_at)
								] })
							] }) }, e.id))
						})
					}),
					/* @__PURE__ */ (0, R.jsxs)(s, {
						id: "company-record-contract",
						title: "Contratos",
						children: [g.length === 0 ? /* @__PURE__ */ (0, R.jsx)(t, { children: "Esta empresa ainda não tem assinatura." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
							className: "backoffice-entries",
							children: g.map((t) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: t.plan_name ?? "Plano sem nome" }), /* @__PURE__ */ (0, R.jsxs)("span", { children: [t.product_name, t.monthly_amount !== null && `, ${e(t.monthly_amount)} por mês`] })] }), /* @__PURE__ */ (0, R.jsx)(m, {
								value: t.status,
								labels: x
							})] }, t.id))
						}), h.contract?.valid_until && /* @__PURE__ */ (0, R.jsxs)("p", {
							className: "company-record-footnote",
							children: [
								"Vigência do Law até ",
								d(h.contract.valid_until),
								"."
							]
						})]
					}),
					/* @__PURE__ */ (0, R.jsx)(s, {
						id: "company-record-details",
						title: "Cadastro",
						children: /* @__PURE__ */ (0, R.jsxs)("dl", {
							className: "backoffice-facts",
							children: [
								/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: p.document_type === "cpf" ? "CPF" : "CNPJ" }), /* @__PURE__ */ (0, R.jsx)("dd", { children: p.document_masked })] }),
								/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: "Administração" }), /* @__PURE__ */ (0, R.jsx)("dd", { children: p.admin ? /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [p.admin.name, /* @__PURE__ */ (0, R.jsx)("span", { children: p.admin.email_masked })] }) : "Sem administrador ativo" })] }),
								/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("dt", { children: "Cliente desde" }), /* @__PURE__ */ (0, R.jsx)("dd", { children: p.created_at ? o(p.created_at) : "Não informado" })] })
							]
						})
					})
				]
			})]
		})
	] });
}
// resources/js/backoffice/company-record/units-tab.tsx
function Z({ record: e, selected: n, sending: r, onSelect: i, onResend: o }) {
	let { units: l, enabled: u } = e.law;
	if (!n) return /* @__PURE__ */ (0, R.jsx)(s, {
		id: "company-record-units",
		title: "Unidades no Fokus Law",
		children: /* @__PURE__ */ (0, R.jsx)(t, { children: "Esta empresa ainda não tem unidades do Fokus Law." })
	});
	let d = e.can_resend && u;
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		!u && /* @__PURE__ */ (0, R.jsx)("div", {
			className: "company-record-notice",
			children: /* @__PURE__ */ (0, R.jsx)("p", { children: "O envio ao Fokus Law não está configurado neste ambiente. Os dados abaixo mostram só o que já foi enviado." })
		}),
		/* @__PURE__ */ (0, R.jsx)(s, {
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
						d && /* @__PURE__ */ (0, R.jsx)("th", {
							className: "backoffice-col--actions",
							scope: "col",
							children: /* @__PURE__ */ (0, R.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, R.jsx)("tbody", { children: l.map((e) => /* @__PURE__ */ (0, R.jsxs)("tr", {
						"data-selected": e.id === n.id || void 0,
						children: [
							/* @__PURE__ */ (0, R.jsxs)("th", {
								className: "backoffice-col--primary",
								scope: "row",
								"data-label": "Unidade",
								children: [/* @__PURE__ */ (0, R.jsx)("button", {
									className: "company-record-unit",
									type: "button",
									"aria-pressed": e.id === n.id,
									onClick: () => i(e),
									children: e.name
								}), e.status !== "ativo" && /* @__PURE__ */ (0, R.jsx)("small", { children: "Unidade inativa" })]
							}),
							/* @__PURE__ */ (0, R.jsx)("td", {
								className: "backoffice-col--status",
								"data-label": "Situação no Law",
								children: /* @__PURE__ */ (0, R.jsx)(m, {
									value: e.state,
									labels: E
								})
							}),
							/* @__PURE__ */ (0, R.jsx)("td", {
								"data-label": "Último envio aceito",
								children: e.last_accepted_at ? a(e.last_accepted_at, e.time_zone) : "Nenhum"
							}),
							/* @__PURE__ */ (0, R.jsxs)("td", {
								className: "backoffice-col--number",
								"data-label": "Pessoas",
								children: [e.people.toLocaleString("pt-BR"), e.pending_people > 0 && /* @__PURE__ */ (0, R.jsx)("small", { children: c(e.pending_people, "acesso não recebido", "acessos não recebidos") })]
							}),
							d && /* @__PURE__ */ (0, R.jsx)("td", {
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
		n.state === "sem_vinculo" ? /* @__PURE__ */ (0, R.jsx)(s, {
			id: "company-record-modules",
			title: n.name,
			children: /* @__PURE__ */ (0, R.jsx)(t, { children: "Esta unidade existe no Cloud, mas ainda não foi ligada a uma unidade do Law. Sem a ligação, nada é enviado." })
		}) : /* @__PURE__ */ (0, R.jsxs)("div", {
			className: "backoffice-columns",
			children: [/* @__PURE__ */ (0, R.jsxs)(s, {
				id: "company-record-modules",
				title: `Módulos da ${n.name}`,
				subtitle: "A situação no contrato e, ao lado, o que o Law já recebeu.",
				children: [n.modules.length === 0 ? /* @__PURE__ */ (0, R.jsx)(t, { children: "Nenhum módulo contratado." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "backoffice-entries",
					children: n.modules.map((e) => /* @__PURE__ */ (0, R.jsxs)("li", { children: [/* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, R.jsx)("span", { children: e.state === "a_retirar" ? "Fora do contrato" : O[e.status] ?? e.status })] }), /* @__PURE__ */ (0, R.jsx)(m, {
						value: e.state,
						labels: D
					})] }, e.code))
				}), /* @__PURE__ */ (0, R.jsx)("p", {
					className: "company-record-footnote",
					children: "Processos, partes e documentos da unidade ficam apenas no Fokus Law."
				})]
			}), /* @__PURE__ */ (0, R.jsx)(s, {
				id: "company-record-deliveries",
				title: "Últimos envios",
				children: n.deliveries.length === 0 ? /* @__PURE__ */ (0, R.jsx)(t, { children: "Nenhum envio registrado ainda." }) : /* @__PURE__ */ (0, R.jsx)("ul", {
					className: "backoffice-timeline",
					children: n.deliveries.map((e) => {
						let { subject: t, result: r } = N(e);
						return /* @__PURE__ */ (0, R.jsxs)("li", {
							"data-status": e.status,
							children: [/* @__PURE__ */ (0, R.jsx)("time", {
								dateTime: e.attempted_at,
								children: a(e.attempted_at, n.time_zone)
							}), /* @__PURE__ */ (0, R.jsxs)("div", { children: [/* @__PURE__ */ (0, R.jsx)("strong", { children: r }), /* @__PURE__ */ (0, R.jsx)("span", { children: t })] })]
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
	let [n, i] = (0, v.useState)({ state: "loading" }), a = Q.filter(({ permission: t }) => t === null || e.permissions.has(t)), [s, c] = (0, v.useState)(() => a.find(({ id: e }) => e === new URLSearchParams(location.search).get("aba"))?.id ?? "resumo"), [l, d] = (0, v.useState)(null), [f, h] = (0, v.useState)(null), [g, _] = (0, v.useState)(null), y = (0, v.useRef)(/* @__PURE__ */ new Map()), x = (0, v.useCallback)(async () => {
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
				message: p(t, "Não foi possível carregar a empresa.")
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
		let t = a.findIndex(({ id: e }) => e === s), n = {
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
		h(n.id), _(null), d(n.id);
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
				text: p(t, "Não foi possível reenviar agora.")
			});
		} finally {
			e.signal.aborted || h(null);
		}
	}, T = /* @__PURE__ */ (0, R.jsx)(r, {
		context: e,
		page: "companies",
		href: "/backoffice/empresas",
		className: "company-record-back",
		children: "Voltar para Empresas"
	});
	if (n.state === "loading") return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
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
	if (n.state === "error") return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		T,
		/* @__PURE__ */ (0, R.jsx)("h1", {
			className: "fs-u-visually-hidden",
			children: "Ficha da empresa"
		}),
		/* @__PURE__ */ (0, R.jsx)(u, {
			message: n.message,
			onRetry: () => void x()
		})
	] });
	let { record: E } = n, D = E.law.units, O = D.find((e) => e.id === l) ?? D.find((e) => e.state === "desatualizada") ?? D[0];
	return /* @__PURE__ */ (0, R.jsxs)(R.Fragment, { children: [
		T,
		/* @__PURE__ */ (0, R.jsxs)("header", {
			className: "fs-page-layout backoffice-list-header",
			children: [/* @__PURE__ */ (0, R.jsxs)("div", {
				className: "fs-page-header-display",
				children: [
					/* @__PURE__ */ (0, R.jsx)("span", { children: "Ficha da empresa" }),
					/* @__PURE__ */ (0, R.jsx)("h1", { children: E.company.legal_name }),
					/* @__PURE__ */ (0, R.jsxs)("p", { children: [E.law.contract?.plan_name ?? "Sem plano do Fokus Law", E.company.created_at && `, cliente desde ${o(E.company.created_at)}`] })
				]
			}), /* @__PURE__ */ (0, R.jsx)(m, {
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
				className: `fs-nav-link${s === e ? " is-active" : ""}`,
				type: "button",
				role: "tab",
				id: `company-record-tab-${e}`,
				"aria-selected": s === e,
				"aria-controls": "company-record-panel",
				tabIndex: s === e ? 0 : -1,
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
			"aria-labelledby": `company-record-tab-${s}`,
			children: [
				s === "resumo" && /* @__PURE__ */ (0, R.jsx)(X, {
					context: e,
					record: E,
					onOpenUnit: (e) => {
						d(e.id), S("unidades", !0);
					},
					onOpenPayments: a.some(({ id: e }) => e === "pagamentos") ? () => S("pagamentos", !0) : null
				}),
				s === "unidades" && /* @__PURE__ */ (0, R.jsx)(Z, {
					record: E,
					selected: O,
					sending: f,
					onSelect: (e) => d(e.id),
					onResend: (e) => void w(e)
				}),
				s === "contrato" && /* @__PURE__ */ (0, R.jsx)(U, {
					context: e,
					record: E
				}),
				s === "pagamentos" && /* @__PURE__ */ (0, R.jsx)(G, {
					context: e,
					companyId: t
				}),
				s === "pessoas" && /* @__PURE__ */ (0, R.jsx)(Y, {
					context: e,
					companyId: t
				}),
				s === "auditoria" && /* @__PURE__ */ (0, R.jsx)(V, {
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
