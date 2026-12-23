/**
 * Formatage commun du temps pour les deux fenêtres.
 * isPreferenceTimer = true  -> "1h : 05m : 09s"
 * isPreferenceTimer = false -> "1 : 05 : 09"
 */

const pad = (n) => String(n).padStart(2, "0");

export function formatDuration(totalSeconds, isPreferenceTimer, sign = "") {
	const s = Math.max(0, Math.floor(totalSeconds));
	const hours = Math.floor(s / 3600);
	const minutes = Math.floor((s % 3600) / 60);
	const seconds = s % 60;
	const u = isPreferenceTimer
		? { h: "h", m: "m", s: "s" }
		: { h: "", m: "", s: "" };

	const parts = [];
	if (hours > 0) parts.push(`${hours}${u.h}`);
	parts.push(`${pad(minutes)}${u.m}`);
	parts.push(`${pad(seconds)}${u.s}`);

	return `${sign}${parts.join(" : ")}`;
}

/**
 * Texte principal du chrono à partir d'un état TimerEngine.
 * Compte à rebours arrondi à la seconde supérieure (affiche 60:00 au départ
 * et 00:00 pile à la fin), puis temps dépassé précédé de "+".
 */
export function formatTimerState(state) {
	if (!state) return "";
	if (state.remainingMs > 0 || !state.isOvertime) {
		return formatDuration(
			Math.ceil(Math.max(0, state.remainingMs) / 1000),
			state.isPreferenceTimer,
		);
	}
	return formatDuration(
		Math.floor(-state.remainingMs / 1000),
		state.isPreferenceTimer,
		"+",
	);
}

/** Niveau d'urgence pour la mise en forme (classes CSS). */
export function getUrgencyLevel(state) {
	if (!state) return "normal";
	if (state.isOvertime) return "overtime";
	if (state.status === "idle") return "normal";
	// Basé sur les secondes affichées : "critique" dès 00:59, "alerte" dès 04:59
	const shownSeconds = Math.ceil(state.remainingMs / 1000);
	if (shownSeconds < 60) return "critical";
	if (shownSeconds < 5 * 60) return "warning";
	return "normal";
}

/** Fraction de temps restante (0 -> 1), pour la barre de progression. */
export function getRemainingRatio(state) {
	if (!state || state.durationMs <= 0) return 0;
	return Math.min(1, Math.max(0, state.remainingMs / state.durationMs));
}

/**
 * « Temps passé dans la salle » tel que les joueurs doivent le voir :
 * le complément exact du chrono affiché côté Game Master, par rapport à la
 * durée prévue de la salle. Les ajustements (−5 min, +1 min…) sont donc pris
 * en compte : retirer 5 min ajoute 5 min au temps passé, et inversement.
 * En dépassement : durée prévue + temps dépassé.
 */
export function getGameElapsedSeconds(state) {
	if (!state) return 0;
	const initialSeconds = Math.round((state.initialDurationMs || 0) / 1000);
	if (state.isOvertime && state.remainingMs <= 0) {
		return initialSeconds + Math.floor(-state.remainingMs / 1000);
	}
	const shownRemaining = Math.ceil(Math.max(0, state.remainingMs) / 1000);
	return Math.max(0, initialSeconds - shownRemaining);
}
