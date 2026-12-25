import { C as e, S as t, a as n, b as r, d as i, g as a, i as o, l as s, m as c, n as l, p as u, r as d, s as f, u as p, v as m, w as h, x as g, y as _ } from "./react-shared-BWFN48VQ.js";
import { t as v } from "./react-shared-DYLYHxjJ.js";
import { t as y } from "./react-shared-DdE0tX5E.js";
// resources/js/backoffice/health/format.ts
var b = e(), x = (e) => {
	let t = Math.max(0, Math.floor((Date.now() - Date.parse(e)) / 6e4));
	return t < 60 ? `${t} min` : t < 2880 ? `${Math.floor(t / 60)} h` : `${Math.floor(t / 1440)} dias`;
}, S = {
	law_resumo: ["Fokus Law: plano e módulos", "Envio a cada 15 minutos"],
	law_lotacao: ["Fokus Law: lotações", "Envio a cada mudança"],
	mercado_pago: ["Mercado Pago", "Avisos de pagamento"],
	email: ["E-mail", "Convites, códigos e avisos"],
	lead_uso: ["Fokus Lead: uso", "Recebido uma vez por dia"]
}, ee = {
	customer: "Pessoa da empresa",
	anonymous: "Não identificado",
	gateway: "Mercado Pago",
	system: "Rotina do sistema"
}, C = ({ actor: e, actor_type: t }) => e ?? ee[t] ?? "Conta removida", w = {
	scheduler: "Rotina agendada",
	webhook: "Aviso do Mercado Pago",
	cli: "Comando interno",
	http: "Requisição ao servidor"
}, T = {
	billing_checkout_attempt: "Tentativa de cobrança",
	catalog_publication: "Publicação do catálogo",
	company: "Empresa",
	company_membership: "Vínculo com a empresa",
	law_unit: "Unidade",
	module: "Módulo",
	payment: "Pagamento",
	payment_reconciliation_alert: "Divergência",
	plan: "Plano",
	platform_admin: "Administrador",
	platform_support_session: "Acesso de suporte",
	product: "Produto",
	product_interest: "Interessado",
	refund_request: "Reembolso",
	subscription: "Assinatura",
	support_ticket: "Chamado",
	usage_ingestion_credential: "Credencial de uso",
	user: "Usuário",
	voucher: "Voucher",
	voucher_code_batch: "Lote de códigos"
}, E = (e) => T[e] ?? g(e), D = {
	active: "Ativo",
	amount: "Valor",
	available_standalone: "Vendido separado",
	base_amount: "Valor de base",
	base_name: "Nome base",
	benefit_duration: "Duração do benefício",
	benefit_ends_at: "Fim do benefício",
	capability_codes: "Funções",
	capability_custom_names: "Nomes das funções",
	category: "Categoria",
	code: "Código",
	commercial_content: "Texto comercial",
	commercial_description: "Descrição comercial",
	context_code: "Contexto",
	deactivated_at: "Desativação",
	dependency_ids: "Módulos exigidos",
	description: "Descrição",
	discount_amount: "Desconto",
	discount_type: "Tipo de desconto",
	discount_value: "Valor do desconto",
	display_order: "Ordem de exibição",
	email: "E-mail",
	ends_at: "Fim",
	featured: "Destaque",
	fields: "Campos alterados",
	grace_ends_at: "Fim da tolerância",
	impact: "Alcance",
	incompatibility_ids: "Módulos incompatíveis",
	internal_status: "Situação no Cloud",
	law_unit_id: "Unidade",
	legal_name: "Razão social",
	locked_until: "Bloqueio até",
	manual_blocked_at: "Bloqueio pela equipe",
	mercado_pago_status: "Situação no Mercado Pago",
	module_code: "Código do módulo",
	module_ids: "Módulos",
	monthly_amount: "Valor mensal",
	monthly_price: "Preço mensal",
	name: "Nome",
	notes: "Observações",
	origin: "Origem",
	personalizations: "Personalizações",
	plan_id: "Plano",
	price_is_estimate: "Preço estimado",
	product_id: "Produto",
	public_name: "Nome público",
	published_version: "Versão publicada",
	redemption_limit: "Limite de resgates",
	redemption_limit_per_company: "Limite por empresa",
	refund_amount: "Valor do reembolso",
	role: "Papel",
	role_id: "Papel",
	segment: "Segmento",
	segments: "Segmentos",
	starts_at: "Início",
	status: "Situação",
	subscription_id: "Assinatura",
	system: "Sistema",
	technical_description: "Descrição técnica",
	trade_name: "Nome fantasia",
	type: "Tipo"
}, te = (e) => D[e] ?? g(e), ne = /* @__PURE__ */ new Set([
	"amount",
	"base_amount",
	"discount_amount",
	"monthly_amount",
	"monthly_price",
	"refund_amount"
]), O = {
	true: "Sim",
	false: "Não"
}, k = (e, t) => t ? ne.has(e) && Number.isFinite(Number(t)) ? r(Number(t)) : /^\d{4}-\d\d-\d\dT.+(Z|[+-]\d\d:\d\d)$/.test(t) ? _(t) : O[t] ?? t : "Vazio", A = u();
function j({ context: e }) {
	let n = l(e, "/backoffice/health", "Não foi possível carregar a situação dos serviços."), r = l(e, "/backoffice/health/law", "Não foi possível consultar o Fokus Law."), i = l(e, "/backoffice/audit?per_page=5", "Não foi possível carregar a trilha."), a = () => {
		n.retry(), r.retry(), i.retry();
	}, s = v(e, a, "a situação dos envios ao Law"), c = n.loading || r.loading, { data: u } = n, m = async () => {
		await window.BackofficeDialog.confirm({
			title: "Reenviar tudo ao Law?",
			message: "Plano, módulos e lotações de todas as unidades ligadas são enviados de novo, começando pelas que pararam. O Law só atualiza os dados, sem duplicar nada.",
			confirmText: "Reenviar tudo"
		}) && await s.run("/backoffice/health/law-units/resend", { done: M });
	};
	return /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [
		/* @__PURE__ */ (0, A.jsx)(o, {
			context: e,
			area: "Auditoria e saúde",
			title: "Saúde",
			description: "Os serviços ligados à plataforma e o que parou.",
			children: /* @__PURE__ */ (0, A.jsx)("button", {
				className: "fs-btn fs-btn-primary",
				type: "button",
				disabled: c,
				onClick: a,
				children: c ? "Verificando…" : "Verificar agora"
			})
		}),
		s.notice && /* @__PURE__ */ (0, A.jsx)(d, { ...s.notice }),
		u?.scheduler.state === "parado" && u.scheduler.last_run_at && /* @__PURE__ */ (0, A.jsx)(d, {
			tone: "danger",
			text: `O agendador do servidor parou: nenhuma rotina roda desde ${t(u.scheduler.last_run_at)}. Envios ao Law, conciliação e prazos ficam sem atualização até ele voltar.`
		}),
		/* @__PURE__ */ (0, A.jsx)(p, {
			id: "health-services-title",
			title: "Serviços",
			subtitle: u ? `${N(u.services)} Verificado: ${t(u.checked_at)}.` : void 0,
			action: u?.can_resend && /* @__PURE__ */ (0, A.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				disabled: s.busy,
				onClick: () => void m(),
				children: s.busy ? "Reenviando…" : "Reenviar tudo ao Law"
			}),
			children: n.error ? /* @__PURE__ */ (0, A.jsx)(f, {
				message: n.error,
				onRetry: n.retry
			}) : u ? /* @__PURE__ */ (0, A.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": n.loading,
				children: /* @__PURE__ */ (0, A.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "health-services-title",
					children: [/* @__PURE__ */ (0, A.jsx)(P, {
						first: "Serviço",
						action: !0
					}), /* @__PURE__ */ (0, A.jsxs)("tbody", { children: [/* @__PURE__ */ (0, A.jsx)(F, { law: r }), u.services.map((t) => /* @__PURE__ */ (0, A.jsx)(I, {
						context: e,
						service: t
					}, t.code))] })]
				})
			}) : /* @__PURE__ */ (0, A.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			})
		}),
		/* @__PURE__ */ (0, A.jsx)(z, {
			context: e,
			law: r
		}),
		u && /* @__PURE__ */ (0, A.jsx)(V, {
			routines: u.routines,
			loading: n.loading
		}),
		/* @__PURE__ */ (0, A.jsx)(H, {
			context: e,
			trail: i
		})
	] });
}
var M = ({ accepted: e, refused: t, remaining: n }) => {
	let r = [
		`${a(e, "unidade atualizada", "unidades atualizadas")} no Law.`,
		t > 0 && `${a(t, "não foi aceita", "não foram aceitas")}: veja quais na tabela abaixo.`,
		n > 0 && `${a(n, "ficou", "ficaram")} para a próxima vez, porque o Law demorou a responder.`
	].filter(Boolean).join(" ");
	return {
		tone: t || n ? "danger" : "success",
		text: r
	};
}, N = (e) => {
	let t = e.filter(({ state: e }) => e === "atencao").length;
	return t === 0 ? "Nenhum pede atenção." : `${a(t, "pede atenção", "pedem atenção")}.`;
}, P = ({ first: e, action: t = !1 }) => /* @__PURE__ */ (0, A.jsx)("thead", { children: /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
	/* @__PURE__ */ (0, A.jsx)("th", {
		className: "backoffice-col--primary",
		scope: "col",
		children: e
	}),
	/* @__PURE__ */ (0, A.jsx)("th", {
		scope: "col",
		children: "Situação"
	}),
	/* @__PURE__ */ (0, A.jsx)("th", {
		scope: "col",
		children: "Último sucesso"
	}),
	/* @__PURE__ */ (0, A.jsx)("th", {
		scope: "col",
		children: "Falhas em 24 h"
	}),
	t && /* @__PURE__ */ (0, A.jsx)("th", {
		className: "backoffice-col--action",
		scope: "col",
		children: /* @__PURE__ */ (0, A.jsx)("span", {
			className: "fs-u-visually-hidden",
			children: "Ações"
		})
	})
] }) }), re = {
	normal: ["Normal", "success"],
	sem_resposta: ["Sem resposta", "danger"],
	recusado: ["Recusou a consulta", "danger"],
	sem_configuracao: ["Sem configuração", "secondary"],
	sem_unidade: ["Sem uso", "secondary"]
};
function F({ law: { data: e, error: t, loading: n } }) {
	return /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, A.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Serviço",
			children: [/* @__PURE__ */ (0, A.jsx)("strong", { children: "Fokus Law: sistema" }), /* @__PURE__ */ (0, A.jsx)("small", { children: "Perguntado nesta verificação" })]
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Situação",
			children: n ? "Verificando…" : t || !e ? "Não verificado" : /* @__PURE__ */ (0, A.jsx)(i, {
				value: e.state,
				labels: re
			})
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Último sucesso",
			children: !n && e?.state === "normal" ? "Agora" : "Não medido"
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Falhas em 24 h",
			children: "Não medido"
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações"
		})
	] });
}
function I({ context: e, service: n }) {
	let [r, a] = S[n.code] ?? [n.code, ""], { units: o } = n;
	return /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, A.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Serviço",
			children: [/* @__PURE__ */ (0, A.jsx)("strong", { children: r }), /* @__PURE__ */ (0, A.jsx)("small", { children: a })]
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Situação",
			children: /* @__PURE__ */ (0, A.jsx)(i, {
				value: n.state,
				labels: c
			})
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Último sucesso",
			children: n.last_success_at ? t(n.last_success_at) : "Nenhum"
		}),
		/* @__PURE__ */ (0, A.jsxs)("td", {
			"data-label": "Falhas em 24 h",
			children: [n.failures.toLocaleString("pt-BR"), o && o.total > 0 && /* @__PURE__ */ (0, A.jsxs)("small", { children: [o.first.map((e) => e.name).join(", "), o.total > o.first.length && ` e mais ${o.total - o.first.length}`] })]
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações",
			children: /* @__PURE__ */ (0, A.jsx)(L, {
				context: e,
				service: n,
				name: r
			})
		})
	] });
}
function L({ context: e, service: { code: t, units: n }, name: r }) {
	let [i] = n?.first ?? [];
	if (i && e.permissions.has("platform.companies.view")) return /* @__PURE__ */ (0, A.jsxs)(s, {
		className: "backoffice-link",
		context: e,
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(i.company_id)}&aba=unidades&unidade=${encodeURIComponent(i.id)}`,
		children: ["Ver unidade", /* @__PURE__ */ (0, A.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" ", i.name]
		})]
	});
	let a = {
		mercado_pago: "?origem=gateway",
		lead_uso: "?q=uso"
	}[t];
	return a ? /* @__PURE__ */ (0, A.jsxs)(s, {
		className: "backoffice-link",
		context: e,
		page: "health-events",
		href: "/backoffice/eventos-do-sistema",
		search: a,
		children: ["Ver eventos", /* @__PURE__ */ (0, A.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" de ", r]
		})]
	}) : null;
}
var R = {
	sem_unidade: "Nenhuma unidade está ligada ao Law.",
	sem_configuracao: "A ligação com o Law não está configurada neste ambiente.",
	sem_resposta: "O Law não respondeu. Tente verificar de novo em alguns minutos.",
	recusado: "O Law recusou a consulta. A versão dele pode ser anterior a este quadro, ou a chave entre os dois sistemas pode estar diferente."
};
function z({ context: e, law: { data: t, error: r, loading: i, retry: o } }) {
	let s = t && R[t.state];
	return /* @__PURE__ */ (0, A.jsxs)(p, {
		id: "health-queue-title",
		title: "Consultas aos tribunais, por unidade",
		subtitle: "Somente números. Os processos ficam no Law.",
		children: [t?.worker_enabled === !1 && /* @__PURE__ */ (0, A.jsx)("p", {
			className: "health-notice",
			children: "As consultas aos tribunais estão desligadas no Law: os pedidos esperam até serem ligadas."
		}), r ? /* @__PURE__ */ (0, A.jsx)(f, {
			message: r,
			onRetry: o
		}) : t ? s ? /* @__PURE__ */ (0, A.jsx)(n, { children: s }) : /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": i,
			children: /* @__PURE__ */ (0, A.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "health-queue-title",
				children: [/* @__PURE__ */ (0, A.jsx)("thead", { children: /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, A.jsx)("th", {
						className: "backoffice-col--primary",
						scope: "col",
						children: "Unidade"
					}),
					/* @__PURE__ */ (0, A.jsx)("th", {
						scope: "col",
						children: "Na fila"
					}),
					/* @__PURE__ */ (0, A.jsx)("th", {
						scope: "col",
						children: "Falhas"
					}),
					/* @__PURE__ */ (0, A.jsx)("th", {
						scope: "col",
						children: "Mais antiga na fila"
					})
				] }) }), /* @__PURE__ */ (0, A.jsx)("tbody", { children: t.units.map((t) => /* @__PURE__ */ (0, A.jsx)(B, {
					context: e,
					unit: t
				}, t.id)) })]
			})
		}), t.total > t.units.length && /* @__PURE__ */ (0, A.jsx)("div", {
			className: "backoffice-list-panel__footer",
			children: /* @__PURE__ */ (0, A.jsxs)("span", { children: [
				t.units.length.toLocaleString("pt-BR"),
				" de ",
				a(t.total, "unidade ligada", "unidades ligadas"),
				"."
			] })
		})] }) : /* @__PURE__ */ (0, A.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	});
}
function B({ context: e, unit: t }) {
	let n = `?id=${encodeURIComponent(t.company_id)}&aba=unidades&unidade=${encodeURIComponent(t.id)}`;
	return /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, A.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Unidade",
			children: [e.permissions.has("platform.companies.view") ? /* @__PURE__ */ (0, A.jsx)(s, {
				className: "backoffice-link",
				context: e,
				page: "company-record",
				href: "/backoffice/empresa",
				search: n,
				children: t.name
			}) : /* @__PURE__ */ (0, A.jsx)("strong", { children: t.name }), /* @__PURE__ */ (0, A.jsx)("small", { children: t.company_name })]
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Na fila",
			children: t.waiting.toLocaleString("pt-BR")
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Falhas",
			children: t.failed > 0 ? /* @__PURE__ */ (0, A.jsx)(i, {
				value: "failed",
				labels: { failed: [t.failed.toLocaleString("pt-BR"), "danger"] }
			}) : "0"
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Mais antiga na fila",
			children: t.oldest_waiting_at ? x(t.oldest_waiting_at) : "Nenhuma"
		})
	] });
}
function V({ routines: e, loading: n }) {
	let r = [...e].sort((e, t) => Number(t.state === "atencao") - Number(e.state === "atencao"));
	return /* @__PURE__ */ (0, A.jsx)(p, {
		id: "health-routines-title",
		title: "Rotinas agendadas",
		subtitle: `${N(e)} Sem registro: a rotina ainda não rodou desde que este quadro existe.`,
		children: /* @__PURE__ */ (0, A.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": n,
			children: /* @__PURE__ */ (0, A.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "health-routines-title",
				children: [/* @__PURE__ */ (0, A.jsx)(P, { first: "Rotina" }), /* @__PURE__ */ (0, A.jsx)("tbody", { children: r.map((e) => /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, A.jsxs)("th", {
						className: "backoffice-col--primary",
						scope: "row",
						"data-label": "Rotina",
						children: [/* @__PURE__ */ (0, A.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, A.jsx)("small", { children: e.schedule })]
					}),
					/* @__PURE__ */ (0, A.jsx)("td", {
						"data-label": "Situação",
						children: /* @__PURE__ */ (0, A.jsx)(i, {
							value: e.state,
							labels: c
						})
					}),
					/* @__PURE__ */ (0, A.jsx)("td", {
						"data-label": "Último sucesso",
						children: e.last_success_at ? t(e.last_success_at) : "Nenhum"
					}),
					/* @__PURE__ */ (0, A.jsxs)("td", {
						"data-label": "Falhas em 24 h",
						children: [e.failures.toLocaleString("pt-BR"), e.failures > 0 && e.last_failure_at && /* @__PURE__ */ (0, A.jsxs)("small", { children: ["Última: ", t(e.last_failure_at)] })]
					})
				] }, e.code)) })]
			})
		})
	});
}
function H({ context: e, trail: { data: r, error: i, retry: a } }) {
	return /* @__PURE__ */ (0, A.jsx)(p, {
		id: "health-recent-title",
		title: "Trilha recente",
		action: /* @__PURE__ */ (0, A.jsx)(s, {
			className: "backoffice-link",
			context: e,
			page: "health-trail",
			href: "/backoffice/auditoria",
			children: "Ver a trilha completa"
		}),
		children: i ? /* @__PURE__ */ (0, A.jsx)(f, {
			message: i,
			onRetry: a
		}) : r ? r.data.length === 0 ? /* @__PURE__ */ (0, A.jsx)(n, { children: "Nenhuma ação registrada ainda." }) : /* @__PURE__ */ (0, A.jsx)("ol", {
			className: "backoffice-timeline",
			children: r.data.map((e) => /* @__PURE__ */ (0, A.jsxs)("li", { children: [/* @__PURE__ */ (0, A.jsx)("time", {
				dateTime: e.created_at,
				children: t(e.created_at)
			}), /* @__PURE__ */ (0, A.jsxs)("div", { children: [/* @__PURE__ */ (0, A.jsx)("strong", { children: e.title }), /* @__PURE__ */ (0, A.jsx)("span", { children: [
				C(e),
				e.company?.name,
				e.ticket && `chamado ${e.ticket}`
			].filter(Boolean).join(", ") })] })] }, e.id))
		}) : /* @__PURE__ */ (0, A.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/health/event-table.tsx
var U = h();
function W({ labelledBy: e, loading: t, events: n, columns: r, cells: i, facts: a }) {
	let [o, s] = (0, U.useState)(null);
	return /* @__PURE__ */ (0, A.jsx)("div", {
		className: "fs-table-responsive backoffice-data-table",
		"aria-busy": t,
		children: /* @__PURE__ */ (0, A.jsxs)("table", {
			className: "fs-table fs-table-records fs-table-hover health-events",
			"aria-labelledby": e,
			children: [/* @__PURE__ */ (0, A.jsx)("thead", { children: /* @__PURE__ */ (0, A.jsxs)("tr", { children: [r.map((e, t) => /* @__PURE__ */ (0, A.jsx)("th", {
				className: t === 0 ? "backoffice-col--primary" : void 0,
				scope: "col",
				children: e
			}, e)), /* @__PURE__ */ (0, A.jsx)("th", {
				className: "backoffice-col--action",
				scope: "col",
				children: /* @__PURE__ */ (0, A.jsx)("span", {
					className: "fs-u-visually-hidden",
					children: "Ações"
				})
			})] }) }), /* @__PURE__ */ (0, A.jsx)("tbody", { children: n.map((e) => {
				let [t, ...n] = i(e), c = o === e.id;
				return /* @__PURE__ */ (0, A.jsxs)(U.Fragment, { children: [/* @__PURE__ */ (0, A.jsxs)("tr", {
					"data-selected": c || void 0,
					children: [
						/* @__PURE__ */ (0, A.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "row",
							"data-label": r[0],
							children: t
						}),
						n.map((e, t) => /* @__PURE__ */ (0, A.jsx)("td", {
							"data-label": r[t + 1],
							children: e
						}, r[t + 1])),
						/* @__PURE__ */ (0, A.jsx)("td", {
							className: "backoffice-col--action",
							"data-label": "Ações",
							children: /* @__PURE__ */ (0, A.jsx)("button", {
								className: "backoffice-link",
								type: "button",
								"aria-expanded": c,
								"aria-controls": c ? `evento-${e.id}` : void 0,
								"aria-label": `${c ? "Fechar os detalhes" : "Detalhes"} de ${e.title}`,
								onClick: () => s(c ? null : e.id),
								children: c ? "Fechar" : "Detalhes"
							})
						})
					]
				}), c && /* @__PURE__ */ (0, A.jsx)("tr", {
					className: "health-detail",
					id: `evento-${e.id}`,
					children: /* @__PURE__ */ (0, A.jsx)("td", {
						colSpan: r.length + 1,
						children: /* @__PURE__ */ (0, A.jsx)("dl", { children: a(e).map(([e, t]) => /* @__PURE__ */ (0, A.jsxs)("div", { children: [/* @__PURE__ */ (0, A.jsx)("dt", { children: e }), /* @__PURE__ */ (0, A.jsx)("dd", { children: t })] }, e)) })
					})
				})] }, e.id);
			}) })]
		})
	});
}
// resources/js/backoffice/health/use-filters.ts
function G(e) {
	let [t, n] = (0, U.useState)(() => {
		let t = new URLSearchParams(location.search);
		return {
			filters: Object.fromEntries(e.map((e) => [e, t.get(e)?.trim() ?? ""])),
			page: Math.max(1, Math.trunc(Number(t.get("page"))) || 1)
		};
	}), r = (t, r = 1) => {
		let i = new URLSearchParams(e.filter((e) => t[e]).map((e) => [e, t[e]]));
		r > 1 && i.set("page", String(r)), history.replaceState(history.state, "", `${location.pathname}${i.size ? `?${i}` : ""}`), n({
			filters: t,
			page: r
		});
	};
	return {
		...t,
		filtered: e.some((e) => t.filters[e]),
		apply: r
	};
}
var K = (e) => new URLSearchParams(Object.entries(e).filter(([, e]) => e).map(([e, t]) => [e, String(t)])), q = {
	true: ["Falha", "danger"],
	false: ["Sucesso", "success"]
}, J = [
	"q",
	"tipo",
	"resultado",
	"de",
	"ate",
	"consultas"
];
function Y({ context: e }) {
	let t = e.admin?.role === "superadministrador", { filters: r, page: s, filtered: c, apply: u } = G(J), [d, m] = (0, U.useState)(r.tipo), h = (0, U.useRef)(null), g = K({
		q: r.q,
		kind: t && r.tipo,
		result: t && r.tipo === "acessos" && r.resultado,
		from: r.de,
		to: r.ate,
		views: r.consultas && 1
	}), { data: v, error: b, loading: x, retry: S } = l(e, `/backoffice/audit?${new URLSearchParams([...g, ["page", String(s)]])}`, "Não foi possível carregar a trilha.");
	return /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)(o, {
		context: e,
		area: "Auditoria e saúde",
		title: "Trilha de auditoria",
		description: t ? "O que a equipe e as pessoas fizeram, e quem entrou." : "O que a equipe e as pessoas fizeram.",
		children: /* @__PURE__ */ (0, A.jsxs)("a", {
			className: "fs-btn fs-btn-outline-primary",
			href: `/api/backoffice/audit/export${g.size ? `?${g}` : ""}`,
			download: !0,
			children: [/* @__PURE__ */ (0, A.jsx)("img", {
				src: "/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png",
				alt: ""
			}), "Exportar"]
		})
	}), /* @__PURE__ */ (0, A.jsxs)(p, {
		id: "health-trail-title",
		title: v ? a(v.meta.total, "registro", "registros") : "Registros",
		subtitle: "Do mais recente ao mais antigo. As ações ficam guardadas por 180 dias, e a exportação traz até 5.000 registros.",
		children: [/* @__PURE__ */ (0, A.jsxs)("form", {
			ref: h,
			className: "fs-filter-form backoffice-list-toolbar",
			role: "search",
			"aria-label": "Filtrar a trilha",
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget);
				u(Object.fromEntries(J.map((e) => [e, String(t.get(e) ?? "").trim()])));
			},
			children: [
				/* @__PURE__ */ (0, A.jsxs)("label", {
					className: "fs-form-label backoffice-list-field backoffice-list-field--search",
					htmlFor: "health-trail-q",
					children: [/* @__PURE__ */ (0, A.jsx)("span", { children: "Busca" }), /* @__PURE__ */ (0, A.jsx)("input", {
						className: "fs-form-control",
						id: "health-trail-q",
						name: "q",
						type: "search",
						placeholder: "Pessoa, empresa ou ação",
						maxLength: 150,
						autoComplete: "off",
						defaultValue: r.q
					})]
				}),
				t && /* @__PURE__ */ (0, A.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-trail-kind",
					children: [/* @__PURE__ */ (0, A.jsx)("span", { children: "Tipo" }), /* @__PURE__ */ (0, A.jsxs)("select", {
						className: "fs-form-select",
						id: "health-trail-kind",
						name: "tipo",
						value: d,
						onChange: (e) => m(e.target.value),
						children: [
							/* @__PURE__ */ (0, A.jsx)("option", {
								value: "",
								children: "Ações e acessos"
							}),
							/* @__PURE__ */ (0, A.jsx)("option", {
								value: "acoes",
								children: "Só ações"
							}),
							/* @__PURE__ */ (0, A.jsx)("option", {
								value: "acessos",
								children: "Só acessos"
							})
						]
					})]
				}),
				t && d === "acessos" && /* @__PURE__ */ (0, A.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-trail-result",
					children: [/* @__PURE__ */ (0, A.jsx)("span", { children: "Resultado" }), /* @__PURE__ */ (0, A.jsxs)("select", {
						className: "fs-form-select",
						id: "health-trail-result",
						name: "resultado",
						defaultValue: r.resultado,
						children: [
							/* @__PURE__ */ (0, A.jsx)("option", {
								value: "",
								children: "Todos"
							}),
							/* @__PURE__ */ (0, A.jsx)("option", {
								value: "sucesso",
								children: "Sucesso"
							}),
							/* @__PURE__ */ (0, A.jsx)("option", {
								value: "falha",
								children: "Falha"
							})
						]
					})]
				}),
				/* @__PURE__ */ (0, A.jsx)(X, {
					id: "health-trail-from",
					name: "de",
					label: "De",
					value: r.de
				}),
				/* @__PURE__ */ (0, A.jsx)(X, {
					id: "health-trail-to",
					name: "ate",
					label: "Até",
					value: r.ate
				}),
				/* @__PURE__ */ (0, A.jsxs)("label", {
					className: "fs-check health-views",
					children: [/* @__PURE__ */ (0, A.jsx)("input", {
						className: "fs-check-input",
						type: "checkbox",
						name: "consultas",
						value: "1",
						defaultChecked: !!r.consultas
					}), /* @__PURE__ */ (0, A.jsx)("span", {
						className: "fs-check-label",
						children: "Mostrar consultas"
					})]
				}),
				/* @__PURE__ */ (0, A.jsxs)("div", {
					className: "backoffice-list-toolbar__actions",
					children: [/* @__PURE__ */ (0, A.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "submit",
						children: "Filtrar"
					}), c && /* @__PURE__ */ (0, A.jsx)("button", {
						className: "fs-btn backoffice-btn-ghost",
						type: "button",
						onClick: () => {
							h.current?.querySelector("input")?.focus(), m(""), u({
								q: "",
								tipo: "",
								resultado: "",
								de: "",
								ate: "",
								consultas: ""
							});
						},
						children: "Limpar filtros"
					})]
				})
			]
		}, JSON.stringify(r)), b ? /* @__PURE__ */ (0, A.jsx)(f, {
			message: b,
			onRetry: S
		}) : v ? v.data.length === 0 ? /* @__PURE__ */ (0, A.jsx)(n, { children: c ? "Nenhum registro encontrado com estes filtros." : "Nenhuma ação registrada ainda." }) : /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)(W, {
			labelledBy: "health-trail-title",
			loading: x,
			events: v.data,
			columns: [
				"O que aconteceu",
				"Quem",
				"Empresa",
				"Quando"
			],
			cells: (e) => [
				/* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [e.title, e.failed && /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [" ", /* @__PURE__ */ (0, A.jsx)(i, {
					value: "true",
					labels: q
				})] })] }),
				C(e),
				e.company?.name ?? "Nenhuma",
				/* @__PURE__ */ (0, A.jsx)("time", {
					dateTime: e.created_at,
					children: _(e.created_at)
				})
			],
			facts: (t) => ae(e, t)
		}), /* @__PURE__ */ (0, A.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, A.jsx)("span", { children: a(v.meta.total, "registro", "registros") }), /* @__PURE__ */ (0, A.jsx)(y, {
				label: "Páginas da trilha",
				meta: v.meta,
				loading: x,
				onPage: (e) => u(r, e)
			})]
		})] }) : /* @__PURE__ */ (0, A.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	})] });
}
var X = ({ id: e, name: t, label: n, value: r }) => /* @__PURE__ */ (0, A.jsxs)("label", {
	className: "fs-form-label backoffice-list-field backoffice-list-field--date",
	htmlFor: e,
	children: [/* @__PURE__ */ (0, A.jsx)("span", { children: n }), /* @__PURE__ */ (0, A.jsx)("input", {
		className: "fs-form-control",
		id: e,
		name: t,
		type: "date",
		defaultValue: r
	})]
});
function ie({ context: e, code: t }) {
	let n = /^CH-0*(\d+)$/.exec(t)?.[1];
	return !n || !e.permissions.has("platform.companies.manage") ? t : /* @__PURE__ */ (0, A.jsx)(s, {
		className: "backoffice-link",
		context: e,
		page: "team-support",
		href: "/backoffice/suporte",
		search: `?chamado=${n}`,
		children: t
	});
}
function Z({ context: e, id: t, name: n }) {
	return e.permissions.has("platform.companies.view") ? /* @__PURE__ */ (0, A.jsx)(s, {
		className: "backoffice-link",
		context: e,
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(t)}`,
		children: n
	}) : n;
}
var Q = (e, t) => e || t ? [["Registro", /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [e && E(e), t && /* @__PURE__ */ (0, A.jsx)("span", {
	className: "backoffice-mono",
	children: t
})] })]] : [], ae = (e, t) => [
	...t.failed === null ? [] : [["Resultado", t.failed ? "Falha" : "Sucesso"]],
	["Motivo", t.reason ?? "Não informado"],
	...t.ticket ? [["Chamado", /* @__PURE__ */ (0, A.jsx)(ie, {
		context: e,
		code: t.ticket
	})]] : [],
	...t.company ? [["Empresa", /* @__PURE__ */ (0, A.jsx)(Z, {
		context: e,
		...t.company
	})]] : [],
	...Q(t.entity_type, t.entity_id),
	...t.changes.map(({ field: e, before: t, after: n }) => [te(e), /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [k(e, n), t !== null && /* @__PURE__ */ (0, A.jsxs)("span", { children: ["Antes: ", k(e, t)] })] })]),
	...t.email ? [["E-mail", t.email]] : [],
	...t.ip_address ? [["Endereço IP", t.ip_address]] : [],
	...t.user_agent ? [["Aparelho", m(t.user_agent)]] : []
], oe = {
	system: ["Rotina", "secondary"],
	gateway: ["Mercado Pago", "info"]
}, $ = [
	"q",
	"origem",
	"de",
	"ate"
];
function se({ context: e }) {
	let { filters: t, page: r, filtered: s, apply: c } = G($), u = (0, U.useRef)(null), d = K({
		action: t.q,
		actor_type: t.origem,
		from: t.de,
		to: t.ate,
		page: r
	}), { data: m, error: h, loading: g, retry: v } = l(e, `/backoffice/audit/system-events?${d}`, "Não foi possível carregar os eventos.");
	return /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)(o, {
		context: e,
		area: "Auditoria e saúde",
		title: "Eventos do sistema",
		description: "O que as rotinas agendadas e o Mercado Pago mudaram, sem ação da equipe."
	}), /* @__PURE__ */ (0, A.jsxs)(p, {
		id: "health-events-title",
		title: m ? a(m.meta.total, "evento", "eventos") : "Eventos",
		subtitle: "Do mais recente ao mais antigo.",
		children: [/* @__PURE__ */ (0, A.jsxs)("form", {
			ref: u,
			className: "fs-filter-form backoffice-list-toolbar",
			role: "search",
			"aria-label": "Filtrar os eventos",
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget);
				c(Object.fromEntries($.map((e) => [e, String(t.get(e) ?? "").trim()])));
			},
			children: [
				/* @__PURE__ */ (0, A.jsxs)("label", {
					className: "fs-form-label backoffice-list-field backoffice-list-field--search",
					htmlFor: "health-events-q",
					children: [/* @__PURE__ */ (0, A.jsx)("span", { children: "Busca" }), /* @__PURE__ */ (0, A.jsx)("input", {
						className: "fs-form-control",
						id: "health-events-q",
						name: "q",
						type: "search",
						placeholder: "O que aconteceu",
						maxLength: 100,
						autoComplete: "off",
						defaultValue: t.q
					})]
				}),
				/* @__PURE__ */ (0, A.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-events-origin",
					children: [/* @__PURE__ */ (0, A.jsx)("span", { children: "Origem" }), /* @__PURE__ */ (0, A.jsxs)("select", {
						className: "fs-form-select",
						id: "health-events-origin",
						name: "origem",
						defaultValue: t.origem,
						children: [
							/* @__PURE__ */ (0, A.jsx)("option", {
								value: "",
								children: "Todas"
							}),
							/* @__PURE__ */ (0, A.jsx)("option", {
								value: "system",
								children: "Rotina"
							}),
							/* @__PURE__ */ (0, A.jsx)("option", {
								value: "gateway",
								children: "Mercado Pago"
							})
						]
					})]
				}),
				/* @__PURE__ */ (0, A.jsx)(X, {
					id: "health-events-from",
					name: "de",
					label: "De",
					value: t.de
				}),
				/* @__PURE__ */ (0, A.jsx)(X, {
					id: "health-events-to",
					name: "ate",
					label: "Até",
					value: t.ate
				}),
				/* @__PURE__ */ (0, A.jsxs)("div", {
					className: "backoffice-list-toolbar__actions",
					children: [/* @__PURE__ */ (0, A.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "submit",
						children: "Filtrar"
					}), s && /* @__PURE__ */ (0, A.jsx)("button", {
						className: "fs-btn backoffice-btn-ghost",
						type: "button",
						onClick: () => {
							u.current?.querySelector("input")?.focus(), c({
								q: "",
								origem: "",
								de: "",
								ate: ""
							});
						},
						children: "Limpar filtros"
					})]
				})
			]
		}, JSON.stringify(t)), h ? /* @__PURE__ */ (0, A.jsx)(f, {
			message: h,
			onRetry: v
		}) : m ? m.data.length === 0 ? /* @__PURE__ */ (0, A.jsx)(n, { children: s ? "Nenhum evento encontrado com estes filtros." : "Nenhum evento registrado ainda." }) : /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)(W, {
			labelledBy: "health-events-title",
			loading: g,
			events: m.data,
			columns: [
				"O que aconteceu",
				"Origem",
				"Empresa",
				"Quando"
			],
			cells: (e) => [
				e.title,
				/* @__PURE__ */ (0, A.jsx)(i, {
					value: e.actor_type,
					labels: oe
				}),
				e.company_name ?? "Nenhuma",
				/* @__PURE__ */ (0, A.jsx)("time", {
					dateTime: e.created_at,
					children: _(e.created_at)
				})
			],
			facts: (t) => [
				["Motivo", t.reason ?? "Não informado"],
				...t.company_id && t.company_name ? [["Empresa", /* @__PURE__ */ (0, A.jsx)(Z, {
					context: e,
					id: t.company_id,
					name: t.company_name
				})]] : [],
				...Q(t.entity_type, t.entity_id),
				["Canal", /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [w[t.origin_channel ?? ""] ?? "Não informado", t.origin_context && /* @__PURE__ */ (0, A.jsx)("span", {
					className: "backoffice-mono",
					children: t.origin_context
				})] })],
				...t.correlation_id ? [["Código da requisição", /* @__PURE__ */ (0, A.jsx)("span", {
					className: "backoffice-mono",
					children: t.correlation_id
				})]] : []
			]
		}), /* @__PURE__ */ (0, A.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, A.jsx)("span", { children: a(m.meta.total, "evento", "eventos") }), /* @__PURE__ */ (0, A.jsx)(y, {
				label: "Páginas de eventos",
				meta: m.meta,
				loading: g,
				onPage: (e) => c(t, e)
			})]
		})] }) : /* @__PURE__ */ (0, A.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	})] });
}
// resources/js/backoffice/health/index.tsx
var ce = {
	health: j,
	"health-trail": Y,
	"health-events": se
};
function le(e, t) {
	let n = e.querySelector("[data-health]"), r = ce[t.page];
	if (!n || !r) throw Error("A área Auditoria e saúde não encontrou a página pedida.");
	let i = (0, b.createRoot)(n);
	return i.render(/* @__PURE__ */ (0, A.jsx)(r, { context: t })), () => i.unmount();
}
export { le as mount };
