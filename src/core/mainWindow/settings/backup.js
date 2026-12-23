/**
 * Paramètres > Sauvegarde : export / import des salles, phrases et préférences.
 * Le travail sur les fichiers se fait dans le processus principal
 * (src/services/backup.js) ; ici on ne gère que les boutons et les messages.
 */
import { notification } from "../UI/notification.js";

const { ipcRenderer } = window.electron;
const IMPORTED_FLAG = "gm-backup-imported";

function t(key, fallback, params) {
	const value = window.i18n ? window.i18n.t(key, params) : key;
	if (typeof value === "string" && value !== key) return value;
	return params
		? fallback.replace(/\{\{?(\w+)\}?\}/g, (m, k) => (k in params ? params[k] : m))
		: fallback;
}

const ERRORS = {
	gameRunning: [
		"settings.backupErrorGameRunning",
		"Impossible d'importer pendant une partie : réinitialisez d'abord le timer.",
	],
	invalid: [
		"settings.backupErrorInvalid",
		"Ce fichier n'est pas une sauvegarde GameMaster OS valide.",
	],
	tooLarge: ["settings.backupErrorTooLarge", "Le fichier est trop volumineux."],
	writeFailed: [
		"settings.backupErrorWrite",
		"L'opération a échoué : le fichier n'a pas pu être écrit.",
	],
};

function formatSize(bytes) {
	const mb = bytes / (1024 * 1024);
	const fr = (window.settingsManager?.get("language") || "fr") === "fr";
	if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} ${fr ? "Ko" : "KB"}`;
	return `${mb.toLocaleString(fr ? "fr-FR" : "en-GB", { maximumFractionDigits: 1 })} ${fr ? "Mo" : "MB"}`;
}

// Option « inclure les sons » : nombre de fichiers et poids, à jour
async function refreshSoundsInfo() {
	const checkbox = document.querySelector("#backup-include-sounds");
	const info = document.querySelector("#backup-sounds-info");
	if (!checkbox || !info) return;
	let stats = { count: 0, bytes: 0 };
	try {
		stats = await ipcRenderer.invoke("backup-sounds-info");
	} catch {
		/* garde les valeurs par défaut */
	}
	const none = !stats || stats.count === 0;
	checkbox.disabled = none;
	if (none) checkbox.checked = false;
	checkbox.closest(".backup-option")?.classList.toggle("is-disabled", none);
	info.textContent = none
		? t("settings.backupNoSounds", "Aucun son importé pour l'instant.")
		: t(
				"settings.backupSoundsInfo",
				"{count} fichier(s), {size} : la sauvegarde sera plus lourde.",
				{ count: stats.count, size: formatSize(stats.bytes) },
			);
}

function showError(code) {
	const [key, fallback] = ERRORS[code] || ERRORS.writeFailed;
	notification(t(key, fallback), code === "gameRunning" ? "warning" : "error");
}

async function exportBackup(button) {
	button.disabled = true;
	try {
		const includeSounds = Boolean(
			document.querySelector("#backup-include-sounds")?.checked,
		);
		const result = await ipcRenderer.invoke("backup-export", { includeSounds });
		if (result?.ok) {
			notification(
				result.sounds
					? t(
							"settings.backupExportedWithSounds",
							"Sauvegarde exportée avec {sounds} son(s) : {file}",
							{ file: result.fileName, sounds: result.sounds },
						)
					: t("settings.backupExported", "Sauvegarde exportée : {file}", {
							file: result.fileName,
						}),
				"success",
			);
		} else if (!result?.canceled) {
			showError(result?.error);
		}
	} finally {
		button.disabled = false;
	}
}

async function importBackup(button) {
	button.disabled = true;
	try {
		const result = await ipcRenderer.invoke("backup-import");
		if (result?.ok) {
			// Recharger les deux fenêtres pour repartir des nouvelles données
			sessionStorage.setItem(
				IMPORTED_FLAG,
				JSON.stringify({
					rooms: result.rooms,
					phrases: result.phrases,
					soundsRestored: result.soundsRestored || 0,
					soundsSkipped: result.soundsSkipped || 0,
				}),
			);
			ipcRenderer.send("reload-second-window");
			window.location.reload();
			return;
		}
		if (!result?.canceled) showError(result?.error);
	} finally {
		button.disabled = false;
	}
}

export function initBackup() {
	document.addEventListener("click", (event) => {
		const exportBtn = event.target.closest?.("#btn-backup-export");
		const importBtn = event.target.closest?.("#btn-backup-import");
		if (exportBtn) exportBackup(exportBtn);
		if (importBtn) importBackup(importBtn);
		// Ouverture des Paramètres : la liste des sons a pu changer
		if (event.target.closest?.("#btn-params")) refreshSoundsInfo();
	});
	refreshSoundsInfo();
	window.i18n?.addObserver?.(() => refreshSoundsInfo());

	// Message de confirmation après le rechargement qui suit un import
	const imported = sessionStorage.getItem(IMPORTED_FLAG);
	if (imported) {
		sessionStorage.removeItem(IMPORTED_FLAG);
		let info = {};
		try {
			info = JSON.parse(imported);
		} catch {
			info = {};
		}
		setTimeout(() => {
			notification(
				t(
					"settings.backupImported",
					"Sauvegarde importée : {rooms} salle(s), {phrases} phrase(s).",
					{ rooms: info.rooms ?? "?", phrases: info.phrases ?? "?" },
				),
				"success",
			);
			if (info.soundsRestored || info.soundsSkipped) {
				notification(
					t(
						"settings.backupSoundsRestored",
						"Sons : {restored} ajouté(s), {skipped} déjà présent(s) conservé(s).",
						{ restored: info.soundsRestored || 0, skipped: info.soundsSkipped || 0 },
					),
					"info",
				);
			}
		}, 600);
	}
}
