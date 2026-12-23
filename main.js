const { app, screen, dialog, powerSaveBlocker } = require("electron");

// Charger les variables d'environnement depuis .env
require("dotenv").config();

// Configuration de l'Application User Model ID pour Windows
// En développement, un identifiant distinct : sinon Windows reprend l'icône du
// raccourci de l'app installée (même identifiant) dans la barre des tâches.
if (process.platform === "win32") {
	app.setAppUserModelId(
		app.isPackaged ? "com.mattbuchs.gamemasteros" : "com.mattbuchs.gamemasteros.dev",
	);
}

const {
	createWindows,
	watchDisplayChanges,
} = require("./src/services/createWindows");
const setupIPCFunctions = require("./src/services/ipcFunctions");
const TimerEngine = require("./src/services/timerEngine");
const GameSession = require("./src/services/gameSession");
const { initAutoUpdater } = require("./src/services/autoUpdater");
const {
	ensureUserDataInitialized,
	ensureUserFoldersExist,
} = require("./src/services/paths");

// Une seule instance : deux instances se disputeraient l'écran joueurs
if (!app.requestSingleInstanceLock()) {
	app.quit();
	process.exit(0);
}

let windows = [];
let isQuitting = false;
let powerSaveId = null;
const timerEngine = new TimerEngine();
// Créée une fois l'app prête (elle lit data/session.json pour la reprise)
let gameSession = null;

const getWindows = () => windows.filter((win) => win && !win.isDestroyed());
const getMainWindow = () => getWindows()[0] || null;
const getPlayerWindow = () => (windows[1] && !windows[1].isDestroyed() ? windows[1] : null);

function confirmQuitIfTimerRunning(mainWindow) {
	const { status } = timerEngine.snapshot();
	if (status !== "running" && status !== "paused") return true;

	const isFr = (app.getLocale() || "").toLowerCase().startsWith("fr");
	const choice = dialog.showMessageBoxSync(mainWindow, {
		type: "warning",
		buttons: isFr ? ["Quitter", "Annuler"] : ["Quit", "Cancel"],
		defaultId: 1,
		cancelId: 1,
		title: "GameMaster OS",
		message: isFr
			? "Une partie est en cours."
			: "A game is currently running.",
		detail: isFr
			? "Le timer sera perdu si vous quittez l'application."
			: "The timer will be lost if you quit the application.",
	});
	return choice === 0;
}

const createAppWindows = () => {
	// Petit délai pour s'assurer que tous les écrans sont détectés
	// Particulièrement utile au démarrage de l'OS ou après réveil
	setTimeout(() => {
		console.log(
			"Création des fenêtres avec",
			screen.getAllDisplays().length,
			"écran(s) détecté(s)",
		);

		windows = createWindows();
		const [mainWindow, playerWindow] = windows;

		mainWindow.on("close", (event) => {
			if (isQuitting) return;
			if (!confirmQuitIfTimerRunning(mainWindow)) {
				event.preventDefault();
				return;
			}
			// Fermeture voulue : la partie n'est pas à proposer en reprise
			if (gameSession) gameSession.discard();
			isQuitting = true;
		});

		mainWindow.on("closed", () => {
			isQuitting = true;
			getWindows().forEach((win) => win.close());
			windows = [];
		});

		// La fenêtre joueurs ne se ferme qu'avec l'application :
		// un Alt+F4 malencontreux en pleine partie ne doit pas la faire disparaître.
		if (playerWindow) {
			playerWindow.on("close", (event) => {
				if (!isQuitting) event.preventDefault();
			});
		}
	}, 300); // Délai de 300ms pour la détection des écrans
};

app.on("second-instance", () => {
	const mainWindow = getMainWindow();
	if (mainWindow) {
		if (mainWindow.isMinimized()) mainWindow.restore();
		mainWindow.focus();
	}
});

app.on("before-quit", () => {
	isQuitting = true;
});

app.whenReady().then(() => {
	ensureUserDataInitialized();
	ensureUserFoldersExist();

	// Les IPC sont enregistrés une seule fois, ils lisent la liste de fenêtres à jour
	gameSession = new GameSession(timerEngine);
	setupIPCFunctions({ getWindows, getMainWindow, getPlayerWindow, timerEngine, gameSession });
	watchDisplayChanges(getPlayerWindow);

	// Mises à jour automatiques (version installée uniquement)
	initAutoUpdater({ getMainWindow, timerEngine, gameSession });

	// L'écran joueurs ne doit jamais se mettre en veille pendant une session
	powerSaveId = powerSaveBlocker.start("prevent-display-sleep");

	createAppWindows();

	app.on("activate", () => {
		if (windows.length === 0) createAppWindows();
	});
});

app.on("window-all-closed", () => {
	if (powerSaveId !== null && powerSaveBlocker.isStarted(powerSaveId)) {
		powerSaveBlocker.stop(powerSaveId);
	}
	if (process.platform !== "darwin") app.quit();
});
