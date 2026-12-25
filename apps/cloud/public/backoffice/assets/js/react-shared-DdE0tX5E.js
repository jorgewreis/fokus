import { p as e, w as t } from "./react-shared-BWFN48VQ.js";
// resources/js/backoffice/shared/pagination.tsx
var n = t(), r = e();
function i({ label: e, meta: t, loading: i, onPage: a }) {
	let o = (0, n.useRef)(null), s = (0, n.useRef)(!1);
	return (0, n.useEffect)(() => {
		!i && s.current && (s.current = !1, o.current?.querySelector("[aria-current=\"page\"]")?.focus());
	}, [i]), t.last_page <= 1 ? null : /* @__PURE__ */ (0, r.jsx)("nav", {
		ref: o,
		"aria-label": e,
		onClick: (e) => {
			let t = e.target.closest("[data-list-page]");
			t && !i && (s.current = !0, a(Number(t.dataset.listPage)));
		},
		dangerouslySetInnerHTML: { __html: window.BackofficePagination.compact({
			attribute: "data-list-page",
			current: t.current_page,
			last: t.last_page
		}) }
	});
}
export { i as t };
