import { C as e, S as t, T as n, _ as r, a as i, b as a, c as o, d as s, f as c, g as l, h as u, i as d, m as f, n as p, r as m, s as h, u as g, w as _, x as v, y } from "./react-shared-8uTN4gXr.js";
import { t as b } from "./react-shared-CjGVjaV1.js";
import { t as x } from "./react-shared-DZ91j4MP.js";
// resources/js/backoffice/health/format.ts
var S = _(), C = (e) => {
	let t = Math.max(0, Math.floor((Date.now() - Date.parse(e)) / 6e4));
	return t < 60 ? `${t} min` : t < 2880 ? `${Math.floor(t / 60)} h` : `${Math.floor(t / 1440)} dias`;
}, w = {
	law_resumo: ["Fokus Law: plano e módulos", "Envio a cada 15 minutos"],
	law_lotacao: ["Fokus Law: lotações", "Envio a cada mudança"],
	mercado_pago: ["Mercado Pago", "Avisos de pagamento"],
	email: ["E-mail", "Convites, códigos e avisos"],
	lead_uso: ["Fokus Lead: uso", "Recebido uma vez por dia"]
}, T = {
	manutencao: "Manutenção programada",
	instabilidade: "Instabilidade",
	comunicado: "Comunicado"
}, ee = {
	customer: "Pessoa da empresa",
	anonymous: "Não identificado",
	gateway: "Mercado Pago",
	system: "Rotina do sistema"
}, E = ({ actor: e, actor_type: t }) => e ?? ee[t] ?? "Conta removida", te = {
	scheduler: "Rotina agendada",
	webhook: "Aviso do Mercado Pago",
	cli: "Comando interno",
	http: "Requisição ao servidor"
}, ne = {
	billing_checkout_attempt: "Tentativa de cobrança",
	catalog_publication: "Publicação do catálogo",
	company: "Empresa",
	company_membership: "Vínculo com a empresa",
	law_notice: "Aviso no Law",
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
}, re = (e) => ne[e] ?? t(e), D = {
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
	kind: "Tipo",
	law_unit_id: "Unidade",
	legal_name: "Razão social",
	locked_until: "Bloqueio até",
	manual_blocked_at: "Bloqueio pela equipe",
	mercado_pago_status: "Situação no Mercado Pago",
	message: "Texto",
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
}, O = (e) => D[e] ?? t(e), ie = /* @__PURE__ */ new Set([
	"amount",
	"base_amount",
	"discount_amount",
	"monthly_amount",
	"monthly_price",
	"refund_amount"
]), ae = {
	true: "Sim",
	false: "Não"
}, k = (e, t) => t ? ie.has(e) && Number.isFinite(Number(t)) ? v(Number(t)) : /^\d{4}-\d\d-\d\dT.+(Z|[+-]\d\d:\d\d)$/.test(t) ? a(t) : ae[t] ?? t : "Vazio", A = f();
function j({ context: t }) {
	let n = p(t, "/backoffice/health", "Não foi possível carregar a situação dos serviços."), r = p(t, "/backoffice/health/law", "Não foi possível consultar o Fokus Law."), i = p(t, "/backoffice/audit?per_page=5", "Não foi possível carregar a trilha."), a = () => {
		n.retry(), r.retry(), i.retry();
	}, c = b(t, a, "a situação dos envios ao Law"), l = n.loading || r.loading, { data: u } = n, f = async () => {
		await window.BackofficeDialog.confirm({
			title: "Reenviar tudo ao Law?",
			message: "Plano, módulos e lotações de todas as unidades ligadas são enviados de novo, começando pelas que pararam. O Law só atualiza os dados, sem duplicar nada.",
			confirmText: "Reenviar tudo"
		}) && await c.run("/backoffice/health/law-units/resend", { done: oe });
	};
	return /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [
		/* @__PURE__ */ (0, A.jsx)(d, {
			context: t,
			title: "Saúde",
			description: "Os serviços ligados à plataforma e o que parou.",
			children: /* @__PURE__ */ (0, A.jsx)("button", {
				className: "fs-btn fs-btn-primary",
				type: "button",
				disabled: l,
				onClick: a,
				children: l ? "Verificando…" : "Verificar agora"
			})
		}),
		c.notice && /* @__PURE__ */ (0, A.jsx)(m, { ...c.notice }),
		u?.scheduler.state === "parado" && u.scheduler.last_run_at && /* @__PURE__ */ (0, A.jsx)(m, {
			tone: "danger",
			text: `O agendador do servidor parou: nenhuma rotina roda desde ${e(u.scheduler.last_run_at)}. Envios ao Law, conciliação e prazos ficam sem atualização até ele voltar.`
		}),
		/* @__PURE__ */ (0, A.jsx)(s, {
			id: "health-services-title",
			title: "Serviços",
			subtitle: u ? `${M(u.services)} Verificado: ${e(u.checked_at)}.` : void 0,
			action: u?.can_resend && /* @__PURE__ */ (0, A.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				disabled: c.busy,
				onClick: () => void f(),
				children: c.busy ? "Reenviando…" : "Reenviar tudo ao Law"
			}),
			children: n.error ? /* @__PURE__ */ (0, A.jsx)(o, {
				message: n.error,
				onRetry: n.retry
			}) : u ? /* @__PURE__ */ (0, A.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": n.loading,
				children: /* @__PURE__ */ (0, A.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "health-services-title",
					children: [/* @__PURE__ */ (0, A.jsx)(N, {
						first: "Serviço",
						action: !0
					}), /* @__PURE__ */ (0, A.jsxs)("tbody", { children: [/* @__PURE__ */ (0, A.jsx)(ce, { law: r }), u.services.map((e) => /* @__PURE__ */ (0, A.jsx)(le, {
						context: t,
						service: e
					}, e.code))] })]
				})
			}) : /* @__PURE__ */ (0, A.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			})
		}),
		/* @__PURE__ */ (0, A.jsx)(I, {
			context: t,
			law: r
		}),
		u && /* @__PURE__ */ (0, A.jsx)(R, {
			routines: u.routines,
			loading: n.loading
		}),
		/* @__PURE__ */ (0, A.jsx)(z, {
			context: t,
			trail: i
		})
	] });
}
var oe = ({ accepted: e, refused: t, remaining: n }) => {
	let i = [
		`${r(e, "unidade atualizada", "unidades atualizadas")} no Law.`,
		t > 0 && `${r(t, "não foi aceita", "não foram aceitas")}: veja quais na tabela abaixo.`,
		n > 0 && `${r(n, "ficou", "ficaram")} para a próxima vez, porque o Law demorou a responder.`
	].filter(Boolean).join(" ");
	return {
		tone: t || n ? "danger" : "success",
		text: i
	};
}, M = (e) => {
	let t = e.filter(({ state: e }) => e === "atencao").length;
	return t === 0 ? "Nenhum pede atenção." : `${r(t, "pede atenção", "pedem atenção")}.`;
}, N = ({ first: e, action: t = !1 }) => /* @__PURE__ */ (0, A.jsx)("thead", { children: /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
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
] }) }), se = {
	normal: ["Normal", "success"],
	sem_resposta: ["Sem resposta", "danger"],
	recusado: ["Recusou a consulta", "danger"],
	sem_configuracao: ["Sem configuração", "secondary"],
	sem_unidade: ["Sem uso", "secondary"]
};
function ce({ law: { data: e, error: t, loading: n } }) {
	return /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, A.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Serviço",
			children: [/* @__PURE__ */ (0, A.jsx)("strong", { children: "Fokus Law: sistema" }), /* @__PURE__ */ (0, A.jsx)("small", { children: "Perguntado nesta verificação" })]
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Situação",
			children: n ? "Verificando…" : t || !e ? "Não verificado" : /* @__PURE__ */ (0, A.jsx)(c, {
				value: e.state,
				labels: se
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
function le({ context: t, service: n }) {
	let [r, i] = w[n.code] ?? [n.code, ""], { units: a } = n;
	return /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, A.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Serviço",
			children: [/* @__PURE__ */ (0, A.jsx)("strong", { children: r }), /* @__PURE__ */ (0, A.jsx)("small", { children: i })]
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Situação",
			children: /* @__PURE__ */ (0, A.jsx)(c, {
				value: n.state,
				labels: u
			})
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Último sucesso",
			children: n.last_success_at ? e(n.last_success_at) : "Nenhum"
		}),
		/* @__PURE__ */ (0, A.jsxs)("td", {
			"data-label": "Falhas em 24 h",
			children: [n.failures.toLocaleString("pt-BR"), a && a.total > 0 && /* @__PURE__ */ (0, A.jsxs)("small", { children: [a.first.map((e) => e.name).join(", "), a.total > a.first.length && ` e mais ${a.total - a.first.length}`] })]
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações",
			children: /* @__PURE__ */ (0, A.jsx)(P, {
				context: t,
				service: n,
				name: r
			})
		})
	] });
}
function P({ context: e, service: { code: t, units: n }, name: r }) {
	let [i] = n?.first ?? [];
	if (i && e.permissions.has("platform.companies.view")) return /* @__PURE__ */ (0, A.jsxs)(g, {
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
	return a ? /* @__PURE__ */ (0, A.jsxs)(g, {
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
var F = {
	sem_unidade: "Nenhuma unidade está ligada ao Law.",
	sem_configuracao: "A ligação com o Law não está configurada neste ambiente.",
	sem_resposta: "O Law não respondeu. Tente verificar de novo em alguns minutos.",
	recusado: "O Law recusou a consulta. A versão dele pode ser anterior a este quadro, ou a chave entre os dois sistemas pode estar diferente."
};
function I({ context: e, law: { data: t, error: n, loading: a, retry: c } }) {
	let l = t && F[t.state];
	return /* @__PURE__ */ (0, A.jsxs)(s, {
		id: "health-queue-title",
		title: "Consultas aos tribunais, por unidade",
		subtitle: "Somente números. Os processos ficam no Law.",
		children: [t?.worker_enabled === !1 && /* @__PURE__ */ (0, A.jsx)("p", {
			className: "health-notice",
			children: "As consultas aos tribunais estão desligadas no Law: os pedidos esperam até serem ligadas."
		}), n ? /* @__PURE__ */ (0, A.jsx)(o, {
			message: n,
			onRetry: c
		}) : t ? l ? /* @__PURE__ */ (0, A.jsx)(i, { children: l }) : /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": a,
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
				] }) }), /* @__PURE__ */ (0, A.jsx)("tbody", { children: t.units.map((t) => /* @__PURE__ */ (0, A.jsx)(L, {
					context: e,
					unit: t
				}, t.id)) })]
			})
		}), t.total > t.units.length && /* @__PURE__ */ (0, A.jsx)("div", {
			className: "backoffice-list-panel__footer",
			children: /* @__PURE__ */ (0, A.jsxs)("span", { children: [
				t.units.length.toLocaleString("pt-BR"),
				" de ",
				r(t.total, "unidade ligada", "unidades ligadas"),
				"."
			] })
		})] }) : /* @__PURE__ */ (0, A.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	});
}
function L({ context: e, unit: t }) {
	let n = `?id=${encodeURIComponent(t.company_id)}&aba=unidades&unidade=${encodeURIComponent(t.id)}`;
	return /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, A.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Unidade",
			children: [e.permissions.has("platform.companies.view") ? /* @__PURE__ */ (0, A.jsx)(g, {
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
			children: t.failed > 0 ? /* @__PURE__ */ (0, A.jsx)(c, {
				value: "failed",
				labels: { failed: [t.failed.toLocaleString("pt-BR"), "danger"] }
			}) : "0"
		}),
		/* @__PURE__ */ (0, A.jsx)("td", {
			"data-label": "Mais antiga na fila",
			children: t.oldest_waiting_at ? C(t.oldest_waiting_at) : "Nenhuma"
		})
	] });
}
function R({ routines: t, loading: n }) {
	let r = [...t].sort((e, t) => Number(t.state === "atencao") - Number(e.state === "atencao"));
	return /* @__PURE__ */ (0, A.jsx)(s, {
		id: "health-routines-title",
		title: "Rotinas agendadas",
		subtitle: `${M(t)} Sem registro: a rotina ainda não rodou desde que este quadro existe.`,
		children: /* @__PURE__ */ (0, A.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": n,
			children: /* @__PURE__ */ (0, A.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "health-routines-title",
				children: [/* @__PURE__ */ (0, A.jsx)(N, { first: "Rotina" }), /* @__PURE__ */ (0, A.jsx)("tbody", { children: r.map((t) => /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, A.jsxs)("th", {
						className: "backoffice-col--primary",
						scope: "row",
						"data-label": "Rotina",
						children: [/* @__PURE__ */ (0, A.jsx)("strong", { children: t.name }), /* @__PURE__ */ (0, A.jsx)("small", { children: t.schedule })]
					}),
					/* @__PURE__ */ (0, A.jsx)("td", {
						"data-label": "Situação",
						children: /* @__PURE__ */ (0, A.jsx)(c, {
							value: t.state,
							labels: u
						})
					}),
					/* @__PURE__ */ (0, A.jsx)("td", {
						"data-label": "Último sucesso",
						children: t.last_success_at ? e(t.last_success_at) : "Nenhum"
					}),
					/* @__PURE__ */ (0, A.jsxs)("td", {
						"data-label": "Falhas em 24 h",
						children: [t.failures.toLocaleString("pt-BR"), t.failures > 0 && t.last_failure_at && /* @__PURE__ */ (0, A.jsxs)("small", { children: ["Última: ", e(t.last_failure_at)] })]
					})
				] }, t.code)) })]
			})
		})
	});
}
function z({ context: t, trail: { data: n, error: r, retry: a } }) {
	return /* @__PURE__ */ (0, A.jsx)(s, {
		id: "health-recent-title",
		title: "Trilha recente",
		action: /* @__PURE__ */ (0, A.jsx)(g, {
			className: "backoffice-link",
			context: t,
			page: "health-trail",
			href: "/backoffice/auditoria",
			children: "Ver a trilha completa"
		}),
		children: r ? /* @__PURE__ */ (0, A.jsx)(o, {
			message: r,
			onRetry: a
		}) : n ? n.data.length === 0 ? /* @__PURE__ */ (0, A.jsx)(i, { children: "Nenhuma ação registrada ainda." }) : /* @__PURE__ */ (0, A.jsx)("ol", {
			className: "backoffice-timeline",
			children: n.data.map((t) => /* @__PURE__ */ (0, A.jsxs)("li", { children: [/* @__PURE__ */ (0, A.jsx)("time", {
				dateTime: t.created_at,
				children: e(t.created_at)
			}), /* @__PURE__ */ (0, A.jsxs)("div", { children: [/* @__PURE__ */ (0, A.jsx)("strong", { children: t.title }), /* @__PURE__ */ (0, A.jsx)("span", { children: [
				E(t),
				t.company?.name,
				t.ticket && `chamado ${t.ticket}`
			].filter(Boolean).join(", ") })] })] }, t.id))
		}) : /* @__PURE__ */ (0, A.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/health/notice-form.tsx
var B = n(), V = 240, H = (e) => `${l(e.slice(0, 10))}, ${e.slice(11, 16)}`;
function U({ context: e, action: { busy: t, run: n }, awaiting: i, onPublished: a, onCancel: c }) {
	let { data: l, error: u, retry: d } = p(e, "/backoffice/law-notices/companies", "Não foi possível carregar as empresas."), [f, m] = (0, B.useState)("manutencao"), [h, g] = (0, B.useState)(""), _ = async (e) => {
		e.preventDefault();
		let t = new FormData(e.currentTarget), r = (e) => String(t.get(e) ?? ""), [o, s, c] = [
			r("company_id"),
			r("starts_at"),
			r("ends_at")
		], u = l?.data.find(({ id: e }) => e === o)?.name ?? "todas as empresas";
		await window.BackofficeDialog.confirm({
			title: "Publicar este aviso no Law?",
			confirmText: "Publicar aviso",
			message: `Quem usa o Law em ${u} verá o aviso ${s ? `de ${H(s)}` : "a partir de agora"} até ${H(c)}. O texto não pode ser alterado depois; para corrigir, encerre e publique outro.`
		}) && await n("/backoffice/law-notices", {
			body: {
				kind: f,
				message: h,
				company_id: o || null,
				starts_at: s || null,
				ends_at: c
			},
			done: ({ notice: e }) => ({
				tone: "success",
				text: e.awaiting_law ? `Aviso publicado no Cloud. ${i}` : e.state === "agendado" ? "Aviso agendado." : "Aviso publicado. Aparece no Law em até um minuto."
			}),
			onDone: a
		});
	};
	return /* @__PURE__ */ (0, A.jsx)(s, {
		id: "health-notice-form-title",
		title: "Novo aviso",
		subtitle: "Escreva no texto o dia, a hora e o que muda para quem usa. Não inclua nome de pessoa nem dado de processo.",
		children: u ? /* @__PURE__ */ (0, A.jsx)(o, {
			message: u,
			onRetry: d
		}) : l ? /* @__PURE__ */ (0, A.jsxs)("form", {
			className: "health-form",
			"aria-labelledby": "health-notice-form-title",
			onSubmit: (e) => void _(e),
			children: [
				/* @__PURE__ */ (0, A.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "health-notice-kind",
					children: [/* @__PURE__ */ (0, A.jsx)("span", { children: "Tipo" }), /* @__PURE__ */ (0, A.jsx)("select", {
						className: "fs-form-select",
						id: "health-notice-kind",
						value: f,
						onChange: (e) => m(e.target.value),
						autoFocus: !0,
						children: Object.entries(T).map(([e, t]) => /* @__PURE__ */ (0, A.jsx)("option", {
							value: e,
							children: t
						}, e))
					})]
				}),
				/* @__PURE__ */ (0, A.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "health-notice-company",
					children: [/* @__PURE__ */ (0, A.jsx)("span", { children: "Destino" }), /* @__PURE__ */ (0, A.jsxs)("select", {
						className: "fs-form-select",
						id: "health-notice-company",
						name: "company_id",
						children: [/* @__PURE__ */ (0, A.jsx)("option", {
							value: "",
							children: "Todas as empresas"
						}), l.data.map(({ id: e, name: t, units: n }) => /* @__PURE__ */ (0, A.jsx)("option", {
							value: e,
							children: `${t} (${r(n, "unidade", "unidades")})`
						}, e))]
					})]
				}),
				/* @__PURE__ */ (0, A.jsxs)("div", {
					className: "backoffice-field health-form__wide",
					children: [
						/* @__PURE__ */ (0, A.jsx)("label", {
							htmlFor: "health-notice-message",
							children: "Texto"
						}),
						/* @__PURE__ */ (0, A.jsx)("textarea", {
							className: "fs-form-control",
							id: "health-notice-message",
							rows: 3,
							minLength: 10,
							maxLength: V,
							value: h,
							onChange: (e) => g(e.target.value),
							"aria-describedby": "health-notice-count",
							required: !0
						}),
						/* @__PURE__ */ (0, A.jsxs)("small", {
							id: "health-notice-count",
							children: [
								h.length,
								" de ",
								V,
								" caracteres"
							]
						})
					]
				}),
				/* @__PURE__ */ (0, A.jsxs)("div", {
					className: "backoffice-field",
					children: [
						/* @__PURE__ */ (0, A.jsx)("label", {
							htmlFor: "health-notice-start",
							children: "Início (opcional)"
						}),
						/* @__PURE__ */ (0, A.jsx)("input", {
							className: "fs-form-control",
							id: "health-notice-start",
							name: "starts_at",
							type: "datetime-local",
							"aria-describedby": "health-notice-start-hint"
						}),
						/* @__PURE__ */ (0, A.jsx)("small", {
							id: "health-notice-start-hint",
							children: "Em branco, começa ao publicar."
						})
					]
				}),
				/* @__PURE__ */ (0, A.jsxs)("div", {
					className: "backoffice-field",
					children: [
						/* @__PURE__ */ (0, A.jsx)("label", {
							htmlFor: "health-notice-end",
							children: "Fim"
						}),
						/* @__PURE__ */ (0, A.jsx)("input", {
							className: "fs-form-control",
							id: "health-notice-end",
							name: "ends_at",
							type: "datetime-local",
							"aria-describedby": "health-notice-end-hint",
							required: !0
						}),
						/* @__PURE__ */ (0, A.jsx)("small", {
							id: "health-notice-end-hint",
							children: "Horário de Brasília. Até 30 dias depois do início."
						})
					]
				}),
				/* @__PURE__ */ (0, A.jsxs)("figure", {
					className: "backoffice-field health-form__wide",
					children: [/* @__PURE__ */ (0, A.jsx)("figcaption", { children: "Como aparece no Law" }), /* @__PURE__ */ (0, A.jsxs)("p", {
						className: "health-band",
						"data-kind": f,
						children: [
							/* @__PURE__ */ (0, A.jsxs)("strong", { children: [T[f], "."] }),
							" ",
							h.trim() || "O texto do aviso aparece aqui."
						]
					})]
				}),
				/* @__PURE__ */ (0, A.jsxs)("div", {
					className: "health-form__actions",
					children: [/* @__PURE__ */ (0, A.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "submit",
						disabled: t,
						children: t ? "Enviando…" : "Publicar aviso"
					}), /* @__PURE__ */ (0, A.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "button",
						onClick: c,
						children: "Cancelar"
					})]
				})
			]
		}) : /* @__PURE__ */ (0, A.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/health/law-notices.tsx
var ue = {
	agendado: ["Agendado", "info"],
	no_ar: ["No ar", "success"],
	encerrado: ["Encerrado", "secondary"]
}, W = "O Law ainda não confirmou; o envio se repete a cada 5 minutos.";
function de({ context: e }) {
	let [t, n] = (0, B.useState)(1), [a, c] = (0, B.useState)(!1), l = (0, B.useRef)(null), { data: u, error: f, loading: h, retry: g } = p(e, `/backoffice/law-notices?page=${t}`, "Não foi possível carregar os avisos."), _ = b(e, g, "a lista de avisos"), v = () => {
		c(!1), l.current?.focus();
	}, y = () => {
		n(1), v();
	};
	return /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [
		/* @__PURE__ */ (0, A.jsx)(d, {
			context: e,
			title: "Avisos no Law",
			description: "A faixa que aparece no topo de todas as telas do Fokus Law, no período marcado.",
			children: /* @__PURE__ */ (0, A.jsxs)("button", {
				ref: l,
				className: "fs-btn fs-btn-primary",
				id: "notice-new",
				type: "button",
				"aria-expanded": a,
				onClick: () => {
					_.clear(), c(!0);
				},
				children: [/* @__PURE__ */ (0, A.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), "Novo aviso"]
			})
		}),
		_.notice && /* @__PURE__ */ (0, A.jsx)(m, { ..._.notice }),
		a && /* @__PURE__ */ (0, A.jsx)(U, {
			context: e,
			action: _,
			awaiting: W,
			onPublished: y,
			onCancel: v
		}),
		/* @__PURE__ */ (0, A.jsxs)(s, {
			id: "health-notices-title",
			title: u ? r(u.meta.total, "aviso", "avisos") : "Avisos",
			subtitle: "Do mais recente ao mais antigo. Ninguém recebe e-mail nem mensagem.",
			children: [f ? /* @__PURE__ */ (0, A.jsx)(o, {
				message: f,
				onRetry: g
			}) : u ? u.data.length === 0 ? /* @__PURE__ */ (0, A.jsx)(i, { children: "Nenhum aviso publicado ainda. Use “Novo aviso” para informar uma manutenção ou uma instabilidade." }) : /* @__PURE__ */ (0, A.jsx)(fe, {
				notices: u.data,
				loading: h,
				action: _
			}) : /* @__PURE__ */ (0, A.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			}), u && /* @__PURE__ */ (0, A.jsx)(x, {
				label: "Páginas de avisos",
				meta: u.meta,
				loading: h,
				onPage: n
			})]
		})
	] });
}
function fe({ notices: e, loading: n, action: { busy: r, run: i } }) {
	let o = async ({ id: e, state: t, company: n }) => {
		await window.BackofficeDialog.confirm(t === "agendado" ? {
			title: "Cancelar este aviso?",
			message: "Ele não chega a aparecer no Law. Para voltar atrás, publique outro.",
			confirmText: "Cancelar aviso"
		} : {
			title: "Encerrar este aviso?",
			message: `Ele sai do topo do Law para ${n ? n.name : "todas as empresas"}. Para voltar atrás, publique outro.`,
			confirmText: "Encerrar aviso"
		}) && await i(`/backoffice/law-notices/${e}/end`, {
			done: ({ notice: e }) => ({
				tone: "success",
				text: e.awaiting_law ? `Aviso encerrado no Cloud. ${W}` : t === "agendado" ? "Aviso cancelado." : "Aviso encerrado."
			}),
			onDone: () => document.getElementById("health-notices-title")?.focus()
		});
	};
	return /* @__PURE__ */ (0, A.jsx)("div", {
		className: "fs-table-responsive backoffice-data-table",
		"aria-busy": n,
		children: /* @__PURE__ */ (0, A.jsxs)("table", {
			className: "fs-table fs-table-records fs-table-hover health-notices",
			"aria-labelledby": "health-notices-title",
			children: [/* @__PURE__ */ (0, A.jsx)("thead", { children: /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, A.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "col",
					children: "Aviso"
				}),
				/* @__PURE__ */ (0, A.jsx)("th", {
					scope: "col",
					children: "Destino"
				}),
				/* @__PURE__ */ (0, A.jsx)("th", {
					scope: "col",
					children: "Início"
				}),
				/* @__PURE__ */ (0, A.jsx)("th", {
					scope: "col",
					children: "Fim"
				}),
				/* @__PURE__ */ (0, A.jsx)("th", {
					scope: "col",
					children: "Situação"
				}),
				/* @__PURE__ */ (0, A.jsx)("th", {
					className: "backoffice-col--action",
					scope: "col",
					children: /* @__PURE__ */ (0, A.jsx)("span", {
						className: "fs-u-visually-hidden",
						children: "Ações"
					})
				})
			] }) }), /* @__PURE__ */ (0, A.jsx)("tbody", { children: e.map((e) => {
				let n = T[e.kind] ?? t(e.kind);
				return /* @__PURE__ */ (0, A.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, A.jsxs)("th", {
						className: "backoffice-col--primary",
						scope: "row",
						"data-label": "Aviso",
						children: [/* @__PURE__ */ (0, A.jsx)("strong", { children: n }), /* @__PURE__ */ (0, A.jsx)("small", { children: e.message })]
					}),
					/* @__PURE__ */ (0, A.jsx)("td", {
						"data-label": "Destino",
						children: e.company?.name ?? "Todas as empresas"
					}),
					/* @__PURE__ */ (0, A.jsxs)("td", {
						"data-label": "Início",
						children: [/* @__PURE__ */ (0, A.jsx)("time", {
							dateTime: e.starts_at,
							children: a(e.starts_at)
						}), e.created_by && /* @__PURE__ */ (0, A.jsxs)("small", { children: ["Por ", e.created_by] })]
					}),
					/* @__PURE__ */ (0, A.jsxs)("td", {
						"data-label": "Fim",
						children: [/* @__PURE__ */ (0, A.jsx)("time", {
							dateTime: e.ends_at,
							children: a(e.ends_at)
						}), e.ended_by && /* @__PURE__ */ (0, A.jsxs)("small", { children: ["Encerrado por ", e.ended_by] })]
					}),
					/* @__PURE__ */ (0, A.jsxs)("td", {
						"data-label": "Situação",
						children: [/* @__PURE__ */ (0, A.jsx)(c, {
							value: e.state,
							labels: ue
						}), e.awaiting_law && /* @__PURE__ */ (0, A.jsx)("small", { children: "Aguardando o Law" })]
					}),
					/* @__PURE__ */ (0, A.jsx)("td", {
						className: "backoffice-col--action",
						"data-label": "Ações",
						children: e.state !== "encerrado" && /* @__PURE__ */ (0, A.jsx)("button", {
							className: "backoffice-link",
							type: "button",
							disabled: r,
							"aria-label": `${e.state === "agendado" ? "Cancelar" : "Encerrar"} o aviso: ${e.message}`,
							onClick: () => void o(e),
							children: e.state === "agendado" ? "Cancelar" : "Encerrar"
						})
					})
				] }, e.id);
			}) })]
		})
	});
}
// resources/js/backoffice/health/event-table.tsx
function G({ labelledBy: e, loading: t, events: n, columns: r, cells: i, facts: a }) {
	let [o, s] = (0, B.useState)(null);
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
				return /* @__PURE__ */ (0, A.jsxs)(B.Fragment, { children: [/* @__PURE__ */ (0, A.jsxs)("tr", {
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
function K(e) {
	let [t, n] = (0, B.useState)(() => {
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
var q = (e) => new URLSearchParams(Object.entries(e).filter(([, e]) => e).map(([e, t]) => [e, String(t)])), pe = {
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
function me({ context: e }) {
	let t = e.admin?.role === "superadministrador", { filters: n, page: l, filtered: u, apply: f } = K(J), [m, g] = (0, B.useState)(n.tipo), _ = (0, B.useRef)(null), v = q({
		q: n.q,
		kind: t && n.tipo,
		result: t && n.tipo === "acessos" && n.resultado,
		from: n.de,
		to: n.ate,
		views: n.consultas && 1
	}), { data: y, error: b, loading: S, retry: C } = p(e, `/backoffice/audit?${new URLSearchParams([...v, ["page", String(l)]])}`, "Não foi possível carregar a trilha.");
	return /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)(d, {
		context: e,
		title: "Trilha de auditoria",
		description: t ? "O que a equipe e as pessoas fizeram, e quem entrou." : "O que a equipe e as pessoas fizeram.",
		children: /* @__PURE__ */ (0, A.jsxs)("a", {
			className: "fs-btn fs-btn-outline-primary",
			href: `/api/backoffice/audit/export${v.size ? `?${v}` : ""}`,
			download: !0,
			children: [/* @__PURE__ */ (0, A.jsx)("img", {
				src: "/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png",
				alt: ""
			}), "Exportar"]
		})
	}), /* @__PURE__ */ (0, A.jsxs)(s, {
		id: "health-trail-title",
		title: y ? r(y.meta.total, "registro", "registros") : "Registros",
		subtitle: "Do mais recente ao mais antigo. As ações ficam guardadas por 180 dias, e a exportação traz até 5.000 registros.",
		children: [/* @__PURE__ */ (0, A.jsxs)(h, {
			id: "health-trail-q",
			formKey: JSON.stringify(n),
			label: "Filtrar a trilha",
			searchRef: _,
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget);
				f(Object.fromEntries(J.map((e) => [e, String(t.get(e) ?? "").trim()])));
			},
			onClear: () => {
				_.current?.focus(), g(""), f({
					q: "",
					tipo: "",
					resultado: "",
					de: "",
					ate: "",
					consultas: ""
				});
			},
			filtered: u,
			applied: J.filter((e) => e !== "q" && n[e]).length,
			search: {
				name: "q",
				label: "Busca",
				placeholder: "Pessoa, empresa ou ação",
				maxLength: 150,
				value: n.q
			},
			children: [
				t && /* @__PURE__ */ (0, A.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-trail-kind",
					children: [/* @__PURE__ */ (0, A.jsx)("span", { children: "Tipo" }), /* @__PURE__ */ (0, A.jsxs)("select", {
						className: "fs-form-select",
						id: "health-trail-kind",
						name: "tipo",
						value: m,
						onChange: (e) => g(e.target.value),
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
				t && m === "acessos" && /* @__PURE__ */ (0, A.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-trail-result",
					children: [/* @__PURE__ */ (0, A.jsx)("span", { children: "Resultado" }), /* @__PURE__ */ (0, A.jsxs)("select", {
						className: "fs-form-select",
						id: "health-trail-result",
						name: "resultado",
						defaultValue: n.resultado,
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
				/* @__PURE__ */ (0, A.jsx)(Y, {
					id: "health-trail-from",
					name: "de",
					label: "De",
					value: n.de
				}),
				/* @__PURE__ */ (0, A.jsx)(Y, {
					id: "health-trail-to",
					name: "ate",
					label: "Até",
					value: n.ate
				}),
				/* @__PURE__ */ (0, A.jsxs)("label", {
					className: "fs-check health-views",
					children: [/* @__PURE__ */ (0, A.jsx)("input", {
						className: "fs-check-input",
						type: "checkbox",
						name: "consultas",
						value: "1",
						defaultChecked: !!n.consultas
					}), /* @__PURE__ */ (0, A.jsx)("span", {
						className: "fs-check-label",
						children: "Mostrar consultas"
					})]
				})
			]
		}), b ? /* @__PURE__ */ (0, A.jsx)(o, {
			message: b,
			onRetry: C
		}) : y ? y.data.length === 0 ? /* @__PURE__ */ (0, A.jsx)(i, { children: u ? "Nenhum registro encontrado com estes filtros." : "Nenhuma ação registrada ainda." }) : /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)(G, {
			labelledBy: "health-trail-title",
			loading: S,
			events: y.data,
			columns: [
				"O que aconteceu",
				"Quem",
				"Empresa",
				"Quando"
			],
			cells: (e) => [
				/* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [e.title, e.failed && /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [" ", /* @__PURE__ */ (0, A.jsx)(c, {
					value: "true",
					labels: pe
				})] })] }),
				E(e),
				e.company?.name ?? "Nenhuma",
				/* @__PURE__ */ (0, A.jsx)("time", {
					dateTime: e.created_at,
					children: a(e.created_at)
				})
			],
			facts: (t) => he(e, t)
		}), /* @__PURE__ */ (0, A.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, A.jsx)("span", { children: r(y.meta.total, "registro", "registros") }), /* @__PURE__ */ (0, A.jsx)(x, {
				label: "Páginas da trilha",
				meta: y.meta,
				loading: S,
				onPage: (e) => f(n, e)
			})]
		})] }) : /* @__PURE__ */ (0, A.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	})] });
}
var Y = ({ id: e, name: t, label: n, value: r }) => /* @__PURE__ */ (0, A.jsxs)("label", {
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
function X({ context: e, code: t }) {
	let n = /^CH-0*(\d+)$/.exec(t)?.[1];
	return !n || !e.permissions.has("platform.companies.manage") ? t : /* @__PURE__ */ (0, A.jsx)(g, {
		className: "backoffice-link",
		context: e,
		page: "team-support",
		href: "/backoffice/suporte",
		search: `?chamado=${n}`,
		children: t
	});
}
function Z({ context: e, id: t, name: n }) {
	return e.permissions.has("platform.companies.view") ? /* @__PURE__ */ (0, A.jsx)(g, {
		className: "backoffice-link",
		context: e,
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(t)}`,
		children: n
	}) : n;
}
var Q = (e, t) => e || t ? [["Registro", /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [e && re(e), t && /* @__PURE__ */ (0, A.jsx)("span", {
	className: "backoffice-mono",
	children: t
})] })]] : [], he = (e, t) => [
	...t.failed === null ? [] : [["Resultado", t.failed ? "Falha" : "Sucesso"]],
	["Motivo", t.reason ?? "Não informado"],
	...t.ticket ? [["Chamado", /* @__PURE__ */ (0, A.jsx)(X, {
		context: e,
		code: t.ticket
	})]] : [],
	...t.company ? [["Empresa", /* @__PURE__ */ (0, A.jsx)(Z, {
		context: e,
		...t.company
	})]] : [],
	...Q(t.entity_type, t.entity_id),
	...t.changes.map(({ field: e, before: t, after: n }) => [O(e), /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [k(e, n), t !== null && /* @__PURE__ */ (0, A.jsxs)("span", { children: ["Antes: ", k(e, t)] })] })]),
	...t.email ? [["E-mail", t.email]] : [],
	...t.ip_address ? [["Endereço IP", t.ip_address]] : [],
	...t.user_agent ? [["Aparelho", y(t.user_agent)]] : []
], ge = {
	system: ["Rotina", "secondary"],
	gateway: ["Mercado Pago", "info"]
}, $ = [
	"q",
	"origem",
	"de",
	"ate"
];
function _e({ context: e }) {
	let { filters: t, page: n, filtered: l, apply: u } = K($), f = (0, B.useRef)(null), m = q({
		action: t.q,
		actor_type: t.origem,
		from: t.de,
		to: t.ate,
		page: n
	}), { data: g, error: _, loading: v, retry: y } = p(e, `/backoffice/audit/system-events?${m}`, "Não foi possível carregar os eventos.");
	return /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)(d, {
		context: e,
		title: "Eventos do sistema",
		description: "O que as rotinas agendadas e o Mercado Pago mudaram, sem ação da equipe."
	}), /* @__PURE__ */ (0, A.jsxs)(s, {
		id: "health-events-title",
		title: g ? r(g.meta.total, "evento", "eventos") : "Eventos",
		subtitle: "Do mais recente ao mais antigo.",
		children: [/* @__PURE__ */ (0, A.jsxs)(h, {
			id: "health-events-q",
			formKey: JSON.stringify(t),
			label: "Filtrar os eventos",
			searchRef: f,
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget);
				u(Object.fromEntries($.map((e) => [e, String(t.get(e) ?? "").trim()])));
			},
			onClear: () => {
				f.current?.focus(), u({
					q: "",
					origem: "",
					de: "",
					ate: ""
				});
			},
			filtered: l,
			applied: $.filter((e) => e !== "q" && t[e]).length,
			search: {
				name: "q",
				label: "Busca",
				placeholder: "O que aconteceu",
				maxLength: 100,
				value: t.q
			},
			children: [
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
				/* @__PURE__ */ (0, A.jsx)(Y, {
					id: "health-events-from",
					name: "de",
					label: "De",
					value: t.de
				}),
				/* @__PURE__ */ (0, A.jsx)(Y, {
					id: "health-events-to",
					name: "ate",
					label: "Até",
					value: t.ate
				})
			]
		}), _ ? /* @__PURE__ */ (0, A.jsx)(o, {
			message: _,
			onRetry: y
		}) : g ? g.data.length === 0 ? /* @__PURE__ */ (0, A.jsx)(i, { children: l ? "Nenhum evento encontrado com estes filtros." : "Nenhum evento registrado ainda." }) : /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [/* @__PURE__ */ (0, A.jsx)(G, {
			labelledBy: "health-events-title",
			loading: v,
			events: g.data,
			columns: [
				"O que aconteceu",
				"Origem",
				"Empresa",
				"Quando"
			],
			cells: (e) => [
				e.title,
				/* @__PURE__ */ (0, A.jsx)(c, {
					value: e.actor_type,
					labels: ge
				}),
				e.company_name ?? "Nenhuma",
				/* @__PURE__ */ (0, A.jsx)("time", {
					dateTime: e.created_at,
					children: a(e.created_at)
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
				["Canal", /* @__PURE__ */ (0, A.jsxs)(A.Fragment, { children: [te[t.origin_channel ?? ""] ?? "Não informado", t.origin_context && /* @__PURE__ */ (0, A.jsx)("span", {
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
			children: [/* @__PURE__ */ (0, A.jsx)("span", { children: r(g.meta.total, "evento", "eventos") }), /* @__PURE__ */ (0, A.jsx)(x, {
				label: "Páginas de eventos",
				meta: g.meta,
				loading: v,
				onPage: (e) => u(t, e)
			})]
		})] }) : /* @__PURE__ */ (0, A.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	})] });
}
// resources/js/backoffice/health/index.tsx
var ve = {
	health: j,
	"health-trail": me,
	"health-events": _e,
	"health-notices": de
};
function ye(e, t) {
	let n = e.querySelector("[data-health]"), r = ve[t.page];
	if (!n || !r) throw Error("A área Auditoria e saúde não encontrou a página pedida.");
	let i = (0, S.createRoot)(n);
	return i.render(/* @__PURE__ */ (0, A.jsx)(r, { context: t })), () => i.unmount();
}
export { ye as mount };
