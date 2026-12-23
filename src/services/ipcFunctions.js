const { app, ipcMain, dialog, screen, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const {
	getPublicPath,
	getDataPath,
	getLocalesPath,
	getUserSoundsPath,
	getUserAssetsPath,
	pathToFileUrl,
} = require("./paths");
const config = require("../config");
const { registerBackupHandlers } = require("./backup");
const { registerSessionHandlers } = require("./sessionIpc");
const {
	cyclePlayerWindowDisplay,
	isSafeExternalUrl,
} = require("./createWindows");

const SOUND_CATEGORIES = ["end_timer", "ambient", "notification"];

/** Refuse les catégories inconnues (évite d'écrire n'importe où). */
function assertCategory(category) {
	if (!SOUND_CATEGORIES.includes(category)) {
		throw new Error(`Unknown sound category: ${category}`);
	}
	return category;
}

/** Garde uniquement le nom du fichier (bloque les "../" venant du renderer). */
function safeFileName(fileName) {
	const name = path.basename(String(fileName || ""));
	if (!name || name === "." || name === "..") {
		throw new Error("Invalid file name");
	}
	return name;
}

/**
 * @param {object} ctx
 * @param {() => Electron.BrowserWindow[]} ctx.getWindows fenêtres vivantes
 * @param {() => Electron.BrowserWindow|null} ctx.getMainWindow
 * @param {() => Electron.BrowserWindow|null} ctx.getPlayerWindow
 * @param {import("./timerEngine")} ctx.timerEngine
 * @param {import("./gameSession")} ctx.gameSession
 */
function setupIPCFunctions({
	getWindows,
	getMainWindow,
	getPlayerWindow,
	timerEngine,
	gameSession,
}) {
	let lastPlayerMessage = "";

	// Sauvegarde / restauration des salles et préférences
	registerBackupHandlers({ ipcMain, dialog, getMainWindow, timerEngine });

	// Envoi protégé : une fenêtre détruite ne doit jamais faire planter le main
	const safeSend = (win, channel, ...args) => {
		if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
			win.webContents.send(channel, ...args);
		}
	};
	const sendToPlayers = (channel, ...args) =>
		getWindows()
			.slice(1)
			.forEach((win) => safeSend(win, channel, ...args));
	const sendToAll = (channel, ...args) =>
		getWindows().forEach((win) => safeSend(win, channel, ...args));

	/**
	 * Message affiché aux joueurs. Pendant une partie, il compte comme un
	 * indice, sauf si countAsHint vaut false (simple trace dans le journal).
	 */
	const sendPlayerMessage = (message, options = {}) => {
		lastPlayerMessage = String(message ?? "").slice(0, 500);
		sendToPlayers("send-message", lastPlayerMessage);
		if (timerEngine.snapshot().status !== "idle") {
			const extra = options.scheduled ? { scheduled: true } : {};
			if (options.countAsHint === false) gameSession.logMessage(lastPlayerMessage, extra);
			else gameSession.addHint(lastPlayerMessage, extra);
		}
	};

	// Partie en cours : indices, fin de partie, journal, classement, reprise
	const timerControl = registerSessionHandlers({
		ipcMain,
		dialog,
		getMainWindow,
		sendToAll,
		sendToMain: (channel, ...args) => safeSend(getMainWindow(), channel, ...args),
		sendPlayerMessage,
		gameSession,
		timerEngine,
	});

	// Expose resource paths for renderer processes
	ipcMain.handle("get-public-path", (_, ...segments) => {
		return getPublicPath(...segments);
	});

	ipcMain.handle("get-public-url", (_, ...segments) => {
		return pathToFileUrl(getPublicPath(...segments));
	});

	ipcMain.handle("get-data-path", (_, ...segments) => {
		return getDataPath(...segments);
	});

	ipcMain.on("get-data-path-sync", (event, ...segments) => {
		event.returnValue = getDataPath(...segments);
	});

	ipcMain.handle("get-locales-path", (_, ...segments) => {
		return getLocalesPath(...segments);
	});

	ipcMain.on("get-locales-path-sync", (event, ...segments) => {
		event.returnValue = getLocalesPath(...segments);
	});

	ipcMain.handle("get-user-sounds-path", (_, ...segments) => {
		return getUserSoundsPath(...segments);
	});

	const appConfig = () => ({
		API_URL: config.API_URL,
		LICENSE_SECRET: config.LICENSE_SECRET,
		APP_VERSION: config.APP_VERSION,
		APP_NAME: config.APP_NAME,
	});

	ipcMain.handle("get-app-config", () => appConfig());

	// Dossiers accessibles par le renderer (voir preload.js)
	ipcMain.on("get-fs-roots-sync", (event) => {
		event.returnValue = {
			writable: [app.getPath("userData")],
			readable: [app.getAppPath(), process.resourcesPath].filter(Boolean),
		};
	});

	ipcMain.on("get-app-config-sync", (event) => {
		event.returnValue = appConfig();
	});

	ipcMain.handle("get-current-theme", () => {
		try {
			const settingsPath = getDataPath("settings.json");
			if (!fs.existsSync(settingsPath)) {
				return "modern";
			}

			const settingsData = fs.readFileSync(settingsPath, "utf8");
			const settings = JSON.parse(settingsData);
			return settings?.theme || "modern";
		} catch (error) {
			console.error("Error reading current theme:", error);
			return "modern";
		}
	});

	// Get installer language preference
	ipcMain.handle("get-installer-language", () => {
		try {
			return path.join(process.resourcesPath, ".installer-lang");
		} catch (e) {
			return null;
		}
	});

	// --- Timer : une seule source de vérité dans le process principal ---

	timerEngine.on("state", (state) => sendToAll("timer-state", state));
	timerEngine.on("expired", (state) => {
		safeSend(getMainWindow(), "timer-expired", state);
	});

	ipcMain.handle("timer-get-state", () => timerEngine.snapshot());

	ipcMain.on("timer-load", (_, hours, minutes, isPreferenceTimer, room) => {
		timerControl.load(hours, minutes, isPreferenceTimer, room);
	});
	ipcMain.on("timer-start", () => timerControl.start());
	ipcMain.on("timer-pause", () => timerControl.pause());
	ipcMain.on("timer-toggle", () => timerControl.toggle());
	ipcMain.on("timer-reset", () => timerControl.reset());
	ipcMain.on("timer-adjust", (_, deltaMs) => timerControl.adjust(deltaMs));

	ipcMain.on("update-preference", (_, isPreferenceTimer) => {
		timerEngine.setPreference(isPreferenceTimer);
	});

	// --- Messages joueurs ---

	// Chaque message envoyé pendant la partie compte comme un indice,
	// sauf si le Game Master a décoché « Compter comme indice »
	ipcMain.on("send-message", (_, message, options = {}) => {
		sendPlayerMessage(message, { countAsHint: !(options && options.countAsHint === false) });
	});

	ipcMain.on("clear-message", () => {
		lastPlayerMessage = "";
		sendToPlayers("clear-message");
	});

	// Permet à la fenêtre joueurs de retrouver le message après un rechargement
	ipcMain.handle("get-current-message", () => lastPlayerMessage);

	ipcMain.on("change-theme", (_, themeName) => {
		sendToPlayers("change-theme", themeName);
	});

	ipcMain.on("language-changed", (_, locale) => {
		sendToPlayers("language-changed", locale);
	});

	// --- Fenêtre joueurs ---

	ipcMain.handle("player-window-next-display", () => {
		const display = cyclePlayerWindowDisplay(getPlayerWindow());
		return { displayCount: screen.getAllDisplays().length, display: display ? display.label || `${display.size.width}×${display.size.height}` : null };
	});

	ipcMain.handle("get-display-count", () => screen.getAllDisplays().length);

	ipcMain.handle("open-file-dialog", async (_, options = {}) => {
		const defaultOptions = {
			properties: ["openFile", "multiSelections"],
			filters: [
				{
					name: "Audio",
					extensions: ["mp3", "wav", "ogg", "flac", "m4a"],
				},
			],
		};

		// Fusionner avec les options personnalisées
		const dialogOptions = { ...defaultOptions, ...options };
		const parent = getMainWindow();
		const result = parent
			? await dialog.showOpenDialog(parent, dialogOptions)
			: await dialog.showOpenDialog(dialogOptions);

		if (result.canceled) return null;

		return result.filePaths.map((filePath) => ({
			name: path.basename(filePath),
			path: filePath,
			size: fs.statSync(filePath).size,
			type: "audio/mpeg",
		}));
	});

	// Logo settings handlers
	ipcMain.on("update-logo-visibility", (_, isHidden) => {
		sendToPlayers("logo-visibility-updated", isHidden);
	});

	ipcMain.on("update-custom-logo", (_, logoPath) => {
		sendToPlayers("custom-logo-updated", logoPath);
	});

	// Recharger la seconde fenêtre
	ipcMain.on("reload-second-window", () => {
		getWindows()
			.slice(1)
			.forEach((win) => win.webContents.reload());
	});

	// Ouvrir une URL externe dans le navigateur par défaut (http/https/mailto uniquement)
	ipcMain.on("open-external-url", (_, url) => {
		if (isSafeExternalUrl(url)) shell.openExternal(url);
	});

	ipcMain.handle("get-logo-settings", async () => {
		try {
			const settingsPath = getDataPath("settings.json");
			if (fs.existsSync(settingsPath)) {
				const settingsData = fs.readFileSync(settingsPath, "utf8");
				const settings = JSON.parse(settingsData);
				return {
					hideSecondWindowLogo:
						settings.hideSecondWindowLogo || false,
					customLogoPath: settings.customLogoPath || null,
				};
			}
		} catch (error) {
			console.error("Error loading logo settings:", error);
		}
		return { hideSecondWindowLogo: false, customLogoPath: null };
	});

	// --- Sounds: merge bundled (read-only) and user-imported (writable) files ---

	function listFolderSafe(folderPath) {
		try {
			return fs.readdirSync(folderPath);
		} catch (error) {
			return [];
		}
	}

	ipcMain.handle("list-sound-files", (_, category) => {
		assertCategory(category);
		const bundled = listFolderSafe(getPublicPath("sounds", category)).map(
			(name) => ({ name, source: "bundled" }),
		);
		const user = listFolderSafe(getUserSoundsPath(category)).map(
			(name) => ({ name, source: "user" }),
		);
		return [...bundled, ...user];
	});

	ipcMain.handle("resolve-sound-url", (_, category, fileName) => {
		if (!fileName) return null;
		assertCategory(category);
		const name = safeFileName(fileName);

		const userFile = path.join(getUserSoundsPath(category), name);
		if (fs.existsSync(userFile)) {
			return pathToFileUrl(userFile);
		}

		const bundledFile = path.join(getPublicPath("sounds", category), name);
		if (fs.existsSync(bundledFile)) {
			return pathToFileUrl(bundledFile);
		}

		return null;
	});

	ipcMain.handle(
		"save-sound-file",
		(_, { sourcePath, category, fileName }) => {
			assertCategory(category);
			const destDir = getUserSoundsPath(category);
			fs.mkdirSync(destDir, { recursive: true });
			const destPath = path.join(destDir, safeFileName(fileName));

			if (fs.existsSync(destPath)) {
				return { success: false, reason: "exists" };
			}

			fs.copyFileSync(sourcePath, destPath);
			return { success: true, path: destPath };
		},
	);

	ipcMain.handle("delete-user-sound", (_, { category, fileName }) => {
		assertCategory(category);
		const filePath = path.join(
			getUserSoundsPath(category),
			safeFileName(fileName),
		);
		if (!fs.existsSync(filePath)) {
			return false;
		}

		fs.unlinkSync(filePath);
		return true;
	});

	// --- Custom logo (user asset, never written into the install directory) ---

	ipcMain.handle("save-custom-logo", (_, sourcePath) => {
		const destDir = getUserAssetsPath();
		fs.mkdirSync(destDir, { recursive: true });

		// Supprimer l'ancien logo (une extension différente laisserait un orphelin)
		listFolderSafe(destDir)
			.filter((name) => name.startsWith("custom-logo"))
			.forEach((name) => {
				try {
					fs.unlinkSync(path.join(destDir, name));
				} catch (e) {
					// ignoré
				}
			});

		const destPath = path.join(
			destDir,
			`custom-logo${path.extname(sourcePath).toLowerCase()}`,
		);

		fs.copyFileSync(sourcePath, destPath);
		return destPath;
	});

	ipcMain.handle("delete-custom-logo", (_, logoPath) => {
		const assetsDir = getUserAssetsPath();
		const resolved = path.resolve(String(logoPath || ""));
		if (!logoPath || !resolved.startsWith(assetsDir + path.sep)) {
			return false;
		}

		if (!fs.existsSync(resolved)) {
			return false;
		}

		fs.unlinkSync(resolved);
		return true;
	});
}

module.exports = setupIPCFunctions;
