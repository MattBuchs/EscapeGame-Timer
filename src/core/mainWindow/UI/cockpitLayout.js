/**
 * Personnalisation de l'écran de pilotage : chaque Game Master peut cacher les
 * blocs qu'il n'utilise pas (nom d'équipe, sons, journal…).
 *
 * - bouton « Personnaliser » dans l'en-tête du pilotage (menu rapide)
 * - section « Écran de pilotage » dans les Paramètres (même liste)
 * - choix mémorisé dans les réglages (clé cockpitHidden : liste des blocs cachés)
 *
 * Le chrono, les boutons Commencer / Pause et l'envoi de messages restent
 * toujours visibles.
 */
import { tr } from "../../translate.js";

const SETTINGS_KEY = "cockpitHidden";

// Ordre = ordre d'affichage dans l'écran de pilotage
const ITEMS = [
	{ key: "team", label: ["cockpit.items.team", "Nom de l'équipe"] },
	{ key: "moveScreen", label: ["cockpit.items.moveScreen", "Bouton « Changer d'écran »"] },
	{ key: "progress", label: ["cockpit.items.progress", "Barre de progression du chrono"] },
	{ key: "adjust", label: ["cockpit.items.adjust", "Ajustement du temps (−5 / +1 min…)"] },
	{
		key: "endActions",
		label: ["cockpit.items.endActions", "Fin de partie (Victoire / Défaite)"],
		hint: ["cockpit.items.endActionsHint", "Nécessaire pour enregistrer un temps dans le classement."],
	},
	{ key: "phraseTools", label: ["cockpit.items.phraseTools", "Recherche et filtres de phrases"] },
	{
		key: "hints",
		label: ["cockpit.items.hints", "Compteur d'indices"],
		hint: ["cockpit.items.hintsHint", "Caché : les messages ne comptent plus comme indices."],
	},
	{ key: "scheduled", label: ["cockpit.items.scheduled", "Liste des indices programmés"] },
	{ key: "sounds", label: ["cockpit.items.sounds", "Sons"] },
	{ key: "log", label: ["cockpit.items.log", "Journal de partie"] },
];
const KEYS = new Set(ITEMS.map((i) => i.key));

let hidden = new Set();
const listeners = new Set();
/** Texte traduit, retraduit automatiquement si la langue change. */
function setText(el, key, fallback) {
	el.textContent = tr(key, fallback);
	el.setAttribute("data-i18n", key);
	return el;
}

function cockpit() {
	return document.querySelector("#container-room_timer");
}

export function isHidden(key) {
	return hidden.has(key);
}

function load() {
	const saved = window.settingsManager?.get(SETTINGS_KEY);
	hidden = new Set(Array.isArray(saved) ? saved.filter((k) => KEYS.has(k)) : []);
}

function save() {
	window.settingsManager?.set(SETTINGS_KEY, [...hidden]);
}

/** Colonne de droite vide (indices, programmés et sons cachés) : le bloc messages prend toute la largeur. */
function updateSide() {
	const root = cockpit();
	const side = root?.querySelector(".cockpit__side");
	if (!side) return;
	const anyVisible = [...side.children].some((el) => getComputedStyle(el).display !== "none");
	root.classList.toggle("cockpit--no-side", !anyVisible);
}

function apply() {
	const root = cockpit();
	if (root) {
		ITEMS.forEach(({ key }) => root.classList.toggle(`hide-${key}`, hidden.has(key)));
		updateSide();
	}

	// Compteur caché : il ne s'affiche pas non plus chez les joueurs
	const showOnPlayer = window.settingsManager?.get("showHintsOnPlayer") !== false;
	window.electron?.ipcRenderer.send("session-set-show-hints", !hidden.has("hints") && showOnPlayer);

	listeners.forEach((fn) => fn());
}

function setVisible(key, visible) {
	if (!KEYS.has(key)) return;
	if (visible) hidden.delete(key);
	else hidden.add(key);
	save();
	apply();
}

function showAll() {
	hidden.clear();
	save();
	apply();
}

/** Liste de cases à cocher (cochée = visible), utilisée dans le menu et dans les Paramètres. */
function buildList(prefix) {
	const list = document.createElement("ul");
	list.className = "cockpit-layout__list";

	const inputs = ITEMS.map((item) => {
		const li = document.createElement("li");
		const label = document.createElement("label");
		label.className = "cockpit-layout__item";

		const input = document.createElement("input");
		input.type = "checkbox";
		input.id = `${prefix}-${item.key}`;
		input.addEventListener("change", () => setVisible(item.key, input.checked));

		const text = document.createElement("span");
		text.className = "cockpit-layout__text";
		const name = document.createElement("span");
		setText(name, ...item.label);
		text.appendChild(name);
		if (item.hint) {
			const hint = document.createElement("small");
			setText(hint, ...item.hint);
			text.appendChild(hint);
		}

		label.append(input, text);
		li.appendChild(label);
		list.appendChild(li);
		return [item.key, input];
	});

	const refresh = () => inputs.forEach(([key, input]) => (input.checked = !hidden.has(key)));
	listeners.add(refresh);
	refresh();
	return list;
}

function resetButton() {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "btn btn--ghost btn--sm";
	setText(button, "cockpit.showAll", "Tout afficher");
	button.addEventListener("click", showAll);
	const refresh = () => (button.disabled = hidden.size === 0);
	listeners.add(refresh);
	refresh();
	return button;
}

// --- Menu rapide dans l'en-tête du pilotage ---

function createMenu() {
	const actions = document.querySelector(".cockpit__header-actions");
	if (!actions || document.querySelector("#btn-cockpit-layout")) return;

	const wrap = document.createElement("div");
	wrap.className = "cockpit-layout";

	const button = document.createElement("button");
	button.type = "button";
	button.id = "btn-cockpit-layout";
	button.className = "btn btn--ghost btn--sm";
	button.setAttribute("aria-haspopup", "true");
	button.setAttribute("aria-expanded", "false");
	button.title = tr("cockpit.customizeTitle", "Choisir les éléments affichés sur cet écran");
	button.setAttribute("data-i18n-title", "cockpit.customizeTitle");
	button.innerHTML =
		'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"></path><circle cx="16" cy="6" r="2"></circle><circle cx="10" cy="12" r="2"></circle><circle cx="18" cy="18" r="2"></circle></svg>';
	const label = document.createElement("span");
	setText(label, "cockpit.customize", "Personnaliser");
	button.appendChild(label);

	const badge = document.createElement("span");
	badge.className = "cockpit-layout__badge";
	button.appendChild(badge);

	const panel = document.createElement("div");
	panel.className = "cockpit-layout__panel hidden";
	panel.setAttribute("role", "dialog");
	panel.setAttribute("aria-label", tr("cockpit.customizeTitle", "Choisir les éléments affichés sur cet écran"));

	const title = document.createElement("p");
	title.className = "cockpit-layout__title";
	setText(title, "cockpit.panelTitle", "Éléments affichés");
	const intro = document.createElement("p");
	intro.className = "cockpit-layout__intro";
	setText(
		intro,
		"cockpit.panelIntro",
		"Décochez ce que vous n'utilisez pas. Le chrono et l'envoi de messages restent toujours visibles.",
	);
	const footer = document.createElement("div");
	footer.className = "cockpit-layout__footer";
	footer.appendChild(resetButton());

	panel.append(title, intro, buildList("cockpit-menu"), footer);
	wrap.append(button, panel);
	actions.prepend(wrap);

	const refreshBadge = () => {
		badge.textContent = hidden.size ? String(hidden.size) : "";
		badge.classList.toggle("hidden", hidden.size === 0);
		badge.title = tr("cockpit.hiddenCount", "{count} élément(s) caché(s)", { count: hidden.size });
	};
	listeners.add(refreshBadge);
	refreshBadge();

	const open = (state) => {
		panel.classList.toggle("hidden", !state);
		button.setAttribute("aria-expanded", String(state));
		button.classList.toggle("is-active", state);
	};
	button.addEventListener("click", (e) => {
		e.stopPropagation();
		open(panel.classList.contains("hidden"));
	});
	document.addEventListener("click", (e) => {
		if (!wrap.contains(e.target)) open(false);
	});
	document.addEventListener("keydown", (e) => {
		if (e.key === "Escape" && !panel.classList.contains("hidden")) {
			open(false);
			button.focus();
		}
	});
}

// --- Section dans les Paramètres ---

function createSettingsSection() {
	const settings = document.querySelector(".settingsRooms");
	if (!settings || document.querySelector("#cockpit-layout-settings")) return;

	const section = document.createElement("section");
	section.id = "cockpit-layout-settings";
	section.className = "settingsRooms__section cockpit-layout-settings";

	const title = document.createElement("h3");
	setText(title, "cockpit.settingsTitle", "Écran de pilotage");
	const hint = document.createElement("p");
	hint.className = "cockpit-layout-settings__hint";
	setText(
		hint,
		"cockpit.settingsHint",
		"Choisissez les éléments affichés pendant une partie. Également accessible avec le bouton « Personnaliser » de l'écran de pilotage.",
	);
	const footer = document.createElement("div");
	footer.className = "cockpit-layout__footer";
	footer.appendChild(resetButton());

	section.append(title, hint, buildList("cockpit-settings"), footer);

	// Juste après la taille de l'affichage (ou les thèmes)
	const anchor =
		settings.querySelector("#zoom-settings") || settings.querySelector("#themeGrid")?.closest("section");
	if (anchor) anchor.after(section);
	else settings.appendChild(section);
}

export function initCockpitLayout() {
	load();
	createMenu();
	createSettingsSection();
	apply();

	// La liste des programmés apparaît / disparaît selon la salle
	const scheduled = document.querySelector("#scheduled-panel");
	if (scheduled) new MutationObserver(updateSide).observe(scheduled, { attributes: true, attributeFilter: ["class"] });
}
