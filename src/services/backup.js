/**
 * Sauvegarde / restauration des données (processus principal).
 *
 * Export : un fichier .json qui contient toutes les salles (avec leurs phrases,
 * y compris celles masquées par la licence gratuite) et les préférences.
 * En option, les sons importés par l'utilisateur (mp3…) sont inclus dans le
 * fichier (encodés en base64) : le fichier est alors plus lourd.
 * Import : accepte ce fichier, ou directement un ancien rooms.json.
 *   - les sons inclus sont remis en place ; un son déjà présent n'est jamais écrasé
 *   - le fichier est entièrement vérifié avant toute écriture
 *   - le Game Master confirme après avoir vu un résumé
 *   - les données actuelles sont copiées dans data/backups/ avant d'être remplacées
 *   - refusé pendant une partie (timer lancé ou en pause)
 */
const fs = require("fs");
const path = require("path");
const { getDataPath, getUserSoundsPath } = require("./paths");
const config = require("../config");

const FORMAT = "gamemaster-os-backup";
const FORMAT_VERSION = 1;
// Une sauvegarde avec sons peut être lourde ; au-delà, la lecture en mémoire
// devient risquée
const MAX_FILE_SIZE = 300 * 1024 * 1024;
const SOUND_CATEGORIES = ["end_timer", "notification", "ambient"];
const AUDIO_FILE = /\.(mp3|wav|ogg|m4a|flac)$/i;

// Préférences transportables d'un poste à l'autre (pas l'écran joueurs ni le
// chemin du logo, propres à chaque machine)
const PORTABLE_SETTINGS = [
	"language",
	"theme",
	"preferenceTimer",
	"hideSecondWindowLogo",
	"uiZoom",
	"showHintsOnPlayer",
	"cockpitHidden",
];
const MAX_RESULTS = 5000;

const TEXTS = {
	fr: {
		exportTitle: "Exporter une sauvegarde",
		importTitle: "Importer une sauvegarde",
		filterName: "Sauvegarde GameMaster OS",
		confirmButtons: ["Importer", "Annuler"],
		confirmMessage: "Remplacer les données actuelles par cette sauvegarde ?",
		confirmDetail: (s) =>
			`La sauvegarde contient ${s.rooms} salle(s), ${s.phrases} phrase(s)` +
			(s.sounds ? ` et ${s.sounds} fichier(s) audio` : "") +
			(s.results ? `, ${s.results} partie(s) du classement` : "") +
			(s.exportedAt ? `, exportée le ${s.exportedAt}` : "") +
			".\n\nVos salles actuelles seront remplacées. Une copie de sécurité " +
			"est faite automatiquement avant l'import." +
			(s.sounds
				? "\nLes sons que vous avez déjà ne sont jamais écrasés."
				: ""),
	},
	en: {
		exportTitle: "Export a backup",
		importTitle: "Import a backup",
		filterName: "GameMaster OS backup",
		confirmButtons: ["Import", "Cancel"],
		confirmMessage: "Replace the current data with this backup?",
		confirmDetail: (s) =>
			`The backup contains ${s.rooms} room(s), ${s.phrases} phrase(s)` +
			(s.sounds ? ` and ${s.sounds} audio file(s)` : "") +
			(s.results ? `, ${s.results} leaderboard game(s)` : "") +
			(s.exportedAt ? `, exported on ${s.exportedAt}` : "") +
			".\n\nYour current rooms will be replaced. A safety copy is made " +
			"automatically before importing." +
			(s.sounds ? "\nSounds you already have are never overwritten." : ""),
	},
};

class BackupError extends Error {
	constructor(code) {
		super(code);
		this.code = code;
	}
}

function readJson(filePath, fallback) {
	try {
		return JSON.parse(fs.readFileSync(filePath, "utf8"));
	} catch {
		return fallback;
	}
}

/** Écriture atomique : fichier temporaire puis renommage. */
function writeJsonAtomic(filePath, data) {
	const tmp = `${filePath}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
	fs.renameSync(tmp, filePath);
}

function stamp(date = new Date()) {
	const p = (n) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}-${p(date.getMinutes())}`;
}

function language() {
	const settings = readJson(getDataPath("settings.json"), {});
	return settings.language === "fr" ? "fr" : "en";
}

const toNumber = (value, min, max) => {
	const n = Number(value);
	return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : null;
};

/**
 * Vérifie et nettoie la liste des salles. Lève BackupError("invalid") si le
 * contenu n'est pas exploitable. Les champs inconnus sont conservés.
 */
function sanitizeRooms(rooms) {
	if (!Array.isArray(rooms) || rooms.length === 0) {
		throw new BackupError("invalid");
	}

	const usedIds = new Set();
	let nextId = 1;
	const newId = () => {
		while (usedIds.has(`btn-room_${nextId}`)) nextId++;
		return `btn-room_${nextId}`;
	};

	const cleaned = rooms.map((room) => {
		if (!room || typeof room !== "object" || Array.isArray(room)) {
			throw new BackupError("invalid");
		}
		const name = typeof room.name === "string" ? room.name.trim() : "";
		const hours = toNumber(room.hours, 0, 23);
		const minutes = toNumber(room.minutes, 0, 59);
		if (!name || hours === null || minutes === null) {
			throw new BackupError("invalid");
		}

		const phrases = Array.isArray(room.phrases)
			? room.phrases
					.map((p) => (typeof p === "string" ? { text: p } : p))
					.filter(
						(p) =>
							p &&
							typeof p === "object" &&
							typeof p.text === "string" &&
							p.text.trim(),
					)
			: [];

		const sound = (v) => (typeof v === "string" && v ? path.basename(v) : null);

		return {
			...room,
			name,
			hours,
			minutes,
			end_timer_sound: sound(room.end_timer_sound),
			notification_sound: sound(room.notification_sound),
			ambient_sound: sound(room.ambient_sound),
			phrases,
		};
	});

	// Identifiants uniques (deux salles avec le même id se mélangeraient)
	cleaned.forEach((room) => {
		if (typeof room.id !== "string" || !room.id || usedIds.has(room.id)) {
			room.id = null;
		} else {
			usedIds.add(room.id);
		}
	});
	cleaned.forEach((room) => {
		if (!room.id) {
			room.id = newId();
			usedIds.add(room.id);
		}
	});

	return cleaned;
}

/** Sons importés par l'utilisateur (les sons fournis avec l'app n'en font pas partie). */
function listUserSounds() {
	const sounds = [];
	for (const category of SOUND_CATEGORIES) {
		const dir = getUserSoundsPath(category);
		let names = [];
		try {
			names = fs.readdirSync(dir);
		} catch {
			names = [];
		}
		for (const name of names) {
			if (!AUDIO_FILE.test(name)) continue;
			const filePath = path.join(dir, name);
			try {
				const stat = fs.statSync(filePath);
				if (stat.isFile()) sounds.push({ category, name, path: filePath, size: stat.size });
			} catch {
				/* fichier disparu entre-temps */
			}
		}
	}
	return sounds;
}

/** Vérifie les sons embarqués dans une sauvegarde. */
function sanitizeSounds(sounds) {
	if (sounds === undefined || sounds === null) return [];
	if (!Array.isArray(sounds)) throw new BackupError("invalid");
	return sounds.map((sound) => {
		const category = sound?.category;
		const name = typeof sound?.name === "string" ? path.basename(sound.name) : "";
		if (
			!SOUND_CATEGORIES.includes(category) ||
			!AUDIO_FILE.test(name) ||
			typeof sound.data !== "string" ||
			!/^[A-Za-z0-9+/=\s]+$/.test(sound.data)
		) {
			throw new BackupError("invalid");
		}
		const buffer = Buffer.from(sound.data, "base64");
		if (buffer.length === 0) throw new BackupError("invalid");
		return { category, name, buffer };
	});
}

/** Lit un fichier de sauvegarde (nouveau format ou ancien rooms.json). */
/** Parties du classement : on ne garde que des entrées exploitables. */
function sanitizeResults(results) {
	if (!Array.isArray(results)) return [];
	return results
		.filter(
			(r) =>
				r &&
				typeof r === "object" &&
				typeof r.id === "string" &&
				r.id &&
				(r.outcome === "victory" || r.outcome === "defeat") &&
				Number.isFinite(Number(r.gameSeconds)),
		)
		.slice(-MAX_RESULTS);
}

function parseBackupFile(filePath) {
	const stat = fs.statSync(filePath);
	if (stat.size > MAX_FILE_SIZE) throw new BackupError("tooLarge");

	let data;
	try {
		data = JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
	} catch {
		throw new BackupError("invalid");
	}

	if (Array.isArray(data)) {
		return { rooms: sanitizeRooms(data), settings: null, exportedAt: null, sounds: [], results: [] };
	}
	if (data && data.format === FORMAT) {
		const settings =
			data.settings && typeof data.settings === "object"
				? Object.fromEntries(
						PORTABLE_SETTINGS.filter((k) => k in data.settings).map((k) => [
							k,
							data.settings[k],
						]),
					)
				: null;
		return {
			rooms: sanitizeRooms(data.rooms),
			sounds: sanitizeSounds(data.sounds),
			results: sanitizeResults(data.results),
			settings,
			exportedAt: typeof data.exportedAt === "string" ? data.exportedAt : null,
		};
	}
	throw new BackupError("invalid");
}

function registerBackupHandlers({ ipcMain, dialog, getMainWindow, timerEngine }) {
	// Pour l'option « inclure les sons » : combien de fichiers, quel poids
	ipcMain.handle("backup-sounds-info", () => {
		const sounds = listUserSounds();
		return {
			count: sounds.length,
			bytes: sounds.reduce((total, s) => total + s.size, 0),
		};
	});

	ipcMain.handle("backup-export", async (_, exportOptions = {}) => {
		const includeSounds = Boolean(exportOptions && exportOptions.includeSounds);
		const t = TEXTS[language()];
		const parent = getMainWindow();
		const options = {
			title: t.exportTitle,
			defaultPath: `gamemaster-sauvegarde_${stamp()}.json`,
			filters: [{ name: t.filterName, extensions: ["json"] }],
		};
		const result = parent
			? await dialog.showSaveDialog(parent, options)
			: await dialog.showSaveDialog(options);
		if (result.canceled || !result.filePath) return { ok: false, canceled: true };

		try {
			// Fichier brut : contient aussi ce que la licence gratuite masque
			const rooms = readJson(getDataPath("rooms.json"), []);
			const settings = readJson(getDataPath("settings.json"), {});
			const payload = {
				format: FORMAT,
				formatVersion: FORMAT_VERSION,
				appVersion: config.APP_VERSION,
				exportedAt: new Date().toISOString(),
				rooms: Array.isArray(rooms) ? rooms : [],
				// Classement (parties sauvegardées en fin de partie)
				results: sanitizeResults(readJson(getDataPath("results.json"), [])),
				settings: Object.fromEntries(
					PORTABLE_SETTINGS.filter((k) => k in settings).map((k) => [
						k,
						settings[k],
					]),
				),
			};
			let soundCount = 0;
			if (includeSounds) {
				payload.sounds = listUserSounds().map((sound) => ({
					category: sound.category,
					name: sound.name,
					data: fs.readFileSync(sound.path).toString("base64"),
				}));
				soundCount = payload.sounds.length;
			}
			// Sans indentation quand il y a des sons : le fichier reste lisible
			// par l'app et nettement plus léger
			fs.writeFileSync(
				result.filePath,
				includeSounds ? JSON.stringify(payload) : JSON.stringify(payload, null, 2),
				"utf8",
			);
			return {
				ok: true,
				fileName: path.basename(result.filePath),
				rooms: payload.rooms.length,
				sounds: soundCount,
			};
		} catch (error) {
			console.error("Export de la sauvegarde impossible :", error);
			return { ok: false, error: "writeFailed" };
		}
	});

	ipcMain.handle("backup-import", async () => {
		const status = timerEngine?.snapshot().status;
		if (status === "running" || status === "paused") {
			return { ok: false, error: "gameRunning" };
		}

		const lang = language();
		const t = TEXTS[lang];
		const parent = getMainWindow();
		const openOptions = {
			title: t.importTitle,
			properties: ["openFile"],
			filters: [{ name: t.filterName, extensions: ["json"] }],
		};
		const picked = parent
			? await dialog.showOpenDialog(parent, openOptions)
			: await dialog.showOpenDialog(openOptions);
		if (picked.canceled || !picked.filePaths[0]) {
			return { ok: false, canceled: true };
		}

		let backup;
		try {
			backup = parseBackupFile(picked.filePaths[0]);
		} catch (error) {
			return { ok: false, error: error.code || "invalid" };
		}

		const summary = {
			rooms: backup.rooms.length,
			phrases: backup.rooms.reduce((n, r) => n + r.phrases.length, 0),
			sounds: backup.sounds.length,
			results: backup.results.length,
			exportedAt: backup.exportedAt
				? new Date(backup.exportedAt).toLocaleString(lang === "fr" ? "fr-FR" : "en-GB")
				: null,
		};

		const confirmOptions = {
			type: "warning",
			buttons: t.confirmButtons,
			defaultId: 1,
			cancelId: 1,
			title: "GameMaster OS",
			message: t.confirmMessage,
			detail: t.confirmDetail(summary),
		};
		const choice = parent
			? await dialog.showMessageBox(parent, confirmOptions)
			: await dialog.showMessageBox(confirmOptions);
		if (choice.response !== 0) return { ok: false, canceled: true };

		try {
			// Copie de sécurité des données actuelles
			const backupsDir = getDataPath("backups");
			fs.mkdirSync(backupsDir, { recursive: true });
			const roomsPath = getDataPath("rooms.json");
			const settingsPath = getDataPath("settings.json");
			const resultsPath = getDataPath("results.json");
			const safetyName = `avant-import_${stamp()}.json`;
			fs.writeFileSync(
				path.join(backupsDir, safetyName),
				JSON.stringify(
					{
						format: FORMAT,
						formatVersion: FORMAT_VERSION,
						appVersion: config.APP_VERSION,
						exportedAt: new Date().toISOString(),
						rooms: readJson(roomsPath, []),
						settings: readJson(settingsPath, {}),
						results: readJson(resultsPath, []),
					},
					null,
					2,
				),
				"utf8",
			);

			writeJsonAtomic(roomsPath, backup.rooms);
			if (backup.settings && Object.keys(backup.settings).length) {
				writeJsonAtomic(settingsPath, {
					...readJson(settingsPath, {}),
					...backup.settings,
				});
			}

			// Classement : les parties importées s'ajoutent à celles déjà présentes
			if (backup.results.length) {
				const current = sanitizeResults(readJson(resultsPath, []));
				const known = new Set(current.map((r) => r.id));
				const merged = current.concat(backup.results.filter((r) => !known.has(r.id)));
				merged.sort((a, b) => (Number(a.endedAt) || 0) - (Number(b.endedAt) || 0));
				writeJsonAtomic(resultsPath, merged.slice(-MAX_RESULTS));
			}

			// Sons : on ne remplace jamais un fichier déjà présent
			let soundsRestored = 0;
			let soundsSkipped = 0;
			for (const sound of backup.sounds) {
				const dir = getUserSoundsPath(sound.category);
				fs.mkdirSync(dir, { recursive: true });
				const target = path.join(dir, sound.name);
				if (fs.existsSync(target)) {
					soundsSkipped++;
					continue;
				}
				fs.writeFileSync(target, sound.buffer);
				soundsRestored++;
			}

			return {
				ok: true,
				...summary,
				soundsRestored,
				soundsSkipped,
				safetyCopy: safetyName,
			};
		} catch (error) {
			console.error("Import de la sauvegarde impossible :", error);
			return { ok: false, error: "writeFailed" };
		}
	});
}

module.exports = { registerBackupHandlers, parseBackupFile, sanitizeRooms, listUserSounds };
