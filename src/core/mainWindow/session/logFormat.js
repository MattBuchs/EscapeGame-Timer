/**
 * Mise en forme du journal de partie (cockpit et page Classement).
 */
import { formatDuration } from "../../timeFormat.js";

export const tr = (key, fallback, params) => {
	if (!window.i18n) return fallback;
	const value = window.i18n.t(key, params);
	if (value !== key) return value;
	return params
		? fallback.replace(/\{\{?(\w+)\}?\}/g, (_, k) => params[k] ?? "")
		: fallback;
};

const EVENT_TEXTS = {
	start: ["session.ev.start", "Lancement de la partie"],
	pause: ["session.ev.pause", "Pause"],
	resume: ["session.ev.resume", "Reprise"],
	adjust: ["session.ev.adjust", "Temps ajusté : {delta}"],
	hint: ["session.ev.hint", "Indice n°{count} : {text}"],
	hintScheduled: ["session.ev.hintScheduled", "Indice programmé n°{count} : {text}"],
	messageScheduled: ["session.ev.messageScheduled", "Message programmé : {text}"],
	scheduledSkipped: ["session.ev.scheduledSkipped", "Indice programmé ignoré : {text}"],
	hintCorrection: ["session.ev.hintCorrection", "Compteur d'indices corrigé : {count}"],
	message: ["session.ev.message", "Message : {text}"],
	timeUp: ["session.ev.timeUp", "Temps écoulé"],
	victory: ["session.ev.victory", "Victoire"],
	defeat: ["session.ev.defeat", "Défaite"],
	endCancelled: ["session.ev.endCancelled", "Fin de partie annulée"],
	recovered: ["session.ev.recovered", "Partie reprise après une interruption de {downtime}"],
	saved: ["session.ev.saved", "Temps sauvegardé"],
};

/** Catégorie visuelle d'un évènement (couleur de la pastille). */
export function eventKind(type) {
	if (type === "hint" || type === "hintCorrection" || type === "message") return "hint";
	if (type === "scheduledSkipped") return "neutral";
	if (type === "adjust") return "adjust";
	if (type === "victory" || type === "saved") return "ok";
	if (type === "defeat" || type === "timeUp") return "danger";
	if (type === "recovered" || type === "endCancelled") return "warn";
	return "neutral";
}

export function minutesLabel(deltaMs) {
	const minutes = Math.round((Number(deltaMs) || 0) / 60000);
	return `${minutes > 0 ? "+" : "−"}${Math.abs(minutes)} min`;
}

export function eventText(event) {
	const type =
		event.scheduled && (event.type === "hint" || event.type === "message") ? `${event.type}Scheduled` : event.type;
	const [key, fallback] = EVENT_TEXTS[type] || [null, event.type];
	const params = {
		count: event.count ?? "",
		text: event.text ?? "",
		delta: minutesLabel(event.deltaMs),
		downtime: formatDuration(Math.round((Number(event.downtimeMs) || 0) / 1000), false),
	};
	return key ? tr(key, fallback, params) : fallback;
}

/** Valeur du chrono au moment de l'évènement (ce que voyait le Game Master). */
export function eventClock(event, isPreferenceTimer = false) {
	const ms = Number(event.remainingMs) || 0;
	if (event.isOvertime || ms < 0) {
		return formatDuration(Math.floor(Math.abs(ms) / 1000), isPreferenceTimer, "+");
	}
	return formatDuration(Math.ceil(ms / 1000), isPreferenceTimer);
}

export function wallClock(timestamp) {
	const d = new Date(timestamp);
	const p = (n) => String(n).padStart(2, "0");
	return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Construit la liste <li> du journal, la plus récente en haut. */
export function renderLogList(listEl, events, { newestFirst = true, isPreferenceTimer = false } = {}) {
	listEl.textContent = "";
	const items = newestFirst ? [...events].reverse() : events;
	const fragment = document.createDocumentFragment();
	items.forEach((event) => {
		const li = document.createElement("li");
		li.className = `log-item log-item--${eventKind(event.type)}`;

		const time = document.createElement("span");
		time.className = "log-item__time";
		time.textContent = wallClock(event.at);

		const clock = document.createElement("span");
		clock.className = "log-item__clock";
		clock.textContent = eventClock(event, isPreferenceTimer);

		const text = document.createElement("span");
		text.className = "log-item__text";
		text.textContent = eventText(event);

		li.append(time, clock, text);
		fragment.appendChild(li);
	});
	listEl.appendChild(fragment);
}
