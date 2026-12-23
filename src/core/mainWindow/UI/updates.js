/**
 * Mises à jour automatiques, côté interface :
 * - section « Mises à jour » dans les Paramètres (état, vérification, réglage)
 * - pastille « Mise à jour » à côté du numéro de version quand elle est prête
 * - notification quand une nouvelle version est prête à installer
 *
 * La logique (téléchargement, installation) est dans src/services/autoUpdater.js.
 */
import { tr } from "../../translate.js";
import { notification } from "./notification.js";

const { ipcRenderer } = window.electron;

let state = null;
let notifiedVersion = null;
const listeners = new Set();

function setText(el, key, fallback, params) {
	el.textContent = tr(key, fallback, params);
	if (!params) el.setAttribute("data-i18n", key);
	return el;
}

function timeLabel(ms) {
	if (!ms) return "";
	return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Phrase d'état affichée dans les Paramètres. */
function statusText(s) {
	const v = { version: s.version, percent: s.percent };
	switch (s.status) {
		case "disabled":
			return tr("update.statusDisabled", "Les mises à jour automatiques fonctionnent dans la version installée de l'application.");
		case "checking":
			return tr("update.statusChecking", "Recherche de mises à jour…");
		case "available":
			return tr("update.statusAvailable", "La version {version} est disponible.", v);
		case "downloading":
			return tr("update.statusDownloading", "Téléchargement de la version {version}… {percent} %", v);
		case "downloaded":
			return tr(
				"update.statusDownloaded",
				"La version {version} est prête. Elle s'installera à la prochaine fermeture de l'application.",
				v,
			);
		case "upToDate":
			return tr("update.statusUpToDate", "GameMaster OS est à jour.");
		case "error":
			return s.error === "offline"
				? tr("update.statusOffline", "Vérification impossible : pas de connexion internet. Nouvel essai plus tard.")
				: tr("update.statusFailed", "La vérification a échoué. Nouvel essai plus tard.");
		default:
			return tr("update.statusIdle", "La recherche de mises à jour démarre peu après le lancement.");
	}
}

async function install() {
	const result = await ipcRenderer.invoke("update-install");
	if (result?.ok) {
		notification(tr("update.installing", "Installation de la mise à jour… L'application va redémarrer."), "info");
	} else if (result?.reason === "game") {
		notification(
			tr(
				"update.notDuringGame",
				"Une partie est en cours : la mise à jour s'installera à la fermeture de l'application, ou après la partie.",
			),
			"warning",
		);
	}
}

// --- Pastille à côté du numéro de version ---

function createBadge() {
	const host = document.querySelector(".header__version");
	if (!host || document.querySelector("#update-badge")) return;

	const badge = document.createElement("button");
	badge.type = "button";
	badge.id = "update-badge";
	badge.className = "update-badge hidden";
	setText(badge, "update.badge", "Mise à jour");
	badge.addEventListener("click", () => {
		// Ouvre les Paramètres sur la section Mises à jour
		document.querySelector("#btn-params")?.click();
		setTimeout(() => {
			document.querySelector("#update-settings")?.scrollIntoView({ behavior: "smooth", block: "center" });
		}, 150);
	});
	host.appendChild(badge);

	listeners.add((s) => {
		const ready = s.status === "downloaded";
		badge.classList.toggle("hidden", !ready);
		badge.title = ready
			? tr("update.badgeTitle", "La version {version} est prête à être installée", { version: s.version })
			: "";
	});
}

// --- Section dans les Paramètres ---

function createSettingsSection() {
	const settings = document.querySelector(".settingsRooms");
	if (!settings || document.querySelector("#update-settings")) return;

	const section = document.createElement("section");
	section.id = "update-settings";
	section.className = "settingsRooms__section update-settings";

	const title = setText(document.createElement("h3"), "update.settingsTitle", "Mises à jour");

	const row = document.createElement("div");
	row.className = "update-settings__row";

	const info = document.createElement("div");
	info.className = "update-settings__info";
	const version = document.createElement("p");
	version.className = "update-settings__version";
	const status = document.createElement("p");
	status.className = "update-settings__status";
	status.setAttribute("aria-live", "polite");
	const checked = document.createElement("p");
	checked.className = "update-settings__checked";
	const progress = document.createElement("div");
	progress.className = "update-settings__progress hidden";
	const bar = document.createElement("div");
	bar.className = "update-settings__bar";
	progress.appendChild(bar);
	info.append(version, status, progress, checked);

	const actions = document.createElement("div");
	actions.className = "update-settings__actions";
	const checkBtn = setText(document.createElement("button"), "update.check", "Rechercher les mises à jour");
	checkBtn.type = "button";
	checkBtn.className = "btn btn--ghost btn--sm";
	checkBtn.addEventListener("click", async () => {
		checkBtn.disabled = true;
		await ipcRenderer.invoke("update-check");
	});
	const downloadBtn = setText(document.createElement("button"), "update.download", "Télécharger");
	downloadBtn.type = "button";
	downloadBtn.className = "btn btn--primary btn--sm hidden";
	downloadBtn.addEventListener("click", () => ipcRenderer.invoke("update-download"));
	const installBtn = setText(document.createElement("button"), "update.install", "Redémarrer et installer");
	installBtn.type = "button";
	installBtn.className = "btn btn--primary btn--sm hidden";
	installBtn.addEventListener("click", install);
	actions.append(downloadBtn, installBtn, checkBtn);

	row.append(info, actions);

	const autoLabel = document.createElement("label");
	autoLabel.className = "update-settings__auto";
	const autoInput = document.createElement("input");
	autoInput.type = "checkbox";
	autoInput.id = "update-auto";
	const autoText = document.createElement("span");
	const autoName = setText(document.createElement("span"), "update.auto", "Télécharger et installer automatiquement");
	const autoHint = setText(
		document.createElement("small"),
		"update.autoHint",
		"Les nouvelles versions sont téléchargées en arrière-plan et installées à la fermeture de l'application, jamais pendant une partie.",
	);
	autoText.append(autoName, autoHint);
	autoLabel.append(autoInput, autoText);
	autoInput.addEventListener("change", async () => {
		window.settingsManager?.set("autoUpdate", autoInput.checked);
		await ipcRenderer.invoke("update-set-auto", autoInput.checked);
	});

	section.append(title, row, autoLabel);

	// Avant la sauvegarde des données (sinon en fin de page)
	const backup = settings.querySelector("#backup-section");
	if (backup) backup.before(section);
	else settings.appendChild(section);

	listeners.add((s) => {
		version.textContent = tr("update.current", "Version installée : {version}", { version: s.currentVersion });
		status.textContent = statusText(s);
		status.dataset.status = s.status;
		checked.textContent =
			s.checkedAt && (s.status === "upToDate" || s.status === "error")
				? tr("update.lastCheck", "Dernière vérification à {time}", { time: timeLabel(s.checkedAt) })
				: "";
		progress.classList.toggle("hidden", s.status !== "downloading");
		bar.style.width = `${s.percent || 0}%`;
		downloadBtn.classList.toggle("hidden", s.status !== "available");
		installBtn.classList.toggle("hidden", s.status !== "downloaded");
		checkBtn.disabled = ["disabled", "checking", "downloading", "downloaded"].includes(s.status);
		autoInput.checked = s.autoUpdate !== false;
		autoInput.disabled = s.status === "disabled";
	});
}

function render(next) {
	state = next;
	listeners.forEach((fn) => fn(state));

	// Notification une seule fois par version prête
	if (state.status === "downloaded" && state.version && notifiedVersion !== state.version) {
		notifiedVersion = state.version;
		notification(
			tr(
				"update.readyToast",
				"La version {version} est prête : elle s'installera à la fermeture de l'application. Paramètres → Mises à jour pour l'installer maintenant.",
				{ version: state.version },
			),
			"success",
		);
	}
	// Mise à jour introuvable sur GitHub : on garde l'ancien avertissement (lien de téléchargement)
	if (state.status === "error" && state.error === "notPublished") {
		window.gmVersionChecker?.checkForUpdates({ force: true });
	}
}

export async function initUpdates() {
	createBadge();
	createSettingsSection();

	// Le réglage enregistré par la page fait foi (settings.json)
	const saved = window.settingsManager?.get("autoUpdate");
	if (saved === false) await ipcRenderer.invoke("update-set-auto", false);

	ipcRenderer.on("update-state", (_, s) => render(s));
	render(await ipcRenderer.invoke("update-get-state"));

	// Langue changée : les textes avec paramètres sont recalculés
	document.addEventListener("languageChanged", () => state && render(state));
}
