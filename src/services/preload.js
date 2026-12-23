/**
 * Preload script - runs with Node access in an isolated context.
 * Exposes a small, whitelisted API to the renderer instead of giving it
 * full Node integration (require, fs, child_process, etc. would otherwise
 * be reachable from any page script, including an injected/XSS one).
 */
const { contextBridge, ipcRenderer, shell, webFrame, webUtils } = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const INVOKE_CHANNELS = [
	"session-get",
	"scheduled-resolve",
	"update-get-state",
	"update-check",
	"update-download",
	"update-install",
	"update-set-auto",
	"game-end",
	"game-end-cancel",
	"results-save",
	"results-list",
	"results-delete",
	"session-export-log",
	"session-recovery-get",
	"session-recovery-resume",
	"session-recovery-discard",
	"get-public-path",
	"get-public-url",
	"get-data-path",
	"get-locales-path",
	"get-user-sounds-path",
	"get-current-theme",
	"get-installer-language",
	"get-app-config",
	"open-file-dialog",
	"get-logo-settings",
	"list-sound-files",
	"resolve-sound-url",
	"save-sound-file",
	"delete-user-sound",
	"save-custom-logo",
	"delete-custom-logo",
	"timer-get-state",
	"get-current-message",
	"player-window-next-display",
	"get-display-count",
	"backup-export",
	"backup-import",
	"backup-sounds-info",
];

const SYNC_CHANNELS = [
	"get-data-path-sync",
	"get-locales-path-sync",
	"get-app-config-sync",
	"get-fs-roots-sync",
];

const SEND_CHANNELS = [
	"session-hints-change",
	"session-set-schedule",
	"session-set-hint-limit",
	"session-set-show-hints",
	"session-set-team",
	"timer-load",
	"timer-start",
	"timer-pause",
	"timer-toggle",
	"timer-reset",
	"timer-adjust",
	"send-message",
	"clear-message",
	"update-preference",
	"change-theme",
	"language-changed",
	"update-logo-visibility",
	"update-custom-logo",
	"reload-second-window",
	"open-external-url",
];

const RECEIVE_CHANNELS = [
	"session-state",
	"scheduled-fired",
	"scheduled-due",
	"update-state",
	"timer-state",
	"timer-expired",
	"send-message",
	"clear-message",
	"change-theme",
	"language-changed",
	"logo-visibility-updated",
	"custom-logo-updated",
	"download-progress",
	"ui-zoom-step",
];

function assertChannel(list, channel) {
	if (!list.includes(channel)) {
		throw new Error(`IPC channel not allowed: ${channel}`);
	}
}

// --- Accès disque limité ---
// Le renderer ne peut lire que dans les dossiers de l'application et écrire
// que dans le dossier des données utilisateur. Un script injecté ne peut donc
// plus lire ou modifier n'importe quel fichier du PC.
const fsRoots = ipcRenderer.sendSync("get-fs-roots-sync") || {
	writable: [],
	readable: [],
};
const normalize = (p) => path.resolve(String(p)).toLowerCase();
const isInside = (p, roots) => {
	const target = normalize(p);
	return roots.some((root) => {
		const base = normalize(root);
		return target === base || target.startsWith(base + path.sep);
	});
};
const assertReadable = (p) => {
	if (!isInside(p, [...fsRoots.writable, ...fsRoots.readable])) {
		throw new Error(`Read access denied: ${p}`);
	}
	return p;
};
const assertWritable = (p) => {
	if (!isInside(p, fsRoots.writable)) {
		throw new Error(`Write access denied: ${p}`);
	}
	return p;
};

contextBridge.exposeInMainWorld("electron", {
	// Zoom de l'interface (fenêtre Game Master), borné à 80 % – 160 %
	zoom: {
		get: () => webFrame.getZoomFactor(),
		set: (factor) => {
			const value = Math.min(1.6, Math.max(0.8, Number(factor) || 1));
			webFrame.setZoomFactor(value);
			return value;
		},
	},
	ipcRenderer: {
		invoke: (channel, ...args) => {
			assertChannel(INVOKE_CHANNELS, channel);
			return ipcRenderer.invoke(channel, ...args);
		},
		send: (channel, ...args) => {
			assertChannel(SEND_CHANNELS, channel);
			ipcRenderer.send(channel, ...args);
		},
		sendSync: (channel, ...args) => {
			assertChannel(SYNC_CHANNELS, channel);
			return ipcRenderer.sendSync(channel, ...args);
		},
		on: (channel, listener) => {
			assertChannel(RECEIVE_CHANNELS, channel);
			ipcRenderer.on(channel, listener);
		},
		removeListener: (channel, listener) => {
			assertChannel(RECEIVE_CHANNELS, channel);
			ipcRenderer.removeListener(channel, listener);
		},
	},
	// Chemin d'un fichier glissé-déposé (File.path n'existe plus depuis Electron 32)
	files: {
		getPath: (file) => {
			try {
				return webUtils.getPathForFile(file) || "";
			} catch {
				return "";
			}
		},
	},
	shell: {
		openExternal: (url) => {
			// Seuls les liens web / mail peuvent être ouverts depuis le renderer
			if (/^(https?:|mailto:)/i.test(String(url))) {
				return shell.openExternal(url);
			}
			return Promise.reject(new Error("URL not allowed"));
		},
	},
	fs: {
		existsSync: (p) => isInside(p, [...fsRoots.writable, ...fsRoots.readable]) && fs.existsSync(p),
		readFileSync: (p, options) => fs.readFileSync(assertReadable(p), options),
		readdirSync: (p) => fs.readdirSync(assertReadable(p)),
		writeFileSync: (p, data, options) =>
			fs.writeFileSync(assertWritable(p), data, options),
		renameSync: (src, dest) =>
			fs.renameSync(assertWritable(src), assertWritable(dest)),
		mkdirSync: (p, options) => fs.mkdirSync(assertWritable(p), options),
	},
	path: {
		join: (...segments) => path.join(...segments),
		basename: (p, ext) => path.basename(p, ext),
		extname: (p) => path.extname(p),
		dirname: (p) => path.dirname(p),
	},
	os: {
		hostname: () => os.hostname(),
		platform: () => os.platform(),
		arch: () => os.arch(),
		cpus: () => os.cpus(),
	},
	// Fonctions qui renvoient des chaînes : contextBridge ne transmet pas les
	// méthodes des objets Node (createHash(...).update n'existait pas côté page,
	// ce qui faisait échouer l'activation des licences).
	crypto: {
		sha256Hex: (data) =>
			crypto.createHash("sha256").update(String(data)).digest("hex"),
		hmacSha256Hex: (key, data) =>
			crypto.createHmac("sha256", String(key)).update(String(data)).digest("hex"),
		safeEqual: (a, b) => {
			const x = Buffer.from(String(a));
			const y = Buffer.from(String(b));
			return x.length === y.length && crypto.timingSafeEqual(x, y);
		},
	},
});
