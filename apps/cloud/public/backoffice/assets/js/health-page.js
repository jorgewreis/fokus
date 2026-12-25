import { _ as e, a as t, b as n, c as r, f as i, g as a, i as o, l as s, m as c, n as l, o as u, r as d, u as f, v as p, x as m, y as h } from "./react-shared-ARggOLlB.js";
import { t as g } from "./react-shared-Cdg7vVkI.js";
import { t as _ } from "./react-shared-BgJHWQ7D.js";
// resources/js/backoffice/health/format.ts
var v = n(), y = (e) => e.toLocaleDateString("pt-BR", { timeZone: "America/Bahia" }), b = (t) => {
	let n = new Date(t);
	return y(n) === y(/* @__PURE__ */ new Date()) ? `Hoje, ${n.toLocaleTimeString("pt-BR", {
		timeZone: "America/Bahia",
		hour: "2-digit",
		minute: "2-digit"
	})}` : e(t);
}, x = (e) => {
	let t = Math.max(0, Math.floor((Date.now() - Date.parse(e)) / 6e4));
	return t < 60 ? `${t} min` : t < 2880 ? `${Math.floor(t / 60)} h` : `${Math.floor(t / 1440)} dias`;
}, S = {
	normal: ["Normal", "success"],
	atencao: ["Atenção", "warning"],
	parado: ["Parado", "danger"],
	inativo: ["Sem uso", "secondary"],
	sem_registro: ["Sem registro", "secondary"]
}, ee = {
	law_resumo: ["Fokus Law: plano e módulos", "Envio a cada 15 minutos"],
	law_lotacao: ["Fokus Law: lotações", "Envio a cada mudança"],
	mercado_pago: ["Mercado Pago", "Avisos de pagamento"],
	email: ["E-mail", "Convites, códigos e avisos"],
	lead_uso: ["Fokus Lead: uso", "Recebido uma vez por dia"]
}, te = {
	customer: "Pessoa da empresa",
	anonymous: "Não identificado",
	gateway: "Mercado Pago",
	system: "Rotina do sistema"
}, C = ({ actor: e, actor_type: t }) => e ?? te[t] ?? "Conta removida", ne = {
	scheduler: "Rotina agendada",
	webhook: "Aviso do Mercado Pago",
	cli: "Comando interno",
	http: "Requisição ao servidor"
}, w = {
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
}, T = (e) => w[e] ?? h(e), E = {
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
}, D = (e) => E[e] ?? h(e), O = /* @__PURE__ */ new Set([
	"amount",
	"base_amount",
	"discount_amount",
	"monthly_amount",
	"monthly_price",
	"refund_amount"
]), k = {
	true: "Sim",
	false: "Não"
}, A = (t, n) => n ? O.has(t) && Number.isFinite(Number(n)) ? p(Number(n)) : /^\d{4}-\d\d-\d\dT.+(Z|[+-]\d\d:\d\d)$/.test(n) ? e(n) : k[n] ?? n : "Vazio", j = i();
function re({ context: e }) {
	let t = l(e, "/backoffice/health", "Não foi possível carregar a situação dos serviços."), n = l(e, "/backoffice/health/law", "Não foi possível consultar o Fokus Law."), r = l(e, "/backoffice/audit?per_page=5", "Não foi possível carregar a trilha."), i = () => {
		t.retry(), n.retry(), r.retry();
	}, a = g(e, i, "a situação dos envios ao Law"), c = t.loading || n.loading, { data: f } = t, p = async () => {
		await window.BackofficeDialog.confirm({
			title: "Reenviar tudo ao Law?",
			message: "Plano, módulos e lotações de todas as unidades ligadas são enviados de novo, começando pelas que pararam. O Law só atualiza os dados, sem duplicar nada.",
			confirmText: "Reenviar tudo"
		}) && await a.run("/backoffice/health/law-units/resend", { done: ie });
	};
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [
		/* @__PURE__ */ (0, j.jsx)(o, {
			context: e,
			area: "Auditoria e saúde",
			title: "Saúde",
			description: "Os serviços ligados à plataforma e o que parou.",
			children: /* @__PURE__ */ (0, j.jsx)("button", {
				className: "fs-btn fs-btn-primary",
				type: "button",
				disabled: c,
				onClick: i,
				children: c ? "Verificando…" : "Verificar agora"
			})
		}),
		a.notice && /* @__PURE__ */ (0, j.jsx)(d, { ...a.notice }),
		f?.scheduler.state === "parado" && f.scheduler.last_run_at && /* @__PURE__ */ (0, j.jsx)(d, {
			tone: "danger",
			text: `O agendador do servidor parou: nenhuma rotina roda desde ${b(f.scheduler.last_run_at)}. Envios ao Law, conciliação e prazos ficam sem atualização até ele voltar.`
		}),
		/* @__PURE__ */ (0, j.jsx)(s, {
			id: "health-services-title",
			title: "Serviços",
			subtitle: f ? `${M(f.services)} Verificado: ${b(f.checked_at)}.` : void 0,
			action: f?.can_resend && /* @__PURE__ */ (0, j.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				disabled: a.busy,
				onClick: () => void p(),
				children: a.busy ? "Reenviando…" : "Reenviar tudo ao Law"
			}),
			children: t.error ? /* @__PURE__ */ (0, j.jsx)(u, {
				message: t.error,
				onRetry: t.retry
			}) : f ? /* @__PURE__ */ (0, j.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": t.loading,
				children: /* @__PURE__ */ (0, j.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "health-services-title",
					children: [/* @__PURE__ */ (0, j.jsx)(N, {
						first: "Serviço",
						action: !0
					}), /* @__PURE__ */ (0, j.jsxs)("tbody", { children: [/* @__PURE__ */ (0, j.jsx)(F, { law: n }), f.services.map((t) => /* @__PURE__ */ (0, j.jsx)(I, {
						context: e,
						service: t
					}, t.code))] })]
				})
			}) : /* @__PURE__ */ (0, j.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			})
		}),
		/* @__PURE__ */ (0, j.jsx)(z, {
			context: e,
			law: n
		}),
		f && /* @__PURE__ */ (0, j.jsx)(V, {
			routines: f.routines,
			loading: t.loading
		}),
		/* @__PURE__ */ (0, j.jsx)(H, {
			context: e,
			trail: r
		})
	] });
}
var ie = ({ accepted: e, refused: t, remaining: n }) => {
	let r = [
		`${c(e, "unidade atualizada", "unidades atualizadas")} no Law.`,
		t > 0 && `${c(t, "não foi aceita", "não foram aceitas")}: veja quais na tabela abaixo.`,
		n > 0 && `${c(n, "ficou", "ficaram")} para a próxima vez, porque o Law demorou a responder.`
	].filter(Boolean).join(" ");
	return {
		tone: t || n ? "danger" : "success",
		text: r
	};
}, M = (e) => {
	let t = e.filter(({ state: e }) => e === "atencao").length;
	return t === 0 ? "Nenhum pede atenção." : `${c(t, "pede atenção", "pedem atenção")}.`;
}, N = ({ first: e, action: t = !1 }) => /* @__PURE__ */ (0, j.jsx)("thead", { children: /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
	/* @__PURE__ */ (0, j.jsx)("th", {
		className: "backoffice-col--primary",
		scope: "col",
		children: e
	}),
	/* @__PURE__ */ (0, j.jsx)("th", {
		scope: "col",
		children: "Situação"
	}),
	/* @__PURE__ */ (0, j.jsx)("th", {
		scope: "col",
		children: "Último sucesso"
	}),
	/* @__PURE__ */ (0, j.jsx)("th", {
		scope: "col",
		children: "Falhas em 24 h"
	}),
	t && /* @__PURE__ */ (0, j.jsx)("th", {
		className: "backoffice-col--action",
		scope: "col",
		children: /* @__PURE__ */ (0, j.jsx)("span", {
			className: "fs-u-visually-hidden",
			children: "Ações"
		})
	})
] }) }), P = {
	normal: ["Normal", "success"],
	sem_resposta: ["Sem resposta", "danger"],
	recusado: ["Recusou a consulta", "danger"],
	sem_configuracao: ["Sem configuração", "secondary"],
	sem_unidade: ["Sem uso", "secondary"]
};
function F({ law: { data: e, error: t, loading: n } }) {
	return /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, j.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Serviço",
			children: [/* @__PURE__ */ (0, j.jsx)("strong", { children: "Fokus Law: sistema" }), /* @__PURE__ */ (0, j.jsx)("small", { children: "Perguntado nesta verificação" })]
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			"data-label": "Situação",
			children: n ? "Verificando…" : t || !e ? "Não verificado" : /* @__PURE__ */ (0, j.jsx)(f, {
				value: e.state,
				labels: P
			})
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			"data-label": "Último sucesso",
			children: !n && e?.state === "normal" ? "Agora" : "Não medido"
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			"data-label": "Falhas em 24 h",
			children: "Não medido"
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações"
		})
	] });
}
function I({ context: e, service: t }) {
	let [n, r] = ee[t.code] ?? [t.code, ""], { units: i } = t;
	return /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, j.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Serviço",
			children: [/* @__PURE__ */ (0, j.jsx)("strong", { children: n }), /* @__PURE__ */ (0, j.jsx)("small", { children: r })]
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			"data-label": "Situação",
			children: /* @__PURE__ */ (0, j.jsx)(f, {
				value: t.state,
				labels: S
			})
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			"data-label": "Último sucesso",
			children: t.last_success_at ? b(t.last_success_at) : "Nenhum"
		}),
		/* @__PURE__ */ (0, j.jsxs)("td", {
			"data-label": "Falhas em 24 h",
			children: [t.failures.toLocaleString("pt-BR"), i && i.total > 0 && /* @__PURE__ */ (0, j.jsxs)("small", { children: [i.first.map((e) => e.name).join(", "), i.total > i.first.length && ` e mais ${i.total - i.first.length}`] })]
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações",
			children: /* @__PURE__ */ (0, j.jsx)(L, {
				context: e,
				service: t,
				name: n
			})
		})
	] });
}
function L({ context: e, service: { code: t, units: n }, name: i }) {
	let [a] = n?.first ?? [];
	if (a && e.permissions.has("platform.companies.view")) return /* @__PURE__ */ (0, j.jsxs)(r, {
		className: "backoffice-link",
		context: e,
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(a.company_id)}&aba=unidades`,
		children: ["Ver unidade", /* @__PURE__ */ (0, j.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" ", a.name]
		})]
	});
	let o = {
		mercado_pago: "?origem=gateway",
		lead_uso: "?q=uso"
	}[t];
	return o ? /* @__PURE__ */ (0, j.jsxs)(r, {
		className: "backoffice-link",
		context: e,
		page: "health-events",
		href: "/backoffice/eventos-do-sistema",
		search: o,
		children: ["Ver eventos", /* @__PURE__ */ (0, j.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" de ", i]
		})]
	}) : null;
}
var R = {
	sem_unidade: "Nenhuma unidade está ligada ao Law.",
	sem_configuracao: "A ligação com o Law não está configurada neste ambiente.",
	sem_resposta: "O Law não respondeu. Tente verificar de novo em alguns minutos.",
	recusado: "O Law recusou a consulta. A versão dele pode ser anterior a este quadro, ou a chave entre os dois sistemas pode estar diferente."
};
function z({ context: e, law: { data: n, error: r, loading: i, retry: a } }) {
	let o = n && R[n.state];
	return /* @__PURE__ */ (0, j.jsxs)(s, {
		id: "health-queue-title",
		title: "Consultas aos tribunais, por unidade",
		subtitle: "Somente números. Os processos ficam no Law.",
		children: [n?.worker_enabled === !1 && /* @__PURE__ */ (0, j.jsx)("p", {
			className: "health-notice",
			children: "As consultas aos tribunais estão desligadas no Law: os pedidos esperam até serem ligadas."
		}), r ? /* @__PURE__ */ (0, j.jsx)(u, {
			message: r,
			onRetry: a
		}) : n ? o ? /* @__PURE__ */ (0, j.jsx)(t, { children: o }) : /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": i,
			children: /* @__PURE__ */ (0, j.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "health-queue-title",
				children: [/* @__PURE__ */ (0, j.jsx)("thead", { children: /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, j.jsx)("th", {
						className: "backoffice-col--primary",
						scope: "col",
						children: "Unidade"
					}),
					/* @__PURE__ */ (0, j.jsx)("th", {
						scope: "col",
						children: "Na fila"
					}),
					/* @__PURE__ */ (0, j.jsx)("th", {
						scope: "col",
						children: "Falhas"
					}),
					/* @__PURE__ */ (0, j.jsx)("th", {
						scope: "col",
						children: "Mais antiga na fila"
					})
				] }) }), /* @__PURE__ */ (0, j.jsx)("tbody", { children: n.units.map((t) => /* @__PURE__ */ (0, j.jsx)(B, {
					context: e,
					unit: t
				}, t.id)) })]
			})
		}), n.total > n.units.length && /* @__PURE__ */ (0, j.jsx)("div", {
			className: "backoffice-list-panel__footer",
			children: /* @__PURE__ */ (0, j.jsxs)("span", { children: [
				n.units.length.toLocaleString("pt-BR"),
				" de ",
				c(n.total, "unidade ligada", "unidades ligadas"),
				"."
			] })
		})] }) : /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	});
}
function B({ context: e, unit: t }) {
	let n = `?id=${encodeURIComponent(t.company_id)}&aba=unidades`;
	return /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, j.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Unidade",
			children: [e.permissions.has("platform.companies.view") ? /* @__PURE__ */ (0, j.jsx)(r, {
				className: "backoffice-link",
				context: e,
				page: "company-record",
				href: "/backoffice/empresa",
				search: n,
				children: t.name
			}) : /* @__PURE__ */ (0, j.jsx)("strong", { children: t.name }), /* @__PURE__ */ (0, j.jsx)("small", { children: t.company_name })]
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			"data-label": "Na fila",
			children: t.waiting.toLocaleString("pt-BR")
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			"data-label": "Falhas",
			children: t.failed > 0 ? /* @__PURE__ */ (0, j.jsx)(f, {
				value: "failed",
				labels: { failed: [t.failed.toLocaleString("pt-BR"), "danger"] }
			}) : "0"
		}),
		/* @__PURE__ */ (0, j.jsx)("td", {
			"data-label": "Mais antiga na fila",
			children: t.oldest_waiting_at ? x(t.oldest_waiting_at) : "Nenhuma"
		})
	] });
}
function V({ routines: e, loading: t }) {
	let n = [...e].sort((e, t) => Number(t.state === "atencao") - Number(e.state === "atencao"));
	return /* @__PURE__ */ (0, j.jsx)(s, {
		id: "health-routines-title",
		title: "Rotinas agendadas",
		subtitle: `${M(e)} Sem registro: a rotina ainda não rodou desde que este quadro existe.`,
		children: /* @__PURE__ */ (0, j.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": t,
			children: /* @__PURE__ */ (0, j.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "health-routines-title",
				children: [/* @__PURE__ */ (0, j.jsx)(N, { first: "Rotina" }), /* @__PURE__ */ (0, j.jsx)("tbody", { children: n.map((e) => /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, j.jsxs)("th", {
						className: "backoffice-col--primary",
						scope: "row",
						"data-label": "Rotina",
						children: [/* @__PURE__ */ (0, j.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, j.jsx)("small", { children: e.schedule })]
					}),
					/* @__PURE__ */ (0, j.jsx)("td", {
						"data-label": "Situação",
						children: /* @__PURE__ */ (0, j.jsx)(f, {
							value: e.state,
							labels: S
						})
					}),
					/* @__PURE__ */ (0, j.jsx)("td", {
						"data-label": "Último sucesso",
						children: e.last_success_at ? b(e.last_success_at) : "Nenhum"
					}),
					/* @__PURE__ */ (0, j.jsxs)("td", {
						"data-label": "Falhas em 24 h",
						children: [e.failures.toLocaleString("pt-BR"), e.failures > 0 && e.last_failure_at && /* @__PURE__ */ (0, j.jsxs)("small", { children: ["Última: ", b(e.last_failure_at)] })]
					})
				] }, e.code)) })]
			})
		})
	});
}
function H({ context: e, trail: { data: n, error: i, retry: a } }) {
	return /* @__PURE__ */ (0, j.jsx)(s, {
		id: "health-recent-title",
		title: "Trilha recente",
		action: /* @__PURE__ */ (0, j.jsx)(r, {
			className: "backoffice-link",
			context: e,
			page: "health-trail",
			href: "/backoffice/auditoria",
			children: "Ver a trilha completa"
		}),
		children: i ? /* @__PURE__ */ (0, j.jsx)(u, {
			message: i,
			onRetry: a
		}) : n ? n.data.length === 0 ? /* @__PURE__ */ (0, j.jsx)(t, { children: "Nenhuma ação registrada ainda." }) : /* @__PURE__ */ (0, j.jsx)("ol", {
			className: "backoffice-timeline",
			children: n.data.map((e) => /* @__PURE__ */ (0, j.jsxs)("li", { children: [/* @__PURE__ */ (0, j.jsx)("time", {
				dateTime: e.created_at,
				children: b(e.created_at)
			}), /* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("strong", { children: e.title }), /* @__PURE__ */ (0, j.jsx)("span", { children: [
				C(e),
				e.company?.name,
				e.ticket && `chamado ${e.ticket}`
			].filter(Boolean).join(", ") })] })] }, e.id))
		}) : /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/health/event-table.tsx
var U = m();
function W({ labelledBy: e, loading: t, events: n, columns: r, cells: i, facts: a }) {
	let [o, s] = (0, U.useState)(null);
	return /* @__PURE__ */ (0, j.jsx)("div", {
		className: "fs-table-responsive backoffice-data-table",
		"aria-busy": t,
		children: /* @__PURE__ */ (0, j.jsxs)("table", {
			className: "fs-table fs-table-records fs-table-hover health-events",
			"aria-labelledby": e,
			children: [/* @__PURE__ */ (0, j.jsx)("thead", { children: /* @__PURE__ */ (0, j.jsxs)("tr", { children: [r.map((e, t) => /* @__PURE__ */ (0, j.jsx)("th", {
				className: t === 0 ? "backoffice-col--primary" : void 0,
				scope: "col",
				children: e
			}, e)), /* @__PURE__ */ (0, j.jsx)("th", {
				className: "backoffice-col--action",
				scope: "col",
				children: /* @__PURE__ */ (0, j.jsx)("span", {
					className: "fs-u-visually-hidden",
					children: "Ações"
				})
			})] }) }), /* @__PURE__ */ (0, j.jsx)("tbody", { children: n.map((e) => {
				let [t, ...n] = i(e), c = o === e.id;
				return /* @__PURE__ */ (0, j.jsxs)(U.Fragment, { children: [/* @__PURE__ */ (0, j.jsxs)("tr", {
					"data-selected": c || void 0,
					children: [
						/* @__PURE__ */ (0, j.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "row",
							"data-label": r[0],
							children: t
						}),
						n.map((e, t) => /* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": r[t + 1],
							children: e
						}, r[t + 1])),
						/* @__PURE__ */ (0, j.jsx)("td", {
							className: "backoffice-col--action",
							"data-label": "Ações",
							children: /* @__PURE__ */ (0, j.jsx)("button", {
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
				}), c && /* @__PURE__ */ (0, j.jsx)("tr", {
					className: "health-detail",
					id: `evento-${e.id}`,
					children: /* @__PURE__ */ (0, j.jsx)("td", {
						colSpan: r.length + 1,
						children: /* @__PURE__ */ (0, j.jsx)("dl", { children: a(e).map(([e, t]) => /* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: e }), /* @__PURE__ */ (0, j.jsx)("dd", { children: t })] }, e)) })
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
function ae({ context: n }) {
	let r = n.admin?.role === "superadministrador", { filters: i, page: a, filtered: d, apply: p } = G(J), [m, h] = (0, U.useState)(i.tipo), g = (0, U.useRef)(null), v = K({
		q: i.q,
		kind: r && i.tipo,
		result: r && i.tipo === "acessos" && i.resultado,
		from: i.de,
		to: i.ate,
		views: i.consultas && 1
	}), { data: y, error: b, loading: x, retry: S } = l(n, `/backoffice/audit?${new URLSearchParams([...v, ["page", String(a)]])}`, "Não foi possível carregar a trilha.");
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(o, {
		context: n,
		area: "Auditoria e saúde",
		title: "Trilha de auditoria",
		description: r ? "O que a equipe e as pessoas fizeram, e quem entrou." : "O que a equipe e as pessoas fizeram.",
		children: /* @__PURE__ */ (0, j.jsxs)("a", {
			className: "fs-btn fs-btn-outline-primary",
			href: `/api/backoffice/audit/export${v.size ? `?${v}` : ""}`,
			download: !0,
			children: [/* @__PURE__ */ (0, j.jsx)("img", {
				src: "/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png",
				alt: ""
			}), "Exportar"]
		})
	}), /* @__PURE__ */ (0, j.jsxs)(s, {
		id: "health-trail-title",
		title: y ? c(y.meta.total, "registro", "registros") : "Registros",
		subtitle: "Do mais recente ao mais antigo. As ações ficam guardadas por 180 dias, e a exportação traz até 5.000 registros.",
		children: [/* @__PURE__ */ (0, j.jsxs)("form", {
			ref: g,
			className: "fs-filter-form backoffice-list-toolbar",
			role: "search",
			"aria-label": "Filtrar a trilha",
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget);
				p(Object.fromEntries(J.map((e) => [e, String(t.get(e) ?? "").trim()])));
			},
			children: [
				/* @__PURE__ */ (0, j.jsxs)("label", {
					className: "fs-form-label backoffice-list-field backoffice-list-field--search",
					htmlFor: "health-trail-q",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Busca" }), /* @__PURE__ */ (0, j.jsx)("input", {
						className: "fs-form-control",
						id: "health-trail-q",
						name: "q",
						type: "search",
						placeholder: "Pessoa, empresa ou ação",
						maxLength: 150,
						autoComplete: "off",
						defaultValue: i.q
					})]
				}),
				r && /* @__PURE__ */ (0, j.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-trail-kind",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Tipo" }), /* @__PURE__ */ (0, j.jsxs)("select", {
						className: "fs-form-select",
						id: "health-trail-kind",
						name: "tipo",
						value: m,
						onChange: (e) => h(e.target.value),
						children: [
							/* @__PURE__ */ (0, j.jsx)("option", {
								value: "",
								children: "Ações e acessos"
							}),
							/* @__PURE__ */ (0, j.jsx)("option", {
								value: "acoes",
								children: "Só ações"
							}),
							/* @__PURE__ */ (0, j.jsx)("option", {
								value: "acessos",
								children: "Só acessos"
							})
						]
					})]
				}),
				r && m === "acessos" && /* @__PURE__ */ (0, j.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-trail-result",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Resultado" }), /* @__PURE__ */ (0, j.jsxs)("select", {
						className: "fs-form-select",
						id: "health-trail-result",
						name: "resultado",
						defaultValue: i.resultado,
						children: [
							/* @__PURE__ */ (0, j.jsx)("option", {
								value: "",
								children: "Todos"
							}),
							/* @__PURE__ */ (0, j.jsx)("option", {
								value: "sucesso",
								children: "Sucesso"
							}),
							/* @__PURE__ */ (0, j.jsx)("option", {
								value: "falha",
								children: "Falha"
							})
						]
					})]
				}),
				/* @__PURE__ */ (0, j.jsx)(Y, {
					id: "health-trail-from",
					name: "de",
					label: "De",
					value: i.de
				}),
				/* @__PURE__ */ (0, j.jsx)(Y, {
					id: "health-trail-to",
					name: "ate",
					label: "Até",
					value: i.ate
				}),
				/* @__PURE__ */ (0, j.jsxs)("label", {
					className: "fs-check health-views",
					children: [/* @__PURE__ */ (0, j.jsx)("input", {
						className: "fs-check-input",
						type: "checkbox",
						name: "consultas",
						value: "1",
						defaultChecked: !!i.consultas
					}), /* @__PURE__ */ (0, j.jsx)("span", {
						className: "fs-check-label",
						children: "Mostrar consultas"
					})]
				}),
				/* @__PURE__ */ (0, j.jsxs)("div", {
					className: "backoffice-list-toolbar__actions",
					children: [/* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "submit",
						children: "Filtrar"
					}), d && /* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn backoffice-btn-ghost",
						type: "button",
						onClick: () => {
							g.current?.querySelector("input")?.focus(), h(""), p({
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
		}, JSON.stringify(i)), b ? /* @__PURE__ */ (0, j.jsx)(u, {
			message: b,
			onRetry: S
		}) : y ? y.data.length === 0 ? /* @__PURE__ */ (0, j.jsx)(t, { children: d ? "Nenhum registro encontrado com estes filtros." : "Nenhuma ação registrada ainda." }) : /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(W, {
			labelledBy: "health-trail-title",
			loading: x,
			events: y.data,
			columns: [
				"O que aconteceu",
				"Quem",
				"Empresa",
				"Quando"
			],
			cells: (t) => [
				/* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [t.title, t.failed && /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [" ", /* @__PURE__ */ (0, j.jsx)(f, {
					value: "true",
					labels: q
				})] })] }),
				C(t),
				t.company?.name ?? "Nenhuma",
				/* @__PURE__ */ (0, j.jsx)("time", {
					dateTime: t.created_at,
					children: e(t.created_at)
				})
			],
			facts: (e) => se(n, e)
		}), /* @__PURE__ */ (0, j.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, j.jsx)("span", { children: c(y.meta.total, "registro", "registros") }), /* @__PURE__ */ (0, j.jsx)(_, {
				label: "Páginas da trilha",
				meta: y.meta,
				loading: x,
				onPage: (e) => p(i, e)
			})]
		})] }) : /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	})] });
}
var Y = ({ id: e, name: t, label: n, value: r }) => /* @__PURE__ */ (0, j.jsxs)("label", {
	className: "fs-form-label backoffice-list-field backoffice-list-field--date",
	htmlFor: e,
	children: [/* @__PURE__ */ (0, j.jsx)("span", { children: n }), /* @__PURE__ */ (0, j.jsx)("input", {
		className: "fs-form-control",
		id: e,
		name: t,
		type: "date",
		defaultValue: r
	})]
});
function oe({ context: e, code: t }) {
	let n = /^CH-0*(\d+)$/.exec(t)?.[1];
	return !n || !e.permissions.has("platform.companies.manage") ? t : /* @__PURE__ */ (0, j.jsx)(r, {
		className: "backoffice-link",
		context: e,
		page: "team-support",
		href: "/backoffice/suporte",
		search: `?chamado=${n}`,
		children: t
	});
}
function X({ context: e, id: t, name: n }) {
	return e.permissions.has("platform.companies.view") ? /* @__PURE__ */ (0, j.jsx)(r, {
		className: "backoffice-link",
		context: e,
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(t)}`,
		children: n
	}) : n;
}
var Z = (e, t) => e || t ? [["Registro", /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [e && T(e), t && /* @__PURE__ */ (0, j.jsx)("span", {
	className: "backoffice-mono",
	children: t
})] })]] : [], se = (e, t) => [
	...t.failed === null ? [] : [["Resultado", t.failed ? "Falha" : "Sucesso"]],
	["Motivo", t.reason ?? "Não informado"],
	...t.ticket ? [["Chamado", /* @__PURE__ */ (0, j.jsx)(oe, {
		context: e,
		code: t.ticket
	})]] : [],
	...t.company ? [["Empresa", /* @__PURE__ */ (0, j.jsx)(X, {
		context: e,
		...t.company
	})]] : [],
	...Z(t.entity_type, t.entity_id),
	...t.changes.map(({ field: e, before: t, after: n }) => [D(e), /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [A(e, n), t !== null && /* @__PURE__ */ (0, j.jsxs)("span", { children: ["Antes: ", A(e, t)] })] })]),
	...t.email ? [["E-mail", t.email]] : [],
	...t.ip_address ? [["Endereço IP", t.ip_address]] : [],
	...t.user_agent ? [["Aparelho", a(t.user_agent)]] : []
], Q = {
	system: ["Rotina", "secondary"],
	gateway: ["Mercado Pago", "info"]
}, $ = [
	"q",
	"origem",
	"de",
	"ate"
];
function ce({ context: n }) {
	let { filters: r, page: i, filtered: a, apply: d } = G($), p = (0, U.useRef)(null), m = K({
		action: r.q,
		actor_type: r.origem,
		from: r.de,
		to: r.ate,
		page: i
	}), { data: h, error: g, loading: v, retry: y } = l(n, `/backoffice/audit/system-events?${m}`, "Não foi possível carregar os eventos.");
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(o, {
		context: n,
		area: "Auditoria e saúde",
		title: "Eventos do sistema",
		description: "O que as rotinas agendadas e o Mercado Pago mudaram, sem ação da equipe."
	}), /* @__PURE__ */ (0, j.jsxs)(s, {
		id: "health-events-title",
		title: h ? c(h.meta.total, "evento", "eventos") : "Eventos",
		subtitle: "Do mais recente ao mais antigo.",
		children: [/* @__PURE__ */ (0, j.jsxs)("form", {
			ref: p,
			className: "fs-filter-form backoffice-list-toolbar",
			role: "search",
			"aria-label": "Filtrar os eventos",
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget);
				d(Object.fromEntries($.map((e) => [e, String(t.get(e) ?? "").trim()])));
			},
			children: [
				/* @__PURE__ */ (0, j.jsxs)("label", {
					className: "fs-form-label backoffice-list-field backoffice-list-field--search",
					htmlFor: "health-events-q",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Busca" }), /* @__PURE__ */ (0, j.jsx)("input", {
						className: "fs-form-control",
						id: "health-events-q",
						name: "q",
						type: "search",
						placeholder: "O que aconteceu",
						maxLength: 100,
						autoComplete: "off",
						defaultValue: r.q
					})]
				}),
				/* @__PURE__ */ (0, j.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-events-origin",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Origem" }), /* @__PURE__ */ (0, j.jsxs)("select", {
						className: "fs-form-select",
						id: "health-events-origin",
						name: "origem",
						defaultValue: r.origem,
						children: [
							/* @__PURE__ */ (0, j.jsx)("option", {
								value: "",
								children: "Todas"
							}),
							/* @__PURE__ */ (0, j.jsx)("option", {
								value: "system",
								children: "Rotina"
							}),
							/* @__PURE__ */ (0, j.jsx)("option", {
								value: "gateway",
								children: "Mercado Pago"
							})
						]
					})]
				}),
				/* @__PURE__ */ (0, j.jsx)(Y, {
					id: "health-events-from",
					name: "de",
					label: "De",
					value: r.de
				}),
				/* @__PURE__ */ (0, j.jsx)(Y, {
					id: "health-events-to",
					name: "ate",
					label: "Até",
					value: r.ate
				}),
				/* @__PURE__ */ (0, j.jsxs)("div", {
					className: "backoffice-list-toolbar__actions",
					children: [/* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "submit",
						children: "Filtrar"
					}), a && /* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn backoffice-btn-ghost",
						type: "button",
						onClick: () => {
							p.current?.querySelector("input")?.focus(), d({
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
		}, JSON.stringify(r)), g ? /* @__PURE__ */ (0, j.jsx)(u, {
			message: g,
			onRetry: y
		}) : h ? h.data.length === 0 ? /* @__PURE__ */ (0, j.jsx)(t, { children: a ? "Nenhum evento encontrado com estes filtros." : "Nenhum evento registrado ainda." }) : /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(W, {
			labelledBy: "health-events-title",
			loading: v,
			events: h.data,
			columns: [
				"O que aconteceu",
				"Origem",
				"Empresa",
				"Quando"
			],
			cells: (t) => [
				t.title,
				/* @__PURE__ */ (0, j.jsx)(f, {
					value: t.actor_type,
					labels: Q
				}),
				t.company_name ?? "Nenhuma",
				/* @__PURE__ */ (0, j.jsx)("time", {
					dateTime: t.created_at,
					children: e(t.created_at)
				})
			],
			facts: (e) => [
				["Motivo", e.reason ?? "Não informado"],
				...e.company_id && e.company_name ? [["Empresa", /* @__PURE__ */ (0, j.jsx)(X, {
					context: n,
					id: e.company_id,
					name: e.company_name
				})]] : [],
				...Z(e.entity_type, e.entity_id),
				["Canal", /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [ne[e.origin_channel ?? ""] ?? "Não informado", e.origin_context && /* @__PURE__ */ (0, j.jsx)("span", {
					className: "backoffice-mono",
					children: e.origin_context
				})] })],
				...e.correlation_id ? [["Código da requisição", /* @__PURE__ */ (0, j.jsx)("span", {
					className: "backoffice-mono",
					children: e.correlation_id
				})]] : []
			]
		}), /* @__PURE__ */ (0, j.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, j.jsx)("span", { children: c(h.meta.total, "evento", "eventos") }), /* @__PURE__ */ (0, j.jsx)(_, {
				label: "Páginas de eventos",
				meta: h.meta,
				loading: v,
				onPage: (e) => d(r, e)
			})]
		})] }) : /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	})] });
}
// resources/js/backoffice/health/index.tsx
var le = {
	health: re,
	"health-trail": ae,
	"health-events": ce
};
function ue(e, t) {
	let n = e.querySelector("[data-health]"), r = le[t.page];
	if (!n || !r) throw Error("A área Auditoria e saúde não encontrou a página pedida.");
	let i = (0, v.createRoot)(n);
	return i.render(/* @__PURE__ */ (0, j.jsx)(r, { context: t })), () => i.unmount();
}
export { ue as mount };
