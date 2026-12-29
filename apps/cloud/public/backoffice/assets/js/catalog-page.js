import { S as e, T as t, _ as n, a as r, b as i, c as a, d as o, f as s, i as c, l, m as u, n as d, r as f, t as p, u as m, v as h, w as g, x as _ } from "./react-shared-8uTN4gXr.js";
// resources/js/backoffice/catalog/parts.tsx
var v = g(), y = t(), b = u(), x = {
	incluido: ["Novo", "info"],
	alterado: ["Alterado", "warning"],
	retirado: ["Sai do catálogo", "danger"]
}, S = {
	...x,
	publicado: ["Publicado", "success"],
	fora: ["Fora do catálogo", "secondary"]
}, C = {
	product: "Produto",
	plan: "Plano",
	module: "Módulo"
}, w = {
	name: "Nome",
	monthly_amount: "Preço mensal",
	module_code: "Código no Law",
	segment: "Segmento",
	segments: "Segmentos",
	audience: "Público",
	modules: "Módulos",
	requires: "Depende de",
	incompatible: "Incompatível com",
	capabilities: "Recursos"
}, T = {
	description: "Descrição alterada",
	personalizations: "Personalizações alteradas"
}, E = {
	featured: ["Passa a ser destaque", "Deixa de ser destaque"],
	available_standalone: ["Passa a ser vendido avulso", "Deixa de ser vendido avulso"]
};
function D(e) {
	let [t, n] = (0, y.useState)(() => new URLSearchParams(location.search).get("produto")), r = d(e, `/backoffice/catalog/review${t ? `?product=${encodeURIComponent(t)}` : ""}`, "Não foi possível carregar o catálogo."), i = (e) => {
		O({ produto: e }), n(e);
	};
	return {
		...r,
		choose: i
	};
}
var O = (e) => history.replaceState(history.state, "", `${location.pathname}?${new URLSearchParams(e)}`);
function k({ context: e, title: t, description: n, review: r, onProduct: i, children: a }) {
	return /* @__PURE__ */ (0, b.jsxs)(c, {
		context: e,
		title: t,
		description: n,
		children: [r && r.products.length > 1 && /* @__PURE__ */ (0, b.jsxs)("label", {
			className: "backoffice-field",
			htmlFor: "catalog-product",
			children: [/* @__PURE__ */ (0, b.jsx)("span", { children: "Produto" }), /* @__PURE__ */ (0, b.jsx)("select", {
				className: "fs-form-select",
				id: "catalog-product",
				value: r.product.code,
				onChange: (e) => i(e.target.value),
				children: r.products.map(({ code: e, name: t }) => /* @__PURE__ */ (0, b.jsx)("option", {
					value: e,
					children: t
				}, e))
			})]
		}), a]
	});
}
function A({ changes: e, labelledBy: t }) {
	return /* @__PURE__ */ (0, b.jsx)("div", {
		className: "fs-table-responsive backoffice-data-table",
		children: /* @__PURE__ */ (0, b.jsxs)("table", {
			className: "fs-table fs-table-records fs-table-hover",
			"aria-labelledby": t,
			children: [/* @__PURE__ */ (0, b.jsx)("thead", { children: /* @__PURE__ */ (0, b.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, b.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "col",
					children: "Item"
				}),
				/* @__PURE__ */ (0, b.jsx)("th", {
					scope: "col",
					children: "O que muda"
				}),
				/* @__PURE__ */ (0, b.jsx)("th", {
					className: "backoffice-col--status",
					scope: "col",
					children: "Situação"
				})
			] }) }), /* @__PURE__ */ (0, b.jsx)("tbody", { children: e.map((e) => /* @__PURE__ */ (0, b.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, b.jsxs)("th", {
					className: "backoffice-col--primary",
					scope: "row",
					"data-label": "Item",
					children: [/* @__PURE__ */ (0, b.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, b.jsx)("small", { children: C[e.type] })]
				}),
				/* @__PURE__ */ (0, b.jsx)("td", {
					"data-label": "O que muda",
					children: /* @__PURE__ */ (0, b.jsx)(j, { change: e })
				}),
				/* @__PURE__ */ (0, b.jsx)("td", {
					className: "backoffice-col--status",
					"data-label": "Situação",
					children: /* @__PURE__ */ (0, b.jsx)(s, {
						value: e.kind,
						labels: x
					})
				})
			] }, `${e.type}:${e.id}`)) })]
		})
	});
}
function j({ change: e }) {
	return e.kind === "incluido" ? "Entra no catálogo" : e.kind === "retirado" ? "Deixa de ser oferecido" : /* @__PURE__ */ (0, b.jsx)("ul", {
		className: "catalog-changes",
		children: e.fields.map((e) => /* @__PURE__ */ (0, b.jsx)("li", { children: M(e) }, e.field))
	});
}
function M({ field: t, from: n, to: r, added: i = [], removed: a = [] }) {
	if (T[t]) return T[t];
	if (E[t]) return E[t][+!r];
	let o = w[t] ?? e(t);
	if (n === void 0) {
		let n = t === "capabilities" || t === "segments", r = (t) => (n ? t.map(e) : t).join(", ");
		return `${o}: ${[i.length && `entra ${r(i)}`, a.length && `sai ${r(a)}`].filter(Boolean).join("; ")}`;
	}
	let s = (n) => t === "monthly_amount" ? _(Number(n)) : t === "segment" || t === "audience" ? e(String(n)) : `“${n}”`;
	return `${o}: de ${s(n)} para ${s(r)}`;
}
var N = ({ companies: e, law_units: t }) => {
	if (!e) return "Nenhuma empresa tem contrato com o que muda.";
	let r = t ? `, e ${n(t, "unidade do Law está ligada", "unidades do Law estão ligadas")} a ${e === 1 ? "ela" : "elas"}` : "";
	return `${n(e, "empresa tem", "empresas têm")} contrato com o que muda${r}.`;
};
// resources/js/backoffice/catalog/matrix.tsx
function P({ context: e }) {
	let { data: t, error: n, loading: i, retry: s, choose: c } = D(e), l = t ? `?produto=${encodeURIComponent(t.product.code)}` : "", u = t?.product.version;
	return /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [/* @__PURE__ */ (0, b.jsxs)(k, {
		context: e,
		title: "Módulos por plano",
		description: "O que cada plano vende e o que ele libera no produto.",
		review: t,
		onProduct: c,
		children: [u && /* @__PURE__ */ (0, b.jsx)(m, {
			context: e,
			className: "fs-btn fs-btn-outline-primary",
			page: "catalog-publications",
			href: "/backoffice/publicacoes",
			search: `${l}&de=${u}&para=rascunho`,
			children: "Comparar versões"
		}), /* @__PURE__ */ (0, b.jsx)(m, {
			context: e,
			className: "fs-btn fs-btn-primary",
			page: "catalog-publications",
			href: "/backoffice/publicacoes",
			search: l,
			children: "Revisar e publicar"
		})]
	}), n ? /* @__PURE__ */ (0, b.jsx)(a, {
		message: n,
		onRetry: s
	}) : t ? /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [
		/* @__PURE__ */ (0, b.jsx)(I, { review: t }),
		/* @__PURE__ */ (0, b.jsx)(L, { review: t }),
		/* @__PURE__ */ (0, b.jsx)(o, {
			id: "catalog-matrix-title",
			title: `${t.product.name}: módulos por plano`,
			subtitle: "Como está no rascunho, com o que ainda não foi publicado.",
			children: t.modules.length === 0 ? /* @__PURE__ */ (0, b.jsx)(r, { children: "Nenhum módulo cadastrado neste produto." }) : /* @__PURE__ */ (0, b.jsx)(R, {
				review: t,
				loading: i
			})
		}),
		t.law_alerts.length > 0 && /* @__PURE__ */ (0, b.jsx)(o, {
			id: "catalog-law-title",
			title: "Conferência com o Law",
			subtitle: "Não impede a publicação, mas a unidade não recebe o que o plano promete.",
			children: /* @__PURE__ */ (0, b.jsx)("ul", {
				className: "catalog-alerts",
				children: F(t.law_alerts)
			})
		})
	] }) : /* @__PURE__ */ (0, b.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: "Carregando…"
	})] });
}
function F(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n of e) n.kind === "sem_correspondencia" && t.set(n.code, [...t.get(n.code) ?? [], n.module]);
	return [...[...t].map(([e, t]) => /* @__PURE__ */ (0, b.jsxs)("li", { children: [
		"O código ",
		/* @__PURE__ */ (0, b.jsx)("code", { children: e }),
		" não corresponde a nenhum módulo do Law, e quem contrata não recebe nada dele lá: ",
		t.join(", "),
		"."
	] }, e)), ...e.filter((e) => e.kind === "falta_dependencia").map(({ plan: e, module: t, requires: n }) => /* @__PURE__ */ (0, b.jsxs)("li", { children: [
		"No plano ",
		e,
		", falta ",
		n,
		": sem ele, o Law bloqueia ",
		t,
		"."
	] }, `${e}:${t}:${n}`))];
}
function I({ review: { product: e, changes: t, impact: r } }) {
	let i = {
		abertas: null,
		bloqueadas: "Enquanto a nova versão não for publicada, novas contratações ficam bloqueadas.",
		sem_versao: "Este produto ainda não tem versão publicada: ninguém consegue contratá-lo.",
		produto_inativo: "O produto está pausado: ninguém consegue contratá-lo."
	}[e.sales];
	return !i && t.length === 0 ? null : /* @__PURE__ */ (0, b.jsx)("div", {
		className: "fs-alert fs-alert-warning catalog-notice",
		children: /* @__PURE__ */ (0, b.jsxs)("p", { children: [
			t.length > 0 && /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [
				/* @__PURE__ */ (0, b.jsxs)("strong", { children: [
					"Rascunho com ",
					n(t.length, "alteração", "alterações"),
					"."
				] }),
				" ",
				N(r),
				" "
			] }),
			i,
			t.length > 0 && " Os contratos vigentes mantêm os módulos e o preço; a nova versão vale para novas contratações e trocas de plano."
		] })
	});
}
function L({ review: { product: e, changes: t, impact: r, law_alerts: i, modules: a } }) {
	return /* @__PURE__ */ (0, b.jsxs)("dl", {
		className: "backoffice-metrics",
		children: [
			/* @__PURE__ */ (0, b.jsx)(l, {
				label: "Versão publicada",
				value: e.release_version ?? (e.version ? `v${e.version}` : "Nenhuma"),
				note: e.published_at ? `em ${h(e.published_at)}` : "ainda não publicada"
			}),
			/* @__PURE__ */ (0, b.jsx)(l, {
				label: "Alterações no rascunho",
				value: t.length.toLocaleString("pt-BR"),
				note: r.price_changes ? `${n(r.price_changes, "plano muda", "planos mudam")} de preço` : "nenhum plano muda de preço"
			}),
			/* @__PURE__ */ (0, b.jsx)(l, {
				label: "Empresas afetadas",
				value: r.companies.toLocaleString("pt-BR"),
				note: a.some(({ law: e }) => e) ? n(r.law_units, "unidade do Law", "unidades do Law") : "com contrato do que muda"
			}),
			a.some(({ law: e }) => e) && /* @__PURE__ */ (0, b.jsx)(l, {
				label: "Alertas do Law",
				value: i.length.toLocaleString("pt-BR"),
				note: "códigos e dependências"
			})
		]
	});
}
function R({ review: { plans: e, modules: t }, loading: n }) {
	let r = t.some(({ law: e }) => e);
	return /* @__PURE__ */ (0, b.jsx)("div", {
		className: "fs-table-responsive backoffice-data-table",
		"aria-busy": n,
		children: /* @__PURE__ */ (0, b.jsxs)("table", {
			className: "fs-table fs-table-records fs-table-hover backoffice-matrix",
			"aria-labelledby": "catalog-matrix-title",
			children: [/* @__PURE__ */ (0, b.jsx)("thead", { children: /* @__PURE__ */ (0, b.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, b.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "col",
					children: "Módulo"
				}),
				e.map((e) => /* @__PURE__ */ (0, b.jsxs)("th", {
					className: "backoffice-matrix__cell",
					scope: "col",
					children: [/* @__PURE__ */ (0, b.jsx)("span", { children: e.name }), /* @__PURE__ */ (0, b.jsx)("small", { children: e.status === "ativo" ? _(e.monthly_amount) : "Pausado" })]
				}, e.id)),
				r && /* @__PURE__ */ (0, b.jsx)("th", {
					scope: "col",
					children: "O que libera no Law"
				}),
				/* @__PURE__ */ (0, b.jsx)("th", {
					className: "backoffice-col--status",
					scope: "col",
					children: "Situação"
				})
			] }) }), /* @__PURE__ */ (0, b.jsx)("tbody", { children: t.map((t) => /* @__PURE__ */ (0, b.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, b.jsxs)("th", {
					className: "backoffice-col--primary",
					scope: "row",
					"data-label": "Módulo",
					children: [
						/* @__PURE__ */ (0, b.jsx)("strong", { children: t.name }),
						/* @__PURE__ */ (0, b.jsx)("small", {
							className: "backoffice-mono",
							children: t.code
						}),
						t.requires.length > 0 && /* @__PURE__ */ (0, b.jsxs)("small", { children: ["Depende de ", t.requires.join(", ")] })
					]
				}),
				e.map((e) => {
					let n = t.plan_ids.includes(e.id);
					return /* @__PURE__ */ (0, b.jsx)("td", {
						className: "backoffice-matrix__cell",
						"data-label": e.name,
						"data-included": n,
						children: n ? "Incluído" : /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: ["Não", /* @__PURE__ */ (0, b.jsx)("span", {
							className: "fs-u-visually-hidden",
							children: " incluído"
						})] })
					}, e.id);
				}),
				r && /* @__PURE__ */ (0, b.jsx)("td", {
					"data-label": "O que libera no Law",
					children: t.law && /* @__PURE__ */ (0, b.jsx)(z, { law: t.law })
				}),
				/* @__PURE__ */ (0, b.jsx)("td", {
					className: "backoffice-col--status",
					"data-label": "Situação",
					children: /* @__PURE__ */ (0, b.jsx)(s, {
						value: t.situation,
						labels: S
					})
				})
			] }, t.id)) })]
		})
	});
}
function z({ law: e }) {
	return e.status === "sem_correspondencia" ? /* @__PURE__ */ (0, b.jsx)(s, {
		value: e.status,
		labels: { sem_correspondencia: ["Sem correspondência", "danger"] }
	}) : e.status === "portal" ? /* @__PURE__ */ (0, b.jsx)("span", {
		className: "catalog-muted",
		children: "Law de advocacia, no portal"
	}) : /* @__PURE__ */ (0, b.jsxs)("div", { children: [/* @__PURE__ */ (0, b.jsx)("strong", { children: e.name }), e.requires.length > 0 && /* @__PURE__ */ (0, b.jsxs)("small", { children: ["Exige ", e.requires.join(", ")] })] });
}
// resources/js/backoffice/catalog/publications.tsx
var B = "rascunho";
function V({ context: e }) {
	let { data: t, error: n, loading: r, retry: i, choose: o } = D(e), [s, c] = (0, y.useState)(null), [l, u] = (0, y.useState)(() => {
		let e = new URLSearchParams(location.search), [t, n] = [e.get("de"), e.get("para")];
		return t && n ? {
			from: t,
			to: n
		} : null;
	}), d = (e) => {
		c(null), u(null), o(e);
	}, p = (0, y.useRef)(!1);
	(0, y.useEffect)(() => {
		p.current && document.getElementById("catalog-compare-title")?.focus(), p.current = !1;
	}, [l]);
	let m = (e) => {
		t && O({
			produto: t.product.code,
			de: e.from,
			para: e.to
		}), u(e);
	};
	return /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [
		/* @__PURE__ */ (0, b.jsx)(k, {
			context: e,
			title: "Publicações",
			description: "O que muda na próxima versão, quem é afetado e o que as anteriores mudaram.",
			review: t,
			onProduct: d
		}),
		s && /* @__PURE__ */ (0, b.jsx)(f, { ...s }),
		n ? /* @__PURE__ */ (0, b.jsx)(a, {
			message: n,
			onRetry: i
		}) : t ? /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [
			/* @__PURE__ */ (0, b.jsx)(H, {
				context: e,
				review: t,
				loading: r,
				onResult: (e) => {
					c(e), i(), document.getElementById("catalog-next-title")?.focus();
				}
			}, t.product.id),
			l && t.product.version && /* @__PURE__ */ (0, b.jsx)(G, {
				context: e,
				review: t,
				range: l,
				onRange: m
			}, t.fingerprint),
			/* @__PURE__ */ (0, b.jsx)(W, {
				review: t,
				onCompare: (e) => {
					p.current = !0, m(e);
				}
			})
		] }) : /* @__PURE__ */ (0, b.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	] });
}
function H({ context: e, review: t, loading: i, onResult: a }) {
	let { product: s, changes: c, blockers: l, impact: u, law_alerts: d } = t, [f, h] = (0, y.useState)(!1), g = c.length > 0 || s.sales !== "abertas", _ = e.permissions.has("platform.catalog.publish"), v = async (n) => {
		if (n.preventDefault(), f) return;
		let r = new FormData(n.currentTarget);
		h(!0);
		try {
			let n = await e.api.request(`/backoffice/catalog/${encodeURIComponent(s.id)}/publish`, {
				method: "POST",
				body: {
					fingerprint: t.fingerprint,
					release_type: r.get("release_type"),
					reason: String(r.get("reason") ?? "").trim()
				}
			});
			e.signal.aborted || a({
				tone: "success",
				text: `Catálogo publicado na versão ${n.release_version ?? `v${n.version}`}.`
			});
		} catch (t) {
			e.signal.aborted || a({
				tone: "danger",
				text: p(t, "Não foi possível publicar o catálogo.")
			});
		} finally {
			e.signal.aborted || h(!1);
		}
	};
	return g ? /* @__PURE__ */ (0, b.jsxs)(o, {
		id: "catalog-next-title",
		title: "Próxima publicação",
		subtitle: U(t),
		children: [c.length > 0 && /* @__PURE__ */ (0, b.jsx)(A, {
			changes: c,
			labelledBy: "catalog-next-title"
		}), /* @__PURE__ */ (0, b.jsxs)("div", {
			className: "catalog-review",
			children: [
				c.length > 0 && /* @__PURE__ */ (0, b.jsxs)("p", { children: [
					N(u),
					" ",
					"Os contratos vigentes mantêm os módulos e o preço; a nova versão vale para novas contratações e trocas de plano."
				] }),
				d.length > 0 && /* @__PURE__ */ (0, b.jsxs)("p", { children: [
					/* @__PURE__ */ (0, b.jsx)(m, {
						context: e,
						className: "backoffice-link",
						page: "catalog-matrix",
						href: "/backoffice/catalogo",
						search: `?produto=${encodeURIComponent(s.code)}`,
						children: n(d.length, "alerta do Law", "alertas do Law")
					}),
					" para conferir. Não ",
					d.length === 1 ? "impede" : "impedem",
					" a publicação."
				] }),
				l.length > 0 ? /* @__PURE__ */ (0, b.jsxs)("div", {
					className: "fs-alert fs-alert-danger",
					children: [/* @__PURE__ */ (0, b.jsx)("p", { children: "Corrija antes de publicar:" }), /* @__PURE__ */ (0, b.jsx)("ul", { children: l.map(({ message: e, item: t }) => /* @__PURE__ */ (0, b.jsx)("li", { children: t ? `${t}: ${e}` : e }, `${t}:${e}`)) })]
				}) : _ ? /* @__PURE__ */ (0, b.jsxs)("form", {
					className: "catalog-publish",
					onSubmit: (e) => void v(e),
					children: [
						/* @__PURE__ */ (0, b.jsxs)("fieldset", {
							className: "release-choice",
							children: [
								/* @__PURE__ */ (0, b.jsx)("legend", { children: "Tipo de atualização" }),
								/* @__PURE__ */ (0, b.jsxs)("label", { children: [/* @__PURE__ */ (0, b.jsx)("input", {
									type: "radio",
									name: "release_type",
									value: "minor",
									defaultChecked: !0
								}), /* @__PURE__ */ (0, b.jsxs)("span", { children: [/* @__PURE__ */ (0, b.jsx)("strong", { children: "Minor" }), /* @__PURE__ */ (0, b.jsx)("small", { children: "Compatível com o que já é vendido, como um texto ou um preço." })] })] }),
								/* @__PURE__ */ (0, b.jsxs)("label", { children: [/* @__PURE__ */ (0, b.jsx)("input", {
									type: "radio",
									name: "release_type",
									value: "major"
								}), /* @__PURE__ */ (0, b.jsxs)("span", { children: [/* @__PURE__ */ (0, b.jsx)("strong", { children: "Major" }), /* @__PURE__ */ (0, b.jsx)("small", { children: "Muda a oferta, como um plano que entra, sai ou troca de módulos." })] })] })
							]
						}),
						/* @__PURE__ */ (0, b.jsxs)("label", {
							className: "backoffice-field",
							htmlFor: "catalog-reason",
							children: [/* @__PURE__ */ (0, b.jsx)("span", { children: "Motivo" }), /* @__PURE__ */ (0, b.jsx)("textarea", {
								className: "fs-form-control",
								id: "catalog-reason",
								name: "reason",
								rows: 3,
								maxLength: 1e3,
								placeholder: "Aparece no histórico de versões"
							})]
						}),
						/* @__PURE__ */ (0, b.jsx)("button", {
							className: "fs-btn fs-btn-primary",
							type: "submit",
							disabled: f || i,
							children: f ? "Publicando…" : `Publicar ${s.name}`
						})
					]
				}) : /* @__PURE__ */ (0, b.jsx)("p", { children: "O seu perfil consulta o catálogo, mas não publica." })
			]
		})]
	}) : /* @__PURE__ */ (0, b.jsx)(o, {
		id: "catalog-next-title",
		title: "Próxima publicação",
		children: /* @__PURE__ */ (0, b.jsxs)(r, { children: [
			"Nada a publicar: o catálogo está igual à versão ",
			s.release_version ?? s.version,
			"."
		] })
	});
}
var U = ({ product: { sales: e, release_version: t, version: r }, changes: i }) => {
	if (e === "sem_versao") return "Este produto ainda não tem versão publicada: ninguém consegue contratá-lo.";
	let a = i.length ? `${n(i.length, "alteração", "alterações")} desde a versão ${t ?? r}.` : `Mesmo conteúdo da versão ${t ?? r}.`;
	return e === "bloqueadas" ? `${a} Novas contratações ficam bloqueadas até publicar.` : a;
};
function W({ review: { publications: e, publications_total: t }, onCompare: n }) {
	return /* @__PURE__ */ (0, b.jsx)(o, {
		id: "catalog-history-title",
		title: "Versões publicadas",
		subtitle: t > e.length ? `As ${e.length} mais recentes de ${t.toLocaleString("pt-BR")}.` : void 0,
		children: e.length === 0 ? /* @__PURE__ */ (0, b.jsx)(r, { children: "Nenhuma versão publicada." }) : /* @__PURE__ */ (0, b.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			children: /* @__PURE__ */ (0, b.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "catalog-history-title",
				children: [/* @__PURE__ */ (0, b.jsx)("thead", { children: /* @__PURE__ */ (0, b.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, b.jsx)("th", {
						scope: "col",
						children: "Versão"
					}),
					/* @__PURE__ */ (0, b.jsx)("th", {
						scope: "col",
						children: "Data"
					}),
					/* @__PURE__ */ (0, b.jsx)("th", {
						scope: "col",
						children: "Quem publicou"
					}),
					/* @__PURE__ */ (0, b.jsx)("th", {
						scope: "col",
						children: "Motivo"
					}),
					/* @__PURE__ */ (0, b.jsx)("th", {
						className: "backoffice-col--actions",
						scope: "col",
						children: /* @__PURE__ */ (0, b.jsx)("span", {
							className: "fs-u-visually-hidden",
							children: "Ações"
						})
					})
				] }) }), /* @__PURE__ */ (0, b.jsx)("tbody", { children: e.map(({ version: t, release_version: r, published_at: a, published_by: o, reason: s }, c) => {
					let l = r ?? `v${t}`, u = e[c + 1];
					return /* @__PURE__ */ (0, b.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, b.jsx)("th", {
							scope: "row",
							"data-label": "Versão",
							children: l
						}),
						/* @__PURE__ */ (0, b.jsx)("td", {
							"data-label": "Data",
							children: i(a)
						}),
						/* @__PURE__ */ (0, b.jsx)("td", {
							"data-label": "Quem publicou",
							children: o ?? "Não informado"
						}),
						/* @__PURE__ */ (0, b.jsx)("td", {
							"data-label": "Motivo",
							children: s ?? "Não informado"
						}),
						/* @__PURE__ */ (0, b.jsx)("td", {
							className: "backoffice-col--actions",
							"data-label": u && "Ações",
							children: u && /* @__PURE__ */ (0, b.jsxs)("button", {
								className: "backoffice-link",
								type: "button",
								onClick: () => n({
									from: String(u.version),
									to: String(t)
								}),
								children: ["O que mudou", /* @__PURE__ */ (0, b.jsxs)("span", {
									className: "fs-u-visually-hidden",
									children: [" na versão ", l]
								})]
							})
						})
					] }, t);
				}) })]
			})
		})
	});
}
function G({ context: e, review: { product: t, publications: n }, range: i, onRange: s }) {
	let c = `/backoffice/catalog/${encodeURIComponent(t.id)}/compare?${new URLSearchParams({
		from: i.from,
		to: i.to
	})}`, { data: l, error: u, loading: f, retry: p } = d(e, c, "Não foi possível comparar as versões."), m = n.map(({ version: e, release_version: t }) => /* @__PURE__ */ (0, b.jsx)("option", {
		value: e,
		children: t ?? `v${e}`
	}, e));
	return /* @__PURE__ */ (0, b.jsx)(o, {
		id: "catalog-compare-title",
		title: "Comparar versões",
		action: /* @__PURE__ */ (0, b.jsxs)("div", {
			className: "catalog-range",
			children: [/* @__PURE__ */ (0, b.jsxs)("label", {
				className: "backoffice-field",
				htmlFor: "catalog-from",
				children: [/* @__PURE__ */ (0, b.jsx)("span", { children: "De" }), /* @__PURE__ */ (0, b.jsx)("select", {
					className: "fs-form-select",
					id: "catalog-from",
					value: i.from,
					onChange: (e) => s({
						...i,
						from: e.target.value
					}),
					children: m
				})]
			}), /* @__PURE__ */ (0, b.jsxs)("label", {
				className: "backoffice-field",
				htmlFor: "catalog-to",
				children: [/* @__PURE__ */ (0, b.jsx)("span", { children: "Com" }), /* @__PURE__ */ (0, b.jsxs)("select", {
					className: "fs-form-select",
					id: "catalog-to",
					value: i.to,
					onChange: (e) => s({
						...i,
						to: e.target.value
					}),
					children: [/* @__PURE__ */ (0, b.jsx)("option", {
						value: B,
						children: "Rascunho"
					}), m]
				})]
			})]
		}),
		children: u ? /* @__PURE__ */ (0, b.jsx)(a, {
			message: u,
			onRetry: p
		}) : l ? l.changes.length === 0 ? /* @__PURE__ */ (0, b.jsx)(r, { children: "Nenhuma diferença entre as duas." }) : /* @__PURE__ */ (0, b.jsx)("div", {
			"aria-busy": f,
			children: /* @__PURE__ */ (0, b.jsx)(A, {
				changes: l.changes,
				labelledBy: "catalog-compare-title"
			})
		}) : /* @__PURE__ */ (0, b.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Comparando…"
		})
	});
}
// resources/js/backoffice/catalog/index.tsx
function K(e, t) {
	let n = e.querySelector("[data-catalog]");
	if (!n) throw Error("O catálogo não encontrou o seu contêiner.");
	let r = (0, v.createRoot)(n);
	return r.render(t.page === "catalog-publications" ? /* @__PURE__ */ (0, b.jsx)(V, { context: t }) : /* @__PURE__ */ (0, b.jsx)(P, { context: t })), () => r.unmount();
}
export { K as mount };
