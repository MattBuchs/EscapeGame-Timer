/**
 * Indices programmés : logique pure (sans Electron), testée dans test/.
 *
 * Un indice programmé se déclenche une seule fois par partie, quand le chrono
 * tourne et que sa condition est remplie :
 *   - trigger "elapsed"   : après N minutes de jeu effectif (pauses exclues)
 *   - trigger "remaining" : quand il reste N minutes ou moins au chrono
 *     (un « −5 min » qui fait passer le seuil le déclenche aussi)
 *
 * mode "auto"    : envoyé directement aux joueurs
 * mode "propose" : le Game Master reçoit une proposition (Envoyer / Ignorer)
 */

const MAX_ITEMS = 50;
const MAX_TEXT = 230;
const MAX_MINUTES = 24 * 60;

let counter = 0;
function newId() {
	counter = (counter + 1) % 1e6;
	return `sch_${Date.now().toString(36)}${counter.toString(36)}`;
}

/** Nettoie une liste venant du disque ou du renderer ; ignore les entrées invalides. */
function normalizeSchedule(list) {
	if (!Array.isArray(list)) return [];
	const seen = new Set();
	const out = [];
	for (const raw of list) {
		if (!raw || typeof raw !== "object") continue;
		const text = String(raw.text ?? "")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, MAX_TEXT);
		const minutes = Math.round(Number(raw.minutes));
		if (!text || !Number.isFinite(minutes) || minutes < 0 || minutes > MAX_MINUTES) continue;

		let id = typeof raw.id === "string" && raw.id ? raw.id.slice(0, 40) : newId();
		if (seen.has(id)) id = newId();
		seen.add(id);

		out.push({
			id,
			trigger: raw.trigger === "remaining" ? "remaining" : "elapsed",
			minutes,
			text,
			sound: raw.sound !== false,
			countAsHint: raw.countAsHint !== false,
			mode: raw.mode === "propose" ? "propose" : "auto",
		});
		if (out.length >= MAX_ITEMS) break;
	}
	return sortSchedule(out);
}

/**
 * Seuil exprimé en « temps de jeu écoulé » pour pouvoir trier les deux types
 * ensemble (durée de la salle nécessaire pour les "remaining").
 */
function orderKey(item, durationMinutes) {
	return item.trigger === "elapsed" ? item.minutes : Math.max(0, (durationMinutes || 0) - item.minutes);
}

function sortSchedule(list, durationMinutes = 0) {
	return [...list].sort((a, b) => orderKey(a, durationMinutes) - orderKey(b, durationMinutes));
}

/** La condition de l'élément est-elle remplie pour cet état du timer ? */
function isDue(item, state) {
	if (!state || state.status !== "running") return false;
	const threshold = item.minutes * 60000;
	if (item.trigger === "remaining") return state.remainingMs <= threshold;
	return state.elapsedMs >= threshold;
}

/**
 * Éléments à déclencher maintenant.
 * @param {Array} schedule liste normalisée
 * @param {object} fired   id -> statut déjà attribué (sent / skipped / pending)
 * @param {object} state   snapshot du TimerEngine
 */
function dueItems(schedule, fired, state) {
	return schedule.filter((item) => !fired[item.id] && isDue(item, state));
}

module.exports = { normalizeSchedule, sortSchedule, isDue, dueItems, MAX_ITEMS, MAX_TEXT };
