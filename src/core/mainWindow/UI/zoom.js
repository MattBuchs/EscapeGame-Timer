/**
 * Zoom de l'interface Game Master (confort de lecture).
 *
 * - boutons − / % / + en bas de la barre latérale (clic sur % = 100 %)
 * - section « Taille de l'affichage » dans les Paramètres
 * - raccourcis Ctrl + / Ctrl − / Ctrl 0 (transmis par le processus principal)
 *   et Ctrl + molette
 * - niveau mémorisé dans les réglages (clé uiZoom)
 *
 * Seule la fenêtre Game Master est concernée : l'écran joueurs garde sa taille.
 */

const STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6];
const SETTINGS_KEY = "uiZoom";

const zoomApi = window.electron?.zoom;
const { ipcRenderer } = window.electron;

let current = 1;
const listeners = new Set();

function t(key, fallback) {
	const value = window.i18n ? window.i18n.t(key) : key;
	return typeof value === "string" && value !== key ? value : fallback;
}

const percent = (f) => `${Math.round(f * 100)} %`;

function nearestIndex(factor) {
	let best = 0;
	STEPS.forEach((s, i) => {
		if (Math.abs(s - factor) < Math.abs(STEPS[best] - factor)) best = i;
	});
	return best;
}

function setZoom(factor, { save = true } = {}) {
	if (!zoomApi) return;
	current = zoomApi.set(factor);
	if (save && window.settingsManager) {
		window.settingsManager.set(SETTINGS_KEY, current);
	}
	listeners.forEach((fn) => fn(current));
}

function step(direction) {
	if (direction === 0) return setZoom(1);
	const index = nearestIndex(current) + direction;
	setZoom(STEPS[Math.min(STEPS.length - 1, Math.max(0, index))]);
}

// --- Contrôle compact dans la barre latérale ---

function createSidebarControl() {
	const app = document.querySelector("#app");
	if (!app || document.querySelector("#zoom-control")) return;

	const wrap = document.createElement("div");
	wrap.id = "zoom-control";
	wrap.className = "zoom-control";
	wrap.setAttribute("role", "group");

	const minus = document.createElement("button");
	minus.type = "button";
	minus.className = "zoom-control__btn";
	minus.textContent = "A−";

	const value = document.createElement("button");
	value.type = "button";
	value.className = "zoom-control__value";

	const plus = document.createElement("button");
	plus.type = "button";
	plus.className = "zoom-control__btn zoom-control__btn--big";
	plus.textContent = "A+";

	minus.addEventListener("click", () => step(-1));
	plus.addEventListener("click", () => step(1));
	value.addEventListener("click", () => setZoom(1));

	wrap.append(minus, value, plus);
	app.appendChild(wrap);

	const refresh = (f) => {
		value.textContent = percent(f);
		minus.disabled = f <= STEPS[0] + 0.001;
		plus.disabled = f >= STEPS[STEPS.length - 1] - 0.001;
		minus.title = t("header.zoomOut", "Réduire l'affichage (Ctrl −)");
		plus.title = t("header.zoomIn", "Agrandir l'affichage (Ctrl +)");
		value.title = t("header.zoomReset", "Taille normale (Ctrl 0)");
		wrap.setAttribute("aria-label", t("settings.displaySize", "Taille de l'affichage"));
	};
	listeners.add(refresh);
	refresh(current);
}

// --- Section dans les Paramètres ---

function createSettingsSection() {
	const settings = document.querySelector(".settingsRooms");
	if (!settings || document.querySelector("#zoom-settings")) return;

	const section = document.createElement("section");
	section.id = "zoom-settings";
	section.className = "settingsRooms__section";

	const title = document.createElement("h3");
	title.setAttribute("data-i18n", "settings.displaySize");
	title.textContent = t("settings.displaySize", "Taille de l'affichage");

	const hint = document.createElement("p");
	hint.className = "zoom-settings__hint";
	hint.setAttribute("data-i18n", "settings.displaySizeHint");
	hint.textContent = t(
		"settings.displaySizeHint",
		"Agrandit tout le texte de cette fenêtre pour une lecture plus confortable. L'écran joueurs n'est pas modifié. Raccourcis : Ctrl + / Ctrl − / Ctrl 0.",
	);

	const options = document.createElement("div");
	options.className = "zoom-settings__options";
	const buttons = STEPS.map((s) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "zoom-settings__option";
		b.textContent = percent(s);
		b.style.setProperty("--sample", `${Math.round(13 * s)}px`);
		b.addEventListener("click", () => setZoom(s));
		options.appendChild(b);
		return b;
	});

	section.append(title, hint, options);

	// Juste après la section des thèmes
	const themeSection = settings.querySelector("#themeGrid")?.closest("section");
	if (themeSection) themeSection.after(section);
	else settings.appendChild(section);

	const refresh = (f) => {
		buttons.forEach((b, i) => {
			const active = Math.abs(STEPS[i] - f) < 0.001;
			b.classList.toggle("is-active", active);
			b.setAttribute("aria-pressed", String(active));
		});
	};
	listeners.add(refresh);
	refresh(current);
}

export function initZoom() {
	if (!zoomApi) return;

	const saved = Number(window.settingsManager?.get(SETTINGS_KEY));
	setZoom(saved > 0 ? saved : 1, { save: false });

	createSidebarControl();
	createSettingsSection();
	// La page Paramètres est chargée de façon asynchrone : on réessaie
	if (!document.querySelector("#zoom-settings")) {
		const observer = new MutationObserver(() => {
			if (document.querySelector(".settingsRooms")) {
				createSettingsSection();
				observer.disconnect();
			}
		});
		observer.observe(document.body, { childList: true, subtree: true });
	}

	ipcRenderer.on("ui-zoom-step", (_, direction) => step(direction));

	// Ctrl + molette
	document.addEventListener(
		"wheel",
		(e) => {
			if (!e.ctrlKey) return;
			e.preventDefault();
			step(e.deltaY < 0 ? 1 : -1);
		},
		{ passive: false },
	);

	if (window.i18n && typeof window.i18n.addObserver === "function") {
		window.i18n.addObserver(() => listeners.forEach((fn) => fn(current)));
	}
}
