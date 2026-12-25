import { _ as e, a as t, b as n, c as r, f as i, h as a, i as o, l as s, m as c, n as l, o as u, r as d, s as f, t as p, u as m, v as h, x as g, y as _ } from "./react-shared-ARggOLlB.js";
// resources/js/backoffice/catalog/parts.tsx
var v = n(), y = g(), b = i(), x = {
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
	let [t, n] = (0, y.useState)(() => new URLSearchParams(location.search).get("produto")), r = l(e, `/backoffice/catalog/review${t ? `?product=${encodeURIComponent(t)}` : ""}`, "Não foi possível carregar o catálogo."), i = (e) => {
		O({ produto: e }), n(e);
	};
	return {
		...r,
		choose: i
	};
}
var O = (e) => history.replaceState(history.state, "", `${location.pathname}?${new URLSearchParams(e)}`);
function k({ context: e, title: t, description: n, review: r, onProduct: i, children: a }) {
	return /* @__PURE__ */ (0, b.jsxs)(o, {
		context: e,
		area: "Catálogo",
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
					children: /* @__PURE__ */ (0, b.jsx)(m, {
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
function M({ field: e, from: t, to: n, added: r = [], removed: i = [] }) {
	if (T[e]) return T[e];
	if (E[e]) return E[e][+!n];
	let a = w[e] ?? _(e);
	if (t === void 0) {
		let t = e === "capabilities" || e === "segments", n = (e) => (t ? e.map(_) : e).join(", ");
		return `${a}: ${[r.length && `entra ${n(r)}`, i.length && `sai ${n(i)}`].filter(Boolean).join("; ")}`;
	}
	let o = (t) => e === "monthly_amount" ? h(Number(t)) : e === "segment" ? _(String(t)) : `“${t}”`;
	return `${a}: de ${o(t)} para ${o(n)}`;
}
var N = ({ companies: e, law_units: t }) => {
	if (!e) return "Nenhuma empresa tem contrato com o que muda.";
	let n = t ? `, e ${c(t, "unidade do Law está ligada", "unidades do Law estão ligadas")} a ${e === 1 ? "ela" : "elas"}` : "";
	return `${c(e, "empresa tem", "empresas têm")} contrato com o que muda${n}.`;
};
// resources/js/backoffice/catalog/matrix.tsx
function P({ context: e }) {
	let { data: n, error: i, loading: a, retry: o, choose: c } = D(e), l = n ? `?produto=${encodeURIComponent(n.product.code)}` : "", d = n?.product.version;
	return /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [/* @__PURE__ */ (0, b.jsxs)(k, {
		context: e,
		title: "Módulos por plano",
		description: "O que cada plano vende e o que ele libera no produto.",
		review: n,
		onProduct: c,
		children: [d && /* @__PURE__ */ (0, b.jsx)(r, {
			context: e,
			className: "fs-btn fs-btn-outline-primary",
			page: "catalog-publications",
			href: "/backoffice/publicacoes",
			search: `${l}&de=${d}&para=rascunho`,
			children: "Comparar versões"
		}), /* @__PURE__ */ (0, b.jsx)(r, {
			context: e,
			className: "fs-btn fs-btn-primary",
			page: "catalog-publications",
			href: "/backoffice/publicacoes",
			search: l,
			children: "Revisar e publicar"
		})]
	}), i ? /* @__PURE__ */ (0, b.jsx)(u, {
		message: i,
		onRetry: o
	}) : n ? /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [
		/* @__PURE__ */ (0, b.jsx)(I, { review: n }),
		/* @__PURE__ */ (0, b.jsx)(L, { review: n }),
		/* @__PURE__ */ (0, b.jsx)(s, {
			id: "catalog-matrix-title",
			title: `${n.product.name}: módulos por plano`,
			subtitle: "Como está no rascunho, com o que ainda não foi publicado.",
			children: n.modules.length === 0 ? /* @__PURE__ */ (0, b.jsx)(t, { children: "Nenhum módulo cadastrado neste produto." }) : /* @__PURE__ */ (0, b.jsx)(R, {
				review: n,
				loading: a
			})
		}),
		n.law_alerts.length > 0 && /* @__PURE__ */ (0, b.jsx)(s, {
			id: "catalog-law-title",
			title: "Conferência com o Law",
			subtitle: "Não impede a publicação, mas a unidade não recebe o que o plano promete.",
			children: /* @__PURE__ */ (0, b.jsx)("ul", {
				className: "catalog-alerts",
				children: F(n.law_alerts)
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
function I({ review: { product: e, changes: t, impact: n } }) {
	let r = {
		abertas: null,
		bloqueadas: "Enquanto a nova versão não for publicada, novas contratações ficam bloqueadas.",
		sem_versao: "Este produto ainda não tem versão publicada: ninguém consegue contratá-lo.",
		produto_inativo: "O produto está pausado: ninguém consegue contratá-lo."
	}[e.sales];
	return !r && t.length === 0 ? null : /* @__PURE__ */ (0, b.jsx)("div", {
		className: "fs-alert fs-alert-warning catalog-notice",
		children: /* @__PURE__ */ (0, b.jsxs)("p", { children: [
			t.length > 0 && /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [
				/* @__PURE__ */ (0, b.jsxs)("strong", { children: [
					"Rascunho com ",
					c(t.length, "alteração", "alterações"),
					"."
				] }),
				" ",
				N(n),
				" "
			] }),
			r,
			t.length > 0 && " Os contratos vigentes mantêm os módulos e o preço; a nova versão vale para novas contratações e trocas de plano."
		] })
	});
}
function L({ review: { product: e, changes: t, impact: n, law_alerts: r, modules: i } }) {
	return /* @__PURE__ */ (0, b.jsxs)("dl", {
		className: "backoffice-metrics",
		children: [
			/* @__PURE__ */ (0, b.jsx)(f, {
				label: "Versão publicada",
				value: e.release_version ?? (e.version ? `v${e.version}` : "Nenhuma"),
				note: e.published_at ? `em ${a(e.published_at)}` : "ainda não publicada"
			}),
			/* @__PURE__ */ (0, b.jsx)(f, {
				label: "Alterações no rascunho",
				value: t.length.toLocaleString("pt-BR"),
				note: n.price_changes ? `${c(n.price_changes, "plano muda", "planos mudam")} de preço` : "nenhum plano muda de preço"
			}),
			/* @__PURE__ */ (0, b.jsx)(f, {
				label: "Empresas afetadas",
				value: n.companies.toLocaleString("pt-BR"),
				note: i.some(({ law: e }) => e) ? c(n.law_units, "unidade do Law", "unidades do Law") : "com contrato do que muda"
			}),
			i.some(({ law: e }) => e) && /* @__PURE__ */ (0, b.jsx)(f, {
				label: "Alertas do Law",
				value: r.length.toLocaleString("pt-BR"),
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
					children: [/* @__PURE__ */ (0, b.jsx)("span", { children: e.name }), /* @__PURE__ */ (0, b.jsx)("small", { children: e.status === "ativo" ? h(e.monthly_amount) : "Pausado" })]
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
					children: /* @__PURE__ */ (0, b.jsx)(m, {
						value: t.situation,
						labels: S
					})
				})
			] }, t.id)) })]
		})
	});
}
function z({ law: e }) {
	return e.status === "sem_correspondencia" ? /* @__PURE__ */ (0, b.jsx)(m, {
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
	let { data: t, error: n, loading: r, retry: i, choose: a } = D(e), [o, s] = (0, y.useState)(null), [c, l] = (0, y.useState)(() => {
		let e = new URLSearchParams(location.search), [t, n] = [e.get("de"), e.get("para")];
		return t && n ? {
			from: t,
			to: n
		} : null;
	}), f = (e) => {
		s(null), l(null), a(e);
	}, p = (0, y.useRef)(!1);
	(0, y.useEffect)(() => {
		p.current && document.getElementById("catalog-compare-title")?.focus(), p.current = !1;
	}, [c]);
	let m = (e) => {
		t && O({
			produto: t.product.code,
			de: e.from,
			para: e.to
		}), l(e);
	};
	return /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [
		/* @__PURE__ */ (0, b.jsx)(k, {
			context: e,
			title: "Publicações",
			description: "O que muda na próxima versão, quem é afetado e o que as anteriores mudaram.",
			review: t,
			onProduct: f
		}),
		o && /* @__PURE__ */ (0, b.jsx)(d, { ...o }),
		n ? /* @__PURE__ */ (0, b.jsx)(u, {
			message: n,
			onRetry: i
		}) : t ? /* @__PURE__ */ (0, b.jsxs)(b.Fragment, { children: [
			/* @__PURE__ */ (0, b.jsx)(H, {
				context: e,
				review: t,
				loading: r,
				onResult: (e) => {
					s(e), i(), document.getElementById("catalog-next-title")?.focus();
				}
			}, t.product.id),
			c && t.product.version && /* @__PURE__ */ (0, b.jsx)(G, {
				context: e,
				review: t,
				range: c,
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
function H({ context: e, review: n, loading: i, onResult: a }) {
	let { product: o, changes: l, blockers: u, impact: d, law_alerts: f } = n, [m, h] = (0, y.useState)(!1), g = l.length > 0 || o.sales !== "abertas", _ = e.permissions.has("platform.catalog.publish"), v = async (t) => {
		if (t.preventDefault(), m) return;
		let r = new FormData(t.currentTarget);
		h(!0);
		try {
			let t = await e.api.request(`/backoffice/catalog/${encodeURIComponent(o.id)}/publish`, {
				method: "POST",
				body: {
					fingerprint: n.fingerprint,
					release_type: r.get("release_type"),
					reason: String(r.get("reason") ?? "").trim()
				}
			});
			e.signal.aborted || a({
				tone: "success",
				text: `Catálogo publicado na versão ${t.release_version ?? `v${t.version}`}.`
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
	return g ? /* @__PURE__ */ (0, b.jsxs)(s, {
		id: "catalog-next-title",
		title: "Próxima publicação",
		subtitle: U(n),
		children: [l.length > 0 && /* @__PURE__ */ (0, b.jsx)(A, {
			changes: l,
			labelledBy: "catalog-next-title"
		}), /* @__PURE__ */ (0, b.jsxs)("div", {
			className: "catalog-review",
			children: [
				l.length > 0 && /* @__PURE__ */ (0, b.jsxs)("p", { children: [
					N(d),
					" ",
					"Os contratos vigentes mantêm os módulos e o preço; a nova versão vale para novas contratações e trocas de plano."
				] }),
				f.length > 0 && /* @__PURE__ */ (0, b.jsxs)("p", { children: [
					/* @__PURE__ */ (0, b.jsx)(r, {
						context: e,
						className: "backoffice-link",
						page: "catalog-matrix",
						href: "/backoffice/catalogo",
						search: `?produto=${encodeURIComponent(o.code)}`,
						children: c(f.length, "alerta do Law", "alertas do Law")
					}),
					" para conferir. Não ",
					f.length === 1 ? "impede" : "impedem",
					" a publicação."
				] }),
				u.length > 0 ? /* @__PURE__ */ (0, b.jsxs)("div", {
					className: "fs-alert fs-alert-danger",
					children: [/* @__PURE__ */ (0, b.jsx)("p", { children: "Corrija antes de publicar:" }), /* @__PURE__ */ (0, b.jsx)("ul", { children: u.map(({ message: e, item: t }) => /* @__PURE__ */ (0, b.jsx)("li", { children: t ? `${t}: ${e}` : e }, `${t}:${e}`)) })]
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
							disabled: m || i,
							children: m ? "Publicando…" : `Publicar ${o.name}`
						})
					]
				}) : /* @__PURE__ */ (0, b.jsx)("p", { children: "O seu perfil consulta o catálogo, mas não publica." })
			]
		})]
	}) : /* @__PURE__ */ (0, b.jsx)(s, {
		id: "catalog-next-title",
		title: "Próxima publicação",
		children: /* @__PURE__ */ (0, b.jsxs)(t, { children: [
			"Nada a publicar: o catálogo está igual à versão ",
			o.release_version ?? o.version,
			"."
		] })
	});
}
var U = ({ product: { sales: e, release_version: t, version: n }, changes: r }) => {
	if (e === "sem_versao") return "Este produto ainda não tem versão publicada: ninguém consegue contratá-lo.";
	let i = r.length ? `${c(r.length, "alteração", "alterações")} desde a versão ${t ?? n}.` : `Mesmo conteúdo da versão ${t ?? n}.`;
	return e === "bloqueadas" ? `${i} Novas contratações ficam bloqueadas até publicar.` : i;
};
function W({ review: { publications: n, publications_total: r }, onCompare: i }) {
	return /* @__PURE__ */ (0, b.jsx)(s, {
		id: "catalog-history-title",
		title: "Versões publicadas",
		subtitle: r > n.length ? `As ${n.length} mais recentes de ${r.toLocaleString("pt-BR")}.` : void 0,
		children: n.length === 0 ? /* @__PURE__ */ (0, b.jsx)(t, { children: "Nenhuma versão publicada." }) : /* @__PURE__ */ (0, b.jsx)("div", {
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
				] }) }), /* @__PURE__ */ (0, b.jsx)("tbody", { children: n.map(({ version: t, release_version: r, published_at: a, published_by: o, reason: s }, c) => {
					let l = r ?? `v${t}`, u = n[c + 1];
					return /* @__PURE__ */ (0, b.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, b.jsx)("th", {
							scope: "row",
							"data-label": "Versão",
							children: l
						}),
						/* @__PURE__ */ (0, b.jsx)("td", {
							"data-label": "Data",
							children: e(a)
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
								onClick: () => i({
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
function G({ context: e, review: { product: n, publications: r }, range: i, onRange: a }) {
	let o = `/backoffice/catalog/${encodeURIComponent(n.id)}/compare?${new URLSearchParams({
		from: i.from,
		to: i.to
	})}`, { data: c, error: d, loading: f, retry: p } = l(e, o, "Não foi possível comparar as versões."), m = r.map(({ version: e, release_version: t }) => /* @__PURE__ */ (0, b.jsx)("option", {
		value: e,
		children: t ?? `v${e}`
	}, e));
	return /* @__PURE__ */ (0, b.jsx)(s, {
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
					onChange: (e) => a({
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
					onChange: (e) => a({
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
		children: d ? /* @__PURE__ */ (0, b.jsx)(u, {
			message: d,
			onRetry: p
		}) : c ? c.changes.length === 0 ? /* @__PURE__ */ (0, b.jsx)(t, { children: "Nenhuma diferença entre as duas." }) : /* @__PURE__ */ (0, b.jsx)("div", {
			"aria-busy": f,
			children: /* @__PURE__ */ (0, b.jsx)(A, {
				changes: c.changes,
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
