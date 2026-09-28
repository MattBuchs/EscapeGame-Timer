const { ipcMain, dialog } = require("electron");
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

function setupIPCFunctions(windows) {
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

	ipcMain.handle("get-app-config", () => {
		return {
			API_URL: config.API_URL,
			LICENSE_SECRET: config.LICENSE_SECRET,
			APP_VERSION: config.APP_VERSION,
			APP_NAME: config.APP_NAME,
		};
	});

	ipcMain.on("get-app-config-sync", (event) => {
		event.returnValue = {
			API_URL: config.API_URL,
			LICENSE_SECRET: config.LICENSE_SECRET,
			APP_VERSION: config.APP_VERSION,
			APP_NAME: config.APP_NAME,
		};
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
			const langFile = path.join(
				process.resourcesPath,
				".installer-lang",
			);
			return langFile;
		} catch (e) {
			return null;
		}
	});

	ipcMain.on("play-timer", () => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("play-timer");
		}
	});

	ipcMain.on("stop-timer", () => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("stop-timer");
		}
	});

	ipcMain.on(
		"reset-timer",
		(_, resetHours, resetMinutes, isPreferenceTimer) => {
			for (let i = 1; i < windows.length; i++) {
				windows[i].webContents.send(
					"reset-timer",
					resetHours,
					resetMinutes,
					isPreferenceTimer,
				);
			}
		},
	);

	ipcMain.on("send-message", (_, message) => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("send-message", message);
		}
	});

	ipcMain.on("clear-message", () => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("clear-message");
		}
	});

	ipcMain.on("update-preference", (_, isPreferenceTimer) => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("update-preference", isPreferenceTimer);
		}
	});

	ipcMain.on("load-timer", (_, isPreferenceTimer) => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("load-timer", isPreferenceTimer);
		}
	});

	ipcMain.on("change-theme", (_, themeName) => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("change-theme", themeName);
		}
	});

	ipcMain.on("language-changed", (_, locale) => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("language-changed", locale);
		}
	});

	ipcMain.handle("open-file-dialog", async (_, options = {}) => {
		const defaultOptions = {
			properties: ["openFile", "multiSelections"],
			filters: [
				{
					name: "Fichiers MP3",
					extensions: ["mp3", "wav", "ogg", "flac"],
				},
			],
		};

		// Fusionner avec les options personnalisées
		const dialogOptions = { ...defaultOptions, ...options };

		const result = await dialog.showOpenDialog(dialogOptions);

		if (!result.canceled) {
			const filePaths = result.filePaths;
			const files = [];

			// Pour chaque fichier sélectionné
			for (const filePath of filePaths) {
				const fileName = path.basename(filePath); // Obtenir le nom de fichier
				const fileStats = fs.statSync(filePath); // Obtenir les statistiques du fichier

				// Récupérer la taille du fichier (en octets)
				const fileSize = fileStats.size;

				files.push({
					name: fileName,
					path: filePath,
					size: fileSize,
					type: "audio/mpeg",
				});
			}

			return files;
		}

		return null;
	});

	// Logo settings handlers
	ipcMain.on("update-logo-visibility", (_, isHidden) => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("logo-visibility-updated", isHidden);
		}
	});

	ipcMain.on("update-custom-logo", (_, logoPath) => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.send("custom-logo-updated", logoPath);
		}
	});

	// Recharger la seconde fenêtre
	ipcMain.on("reload-second-window", () => {
		for (let i = 1; i < windows.length; i++) {
			windows[i].webContents.reload();
		}
	});

	// Ouvrir une URL externe dans le navigateur par défaut
	ipcMain.on("open-external-url", (_, url) => {
		require("electron").shell.openExternal(url);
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

		const userFile = path.join(getUserSoundsPath(category), fileName);
		if (fs.existsSync(userFile)) {
			return pathToFileUrl(userFile);
		}

		const bundledFile = path.join(
			getPublicPath("sounds", category),
			fileName,
		);
		if (fs.existsSync(bundledFile)) {
			return pathToFileUrl(bundledFile);
		}

		return null;
	});

	ipcMain.handle(
		"save-sound-file",
		(_, { sourcePath, category, fileName }) => {
			const destDir = getUserSoundsPath(category);
			fs.mkdirSync(destDir, { recursive: true });
			const destPath = path.join(destDir, fileName);

			if (fs.existsSync(destPath)) {
				return { success: false, reason: "exists" };
			}

			fs.copyFileSync(sourcePath, destPath);
			return { success: true, path: destPath };
		},
	);

	ipcMain.handle("delete-user-sound", (_, { category, fileName }) => {
		const filePath = path.join(getUserSoundsPath(category), fileName);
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
		const destPath = path.join(
			destDir,
			`custom-logo${path.extname(sourcePath)}`,
		);

		fs.copyFileSync(sourcePath, destPath);
		return destPath;
	});

	ipcMain.handle("delete-custom-logo", (_, logoPath) => {
		const assetsDir = getUserAssetsPath();
		if (!logoPath || !logoPath.startsWith(assetsDir)) {
			return false;
		}

		if (!fs.existsSync(logoPath)) {
			return false;
		}

		fs.unlinkSync(logoPath);
		return true;
	});
}

module.exports = setupIPCFunctions;
