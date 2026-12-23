/**
 * Traduction avec texte de secours : renvoie la traduction de la clé si elle
 * existe, sinon le texte fourni (en français). Les paramètres remplacent
 * {nom} ou {{nom}} dans les deux cas.
 */
export function tr(key, fallback, params) {
	const fill = (text) =>
		params ? String(text).replace(/\{\{?(\w+)\}?\}/g, (m, k) => (params[k] !== undefined ? params[k] : m)) : text;
	if (!window.i18n || typeof window.i18n.t !== "function") return fill(fallback);
	const value = window.i18n.t(key, params);
	return typeof value === "string" && value !== key ? value : fill(fallback);
}
