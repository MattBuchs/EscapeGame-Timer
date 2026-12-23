/**
 * Mises à jour automatiques (electron-updater, publiées sur GitHub Releases).
 *
 * Principe : l'app vérifie au démarrage puis toutes les 4 h, télécharge la
 * nouvelle version en arrière-plan et l'installe à la fermeture. Elle ne
 * redémarre jamais d'elle-même : pendant une partie, l'installation
 * immédiate est refusée.
 *
 * Réglage « autoUpdate » (settings.json, par défaut activé) :
 *   activé    -> téléchargement automatique, installation à la fermeture
 *   désactivé -> l'app signale la nouvelle version, le Game Master choisit
 *                quand la télécharger
 *
 * En développement (app non empaquetée), rien n'est vérifié.
 */

const { app, ipcMain } = require("electron");
const fs = require("fs");
const { getDataPath } = require("./paths");

const FIRST_CHECK_DELAY_MS = 15 * 1000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

let autoUpdater = null;
let state = {
	status: "idle", // disabled | idle | checking | available | downloading | downloaded | upToDate | error
	currentVersion: app.getVersion(),
	version: null,
	percent: 0,
	error: null,
	checkedAt: null,
	autoUpdate: true,
};

function readAutoUpdateSetting() {
	try {
		const settings = JSON.parse(fs.readFileSync(getDataPath("settings.json"), "utf8"));
		return settings.autoUpdate !== false;
	} catch {
		return true;
	}
}

/** Messages d'erreur réseau : inutile d'afficher la pile technique au Game Master. */
function shortError(error) {
	const text = String(error?.message || error || "");
	if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|net::ERR_|socket hang up/i.test(text)) return "offline";
	if (/404|latest\.yml|Cannot find/i.test(text)) return "notPublished";
	return "failed";
}

function initAutoUpdater({ getMainWindow, timerEngine, gameSession }) {
	const send = () => {
		const win = getMainWindow();
		if (win && !win.isDestroyed()) win.webContents.send("update-state", state);
	};
	const setState = (patch) => {
		state = { ...state, ...patch };
		send();
	};

	const gameInProgress = () => {
		const { status } = timerEngine.snapshot();
		return status === "running" || status === "paused";
	};

	state.autoUpdate = readAutoUpdateSetting();

	ipcMain.handle("update-get-state", () => state);

	if (!app.isPackaged) {
		state.status = "disabled";
		ipcMain.handle("update-check", () => state);
		ipcMain.handle("update-download", () => state);
		ipcMain.handle("update-install", () => ({ ok: false, reason: "disabled" }));
		// Le réglage est enregistré par la page (settingsManager) ; ici on l'applique seulement
		ipcMain.handle("update-set-auto", (_, value) => (state = { ...state, autoUpdate: !!value }));
		return;
	}

	({ autoUpdater } = require("electron-updater"));
	autoUpdater.autoDownload = state.autoUpdate;
	autoUpdater.autoInstallOnAppQuit = true;
	autoUpdater.allowPrerelease = false;
	// Installeur classique (pas d'installeur web)
	autoUpdater.disableWebInstaller = true;
	autoUpdater.logger = {
		info: (m) => console.log("[update]", m),
		warn: (m) => console.warn("[update]", m),
		error: (m) => console.error("[update]", m),
		debug: () => {},
	};

	autoUpdater.on("checking-for-update", () => setState({ status: "checking", error: null }));
	autoUpdater.on("update-available", (info) =>
		setState({
			status: autoUpdater.autoDownload ? "downloading" : "available",
			version: info.version,
			percent: 0,
		}),
	);
	autoUpdater.on("update-not-available", () =>
		setState({ status: "upToDate", version: null, checkedAt: Date.now() }),
	);
	autoUpdater.on("download-progress", (p) =>
		setState({ status: "downloading", percent: Math.round(p.percent || 0) }),
	);
	autoUpdater.on("update-downloaded", (info) =>
		setState({ status: "downloaded", version: info.version, percent: 100, checkedAt: Date.now() }),
	);
	autoUpdater.on("error", (error) => {
		console.error("[update] erreur :", error?.message || error);
		// Un échec de téléchargement ne doit pas faire oublier une version déjà prête
		if (state.status === "downloaded") return;
		setState({ status: "error", error: shortError(error), checkedAt: Date.now() });
	});

	const check = async () => {
		if (state.status === "checking" || state.status === "downloading" || state.status === "downloaded") {
			return state;
		}
		try {
			await autoUpdater.checkForUpdates();
		} catch (error) {
			setState({ status: "error", error: shortError(error), checkedAt: Date.now() });
		}
		return state;
	};

	ipcMain.handle("update-check", () => check());

	ipcMain.handle("update-download", async () => {
		if (state.status !== "available") return state;
		setState({ status: "downloading", percent: 0 });
		try {
			await autoUpdater.downloadUpdate();
		} catch (error) {
			setState({ status: "error", error: shortError(error) });
		}
		return state;
	});

	ipcMain.handle("update-install", () => {
		if (state.status !== "downloaded") return { ok: false, reason: "notReady" };
		// Jamais en pleine partie : le chrono et la fenêtre joueurs disparaîtraient
		if (gameInProgress()) return { ok: false, reason: "game" };
		if (gameSession) gameSession.discard();
		// Installation silencieuse puis relance de l'application
		setImmediate(() => autoUpdater.quitAndInstall(true, true));
		return { ok: true };
	});

	ipcMain.handle("update-set-auto", (_, value) => {
		// Enregistré dans settings.json par la page (settingsManager), appliqué ici
		const enabled = !!value;
		autoUpdater.autoDownload = enabled;
		setState({ autoUpdate: enabled });
		// Réactivé alors qu'une version attend : on la télécharge tout de suite
		if (enabled && state.status === "available") {
			setState({ status: "downloading", percent: 0 });
			autoUpdater.downloadUpdate().catch((error) => setState({ status: "error", error: shortError(error) }));
		}
		return state;
	});

	setTimeout(check, FIRST_CHECK_DELAY_MS);
	setInterval(check, CHECK_EVERY_MS);
}

module.exports = { initAutoUpdater };
