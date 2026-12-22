const { BrowserWindow, screen, app, shell } = require("electron");
const path = require("path");
// Icône GameMaster OS (régénérable avec « npm run generate-icon »)
const icon = path.join(__dirname, "../../public/img/app-icon.ico");
const preload = path.join(__dirname, "preload.js");

const isDev = !app.isPackaged;

const ALLOWED_EXTERNAL_PROTOCOLS = ["https:", "http:", "mailto:"];

function isSafeExternalUrl(url) {
	try {
		return ALLOWED_EXTERNAL_PROTOCOLS.includes(new URL(url).protocol);
	} catch (e) {
		return false;
	}
}

function baseWebPreferences() {
	return {
		devTools: isDev,
		preload,
		nodeIntegration: false,
		contextIsolation: true,
		sandbox: false,
		// Le timer doit continuer d'être rendu même si la fenêtre est masquée
		backgroundThrottling: false,
	};
}

/**
 * Empêche une page de naviguer ailleurs ou d'ouvrir des fenêtres :
 * les liens externes partent dans le navigateur par défaut.
 */
function hardenWindow(win) {
	win.webContents.setWindowOpenHandler(({ url }) => {
		if (isSafeExternalUrl(url)) shell.openExternal(url);
		return { action: "deny" };
	});

	win.webContents.on("will-navigate", (event, url) => {
		if (!url.startsWith("file://")) {
			event.preventDefault();
			if (isSafeExternalUrl(url)) shell.openExternal(url);
		}
	});
}

/**
 * Écran à utiliser pour les joueurs : le premier qui n'est pas l'écran
 * principal, sinon l'écran principal (mode un seul écran).
 */
function pickPlayerDisplay(excludeId = null) {
	const primary = screen.getPrimaryDisplay();
	const displays = screen.getAllDisplays();
	const candidates = displays.filter(
		(d) => d.id !== primary.id && d.id !== excludeId,
	);
	return candidates[0] || displays.find((d) => d.id !== excludeId) || primary;
}

// Ctrl + / Ctrl − / Ctrl 0 : zoom de l'interface Game Master.
// Intercepté ici pour passer avant les raccourcis du menu par défaut ; le
// renderer applique le zoom et le mémorise dans les réglages.
// "à" : touche 0 d'un clavier AZERTY
const ZOOM_BY_KEY = { "+": 1, "=": 1, "-": -1, "_": -1, 0: 0, "à": 0 };
const ZOOM_BY_CODE = {
	NumpadAdd: 1,
	Equal: 1,
	NumpadSubtract: -1,
	Minus: -1,
	Digit0: 0,
	Numpad0: 0,
};

function forwardZoomShortcuts(win) {
	win.webContents.on("before-input-event", (event, input) => {
		if (input.type !== "keyDown" || input.alt) return;
		if (!(input.control || input.meta)) return;
		const step =
			input.key in ZOOM_BY_KEY ? ZOOM_BY_KEY[input.key] : ZOOM_BY_CODE[input.code];
		if (step === undefined) return;
		event.preventDefault();
		if (!win.isDestroyed()) win.webContents.send("ui-zoom-step", step);
	});
}

function createMainWindow() {
	const mainScreen = screen.getPrimaryDisplay();

	const mainWindow = new BrowserWindow({
		width: Math.min(1400, mainScreen.workAreaSize.width),
		height: Math.min(900, mainScreen.workAreaSize.height),
		minWidth: 900,
		minHeight: 600,
		x: mainScreen.workArea.x,
		y: mainScreen.workArea.y,
		icon,
		show: false,
		backgroundColor: "#0f0f1e",
		title: "GameMaster OS",
		webPreferences: baseWebPreferences(),
	});
	mainWindow.setMenuBarVisibility(false);
	hardenWindow(mainWindow);
	forwardZoomShortcuts(mainWindow);

	mainWindow.once("ready-to-show", () => {
		mainWindow.maximize();
		mainWindow.show();
	});

	mainWindow.loadFile("src/html/mainWindow/index.html");
	if (isDev) mainWindow.webContents.openDevTools({ mode: "detach" });

	return mainWindow;
}

function createPlayerWindow() {
	const display = pickPlayerDisplay();

	const playerWindow = new BrowserWindow({
		x: display.bounds.x,
		y: display.bounds.y,
		width: Math.min(1200, display.bounds.width),
		height: Math.min(800, display.bounds.height),
		icon,
		fullscreen: true,
		backgroundColor: "#000000",
		title: "GameMaster OS - Joueurs",
		webPreferences: baseWebPreferences(),
	});
	playerWindow.setMenuBarVisibility(false);
	hardenWindow(playerWindow);

	playerWindow.loadFile("src/html/secondWindow.html");
	if (isDev) playerWindow.webContents.openDevTools({ mode: "detach" });

	return playerWindow;
}

/**
 * Déplace la fenêtre joueurs (plein écran) sur un écran donné.
 */
function movePlayerWindowToDisplay(win, display) {
	if (!win || win.isDestroyed() || !display) return;

	const wasFullScreen = win.isFullScreen();
	const apply = () => {
		win.setBounds({
			x: display.bounds.x,
			y: display.bounds.y,
			width: Math.min(1200, display.bounds.width),
			height: Math.min(800, display.bounds.height),
		});
		win.setFullScreen(true);
	};

	if (wasFullScreen) {
		// Il faut sortir du plein écran pour changer d'écran sous Windows
		win.once("leave-full-screen", apply);
		win.setFullScreen(false);
		// Filet de sécurité si l'événement n'arrive pas
		setTimeout(() => {
			if (!win.isDestroyed() && !win.isFullScreen()) apply();
		}, 400);
	} else {
		apply();
	}
}

/**
 * Envoie la fenêtre joueurs sur l'écran suivant (cycle entre les écrans).
 */
function cyclePlayerWindowDisplay(win) {
	if (!win || win.isDestroyed()) return null;
	const displays = screen.getAllDisplays();
	if (displays.length < 2) return displays[0] || null;

	const current = screen.getDisplayMatching(win.getBounds());
	const index = displays.findIndex((d) => d.id === current.id);
	const next = displays[(index + 1) % displays.length];
	movePlayerWindowToDisplay(win, next);
	return next;
}

/**
 * Replace la fenêtre joueurs lorsqu'un écran est branché / débranché
 * (fréquent en salle : vidéoprojecteur allumé après le PC).
 */
function watchDisplayChanges(getPlayerWindow) {
	const relocate = (excludeId) => {
		const win = getPlayerWindow();
		if (!win || win.isDestroyed()) return;
		movePlayerWindowToDisplay(win, pickPlayerDisplay(excludeId));
	};

	screen.on("display-added", () => setTimeout(() => relocate(), 500));
	screen.on("display-removed", (_, oldDisplay) =>
		setTimeout(() => relocate(oldDisplay.id), 500),
	);
}

function createWindows() {
	return [createMainWindow(), createPlayerWindow()];
}

module.exports = {
	createWindows,
	// Conservé pour compatibilité : la logique est désormais unique
	createWindowsIf1Screen: createWindows,
	cyclePlayerWindowDisplay,
	watchDisplayChanges,
	isSafeExternalUrl,
};
