/**
 * Preload script - runs with Node access in an isolated context.
 * Exposes a small, whitelisted API to the renderer instead of giving it
 * full Node integration (require, fs, child_process, etc. would otherwise
 * be reachable from any page script, including an injected/XSS one).
 */
const { contextBridge, ipcRenderer, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const INVOKE_CHANNELS = [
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
];

const SYNC_CHANNELS = [
	"get-data-path-sync",
	"get-locales-path-sync",
	"get-app-config-sync",
];

const SEND_CHANNELS = [
	"play-timer",
	"stop-timer",
	"reset-timer",
	"send-message",
	"clear-message",
	"update-preference",
	"load-timer",
	"change-theme",
	"language-changed",
	"update-logo-visibility",
	"update-custom-logo",
	"reload-second-window",
	"open-external-url",
];

const RECEIVE_CHANNELS = [
	"play-timer",
	"stop-timer",
	"reset-timer",
	"send-message",
	"clear-message",
	"update-preference",
	"load-timer",
	"change-theme",
	"language-changed",
	"logo-visibility-updated",
	"custom-logo-updated",
	"download-progress",
];

function assertChannel(list, channel) {
	if (!list.includes(channel)) {
		throw new Error(`IPC channel not allowed: ${channel}`);
	}
}

contextBridge.exposeInMainWorld("electron", {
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
			ipcRenderer.removeListener(channel, listener);
		},
	},
	shell: {
		openExternal: (url) => shell.openExternal(url),
	},
	fs: {
		existsSync: (p) => fs.existsSync(p),
		readFileSync: (p, options) => fs.readFileSync(p, options),
		writeFileSync: (p, data, options) => fs.writeFileSync(p, data, options),
		readdirSync: (p) => fs.readdirSync(p),
		readdir: (p, callback) => fs.readdir(p, callback),
		statSync: (p) => fs.statSync(p),
		copyFileSync: (src, dest) => fs.copyFileSync(src, dest),
		unlinkSync: (p) => fs.unlinkSync(p),
		mkdirSync: (p, options) => fs.mkdirSync(p, options),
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
	crypto: {
		createHmac: (algo, key) => crypto.createHmac(algo, key),
		createHash: (algo) => crypto.createHash(algo),
		timingSafeEqual: (a, b) => crypto.timingSafeEqual(a, b),
		createCipheriv: (...cipherArgs) => crypto.createCipheriv(...cipherArgs),
		createDecipheriv: (...cipherArgs) =>
			crypto.createDecipheriv(...cipherArgs),
		scryptSync: (...scryptArgs) => crypto.scryptSync(...scryptArgs),
		randomBytes: (size) => crypto.randomBytes(size),
	},
});
