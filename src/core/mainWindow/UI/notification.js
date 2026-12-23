/**
 * Notifications « toast » de la fenêtre Game Master.
 *
 * API inchangée : notification(message, tag)
 *   tag : "success" | "error" | "warning" | "info"
 *
 * - durée adaptée au type (une erreur reste plus longtemps qu'un succès)
 * - barre de temps restant, mise en pause au survol
 * - bouton fermer, fermeture au clic sur le toast
 * - un message identique déjà affiché est relancé au lieu d'être dupliqué
 * - au plus MAX_VISIBLE toasts à l'écran : le plus ancien laisse sa place
 */

const container = document.querySelector("#container_notification");

const MAX_VISIBLE = 4;
const EXIT_MS = 220;

const DURATIONS = {
	success: 3800,
	info: 4500,
	warning: 6000,
	error: 7000,
};

const TITLES = {
	success: ["common.successTitle", "Succès"],
	error: ["common.errorTitle", "Erreur"],
	warning: ["common.warningTitle", "Attention"],
	info: ["common.infoTitle", "Information"],
};

const SVG_NS = "http://www.w3.org/2000/svg";
const ICON_PATHS = {
	success: ["M20 6 9 17l-5-5"],
	error: ["M18 6 6 18", "M6 6l12 12"],
	warning: ["M12 9v4", "M12 17h.01", "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"],
	info: ["M12 16v-4", "M12 8h.01", "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z"],
};

const active = new Map(); // message -> toast
let idCounter = 1;

function translate(key, fallback) {
	const value = window.i18n ? window.i18n.t(key) : key;
	return typeof value === "string" && value !== key ? value : fallback;
}

function createIcon(type) {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("fill", "none");
	svg.setAttribute("stroke", "currentColor");
	svg.setAttribute("stroke-width", "2.2");
	svg.setAttribute("stroke-linecap", "round");
	svg.setAttribute("stroke-linejoin", "round");
	svg.setAttribute("aria-hidden", "true");
	for (const d of ICON_PATHS[type]) {
		const path = document.createElementNS(SVG_NS, "path");
		path.setAttribute("d", d);
		svg.appendChild(path);
	}
	return svg;
}

class Toast {
	constructor(message, type) {
		this.message = message;
		this.type = type;
		this.duration = DURATIONS[type];
		this.remaining = this.duration;
		this.timer = null;
		this.startedAt = 0;
		this.closing = false;
		this.el = this.render();
	}

	render() {
		const el = document.createElement("div");
		el.id = `notification-${idCounter++}`;
		el.className = `toast toast--${this.type}`;
		el.setAttribute("role", this.type === "error" ? "alert" : "status");
		el.setAttribute("aria-live", this.type === "error" ? "assertive" : "polite");
		el.style.setProperty("--toast-duration", `${this.duration}ms`);

		const icon = document.createElement("span");
		icon.className = "toast__icon";
		icon.appendChild(createIcon(this.type));

		const body = document.createElement("div");
		body.className = "toast__body";
		const title = document.createElement("strong");
		title.className = "toast__title";
		const [key, fallback] = TITLES[this.type];
		title.textContent = translate(key, fallback);
		const text = document.createElement("p");
		text.className = "toast__text";
		text.textContent = this.message;
		body.append(title, text);

		const close = document.createElement("button");
		close.type = "button";
		close.className = "toast__close";
		close.setAttribute("aria-label", translate("common.close", "Fermer"));
		close.textContent = "×";

		const progress = document.createElement("span");
		progress.className = "toast__progress";

		el.append(icon, body, close, progress);

		el.addEventListener("click", () => this.close());
		el.addEventListener("mouseenter", () => this.pause());
		el.addEventListener("mouseleave", () => this.resume());
		return el;
	}

	show() {
		container.appendChild(this.el);
		// force un reflow pour que la transition d'entrée se joue
		void this.el.offsetWidth;
		this.el.classList.add("is-visible");
		this.resume();
	}

	pause() {
		if (this.closing || !this.timer) return;
		clearTimeout(this.timer);
		this.timer = null;
		this.remaining -= Date.now() - this.startedAt;
		this.el.classList.add("is-paused");
	}

	resume() {
		if (this.closing || this.timer) return;
		this.el.classList.remove("is-paused");
		this.startedAt = Date.now();
		this.timer = setTimeout(() => this.close(), Math.max(0, this.remaining));
	}

	restart() {
		clearTimeout(this.timer);
		this.timer = null;
		this.remaining = this.duration;
		const progress = this.el.querySelector(".toast__progress");
		// relance l'animation de la barre
		progress.style.animation = "none";
		void progress.offsetWidth;
		progress.style.animation = "";
		this.el.classList.remove("toast--bump");
		void this.el.offsetWidth;
		this.el.classList.add("toast--bump");
		this.resume();
	}

	close() {
		if (this.closing) return;
		this.closing = true;
		clearTimeout(this.timer);
		active.delete(this.message);
		this.el.classList.remove("is-visible");
		this.el.classList.add("is-leaving");
		setTimeout(() => this.el.remove(), EXIT_MS);
	}
}

export function notification(message, tag = "info") {
	if (!container || !message) return;
	const type = DURATIONS[tag] ? tag : "info";

	const existing = active.get(message);
	if (existing) {
		existing.restart();
		return;
	}

	// limite le nombre de toasts visibles
	if (active.size >= MAX_VISIBLE) {
		active.values().next().value.close();
	}

	const toast = new Toast(message, type);
	active.set(message, toast);
	toast.show();
}
