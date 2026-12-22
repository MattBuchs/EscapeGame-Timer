/**
 * GameSession - la partie en cours (processus principal).
 *
 * À côté du TimerEngine (le temps), elle garde ce qui fait une partie :
 *   - la salle et le nom de l'équipe
 *   - le compteur d'indices (et la limite de la salle)
 *   - le journal horodaté (lancement, pauses, ajustements, indices, fin...)
 *   - le résultat (victoire / défaite) une fois la partie terminée
 *
 * Reprise après plantage : tant qu'une partie est lancée, son état (timer
 * compris) est écrit dans data/session.json. Au démarrage suivant, si ce
 * fichier existe, le Game Master peut reprendre la partie là où elle en était.
 *
 * Classement : "Sauvegarder le temps" ajoute la partie terminée à
 * data/results.json (équipe, salle, temps, indices, journal).
 */
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");
const { EventEmitter } = require("events");
const { normalizeSchedule, dueItems } = require("./scheduler");

const SESSION_VERSION = 1;
const MAX_EVENTS = 600;
const MAX_RESULTS = 5000;
const MAX_TEAM_NAME = 60;
const MAX_HINT_LIMIT = 99;
const PERSIST_EVERY_MS = 2000;
// Au-delà, une "partie en cours" retrouvée au démarrage n'a plus de sens
const RECOVERY_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function readJson(filePath, fallback) {
	try {
		return JSON.parse(fs.readFileSync(filePath, "utf8"));
	} catch {
		return fallback;
	}
}

function writeJsonAtomic(filePath, data) {
	const tmp = `${filePath}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
	fs.renameSync(tmp, filePath);
}

function removeFile(filePath) {
	try {
		fs.unlinkSync(filePath);
	} catch {
		// absent : rien à faire
	}
}

const clampInt = (value, min, max, fallback = min) => {
	const n = Math.round(Number(value));
	return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const cleanText = (value, max) =>
	String(value ?? "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, max);

/**
 * Temps de jeu en secondes, identique à l'écran joueurs en pause :
 * durée prévue - temps restant (ou durée prévue + dépassement).
 */
function gameSeconds(state) {
	const initial = Math.round((state.initialDurationMs || 0) / 1000);
	const remaining = state.remainingMs || 0;
	if (state.isOvertime || remaining < 0) {
		return initial + Math.floor(Math.max(0, -remaining) / 1000);
	}
	return Math.max(0, initial - Math.ceil(remaining / 1000));
}

class GameSession extends EventEmitter {
	/**
	 * @param {import("./timerEngine")} timerEngine
	 * @param {object} [options]
	 * @param {string} [options.dataDir] dossier des données (tests) ; par défaut userData/data
	 */
	constructor(timerEngine, options = {}) {
		super();
		this.timerEngine = timerEngine;
		// Chargé à la demande : paths.js dépend d'Electron (absent dans les tests)
		const dataDir = options.dataDir || require("./paths").getDataPath();
		this.sessionFile = path.join(dataDir, "session.json");
		this.resultsFile = path.join(dataDir, "results.json");
		this.showHintsOnPlayer = true;
		this.lastPersistAt = 0;
		this.recovery = this._readRecovery();
		this.room = { id: null, name: "", hintLimit: 0 };
		this.schedule = [];
		this.teamName = "";
		this._clear();

		timerEngine.on("state", (state) => {
			// Pendant la partie, l'état est rafraîchi toutes les ~2 s : en cas de
			// plantage on perd au plus ces quelques secondes.
			if (state.status === "running") {
				this.checkSchedule(state);
				if (Date.now() - this.lastPersistAt >= PERSIST_EVERY_MS) this.persist();
			}
		});
		timerEngine.on("expired", () => this.log("timeUp"));
	}

	// --- Cycle de vie ---

	_clear() {
		this.id = null;
		this.startedAt = null;
		this.hints = 0;
		this.events = [];
		this.result = null;
		this.savedResultId = null;
		// Indices programmés : id -> "sent" | "skipped" | "pending"
		this.fired = {};
	}

	/** Une salle est ouverte (ou rouverte) : nouvelle partie, rien de lancé. */
	openRoom(room = {}) {
		this.room = {
			id: room.id != null ? String(room.id) : null,
			name: cleanText(room.name, 120),
			hintLimit: clampInt(room.hintLimit, 0, MAX_HINT_LIMIT, 0),
		};
		this.schedule = normalizeSchedule(room.schedule);
		this.teamName = "";
		this._clear();
		this.persist();
		this._emit();
	}

	// --- Indices programmés ---

	/** Liste modifiée dans « Modifier la salle » : prise en compte tout de suite. */
	setSchedule(list) {
		this.schedule = normalizeSchedule(list);
		this.persist();
		this._emit();
	}

	checkSchedule(state = this.timerEngine.snapshot()) {
		if (this.isEnded || !this.id) return;
		for (const item of dueItems(this.schedule, this.fired, state)) {
			if (item.mode === "auto") {
				this.fired[item.id] = "sent";
				this.emit("scheduled-send", item);
			} else {
				this.fired[item.id] = "pending";
				this.persist();
				this._emit();
				this.emit("scheduled-due", item);
			}
		}
	}

	/**
	 * Réponse du Game Master à une proposition : "send" ou "skip".
	 * Renvoie l'élément à envoyer (send) ou null.
	 */
	resolveScheduled(id, action) {
		const item = this.schedule.find((s) => s.id === id);
		if (!item || this.fired[id] !== "pending") return null;
		if (action === "send") {
			this.fired[id] = "sent";
			return item;
		}
		this.fired[id] = "skipped";
		this.log("scheduledSkipped", { text: item.text });
		return null;
	}

	/** Réinitialisation du timer : la partie repart de zéro dans la même salle. */
	reset() {
		this.teamName = "";
		this._clear();
		this.persist();
		this._emit();
	}

	get isEnded() {
		return !!this.result;
	}

	// --- Commandes du timer (appelées par les IPC) ---

	onStart(previousStatus) {
		if (!this.id) {
			this.id = crypto.randomUUID();
			this.startedAt = Date.now();
			this.log("start");
		} else if (previousStatus === "paused") {
			this.log("resume");
		}
		// Un indice « après 0 min » part dès le lancement, sans attendre le tic suivant
		this.checkSchedule();
	}

	onPause(previousStatus) {
		if (previousStatus === "running") this.log("pause");
	}

	onAdjust(deltaMs) {
		const delta = Math.round(Number(deltaMs) || 0);
		if (!delta) return;
		// Avant le lancement, ajuster revient à changer la durée : pas de journal
		if (!this.id) return;
		this.log("adjust", { deltaMs: delta });
	}

	// --- Indices ---

	addHint(text, extra = {}) {
		if (this.isEnded) return;
		this.hints = Math.min(999, this.hints + 1);
		this.log("hint", { text: cleanText(text, 500), count: this.hints, ...extra });
	}

	changeHints(delta) {
		if (this.isEnded) return;
		const next = clampInt(this.hints + (Number(delta) || 0), 0, 999, this.hints);
		if (next === this.hints) return;
		this.hints = next;
		this.log("hintCorrection", { count: this.hints });
	}

	setHintLimit(limit) {
		this.room.hintLimit = clampInt(limit, 0, MAX_HINT_LIMIT, 0);
		this.persist();
		this._emit();
	}

	setShowHintsOnPlayer(show) {
		this.showHintsOnPlayer = show !== false;
		this._emit();
	}

	setTeamName(name) {
		this.teamName = cleanText(name, MAX_TEAM_NAME);
		this.persist();
		this._emit();
	}

	/** Message envoyé sans le compter comme indice : simple trace dans le journal. */
	logMessage(text, extra = {}) {
		if (!this.id) return;
		this.log("message", { text: cleanText(text, 500), ...extra });
	}

	// --- Fin de partie ---

	end(outcome) {
		const state = this.timerEngine.snapshot();
		if (this.isEnded || state.status === "idle") return false;
		if (outcome !== "victory" && outcome !== "defeat") return false;

		this.timerEngine.pause();
		const finalState = this.timerEngine.snapshot();
		this.result = {
			outcome,
			gameSeconds: gameSeconds(finalState),
			remainingMs: finalState.remainingMs,
			isOvertime: !!finalState.isOvertime,
			isPreferenceTimer: !!finalState.isPreferenceTimer,
			endedAt: Date.now(),
		};
		this.log(outcome);
		return true;
	}

	/** Fin déclarée par erreur : on revient à la partie (en pause). */
	cancelEnd() {
		if (!this.isEnded) return false;
		this.result = null;
		this.savedResultId = null;
		this.log("endCancelled");
		return true;
	}

	// --- Journal ---

	log(type, data = {}) {
		if (!this.id && type !== "start") return;
		const state = this.timerEngine.snapshot();
		this.events.push({
			at: Date.now(),
			type,
			remainingMs: Math.round(state.remainingMs),
			isOvertime: !!state.isOvertime,
			...data,
		});
		if (this.events.length > MAX_EVENTS) {
			// On garde le début (lancement) et la fin du journal
			this.events.splice(1, this.events.length - MAX_EVENTS);
		}
		this.persist();
		this._emit();
	}

	// --- État public ---

	snapshot() {
		return {
			active: !!this.id,
			roomId: this.room.id,
			roomName: this.room.name,
			hintLimit: this.room.hintLimit,
			hints: this.hints,
			teamName: this.teamName,
			startedAt: this.startedAt,
			events: this.events,
			result: this.result,
			saved: !!this.savedResultId,
			showHintsOnPlayer: this.showHintsOnPlayer,
			scheduled: this.schedule.map((item) => ({ ...item, status: this.fired[item.id] || "upcoming" })),
		};
	}

	_emit() {
		this.emit("state", this.snapshot());
	}

	// --- Persistance / reprise après plantage ---

	persist() {
		this.lastPersistAt = Date.now();
		const timer = this.timerEngine.snapshot();
		try {
			if (!this.id || timer.status === "idle") {
				removeFile(this.sessionFile);
				return;
			}
			writeJsonAtomic(this.sessionFile, {
				version: SESSION_VERSION,
				savedAt: Date.now(),
				room: { ...this.room, schedule: this.schedule },
				session: {
					id: this.id,
					startedAt: this.startedAt,
					hints: this.hints,
					teamName: this.teamName,
					events: this.events,
					result: this.result,
					savedResultId: this.savedResultId,
					fired: this.fired,
				},
				timer: {
					status: timer.status,
					durationMs: timer.durationMs,
					initialDurationMs: timer.initialDurationMs,
					elapsedMs: timer.elapsedMs,
					isOvertime: timer.isOvertime,
					isPreferenceTimer: timer.isPreferenceTimer,
				},
			});
		} catch (error) {
			console.error("Impossible d'enregistrer la partie en cours :", error);
		}
	}

	/** Lit session.json au démarrage (avant toute partie). */
	_readRecovery() {
		const data = readJson(this.sessionFile, null);
		if (!data || data.version !== SESSION_VERSION) {
			if (data) removeFile(this.sessionFile);
			return null;
		}
		const { room, session, timer, savedAt } = data;
		const valid =
			room &&
			session &&
			timer &&
			typeof session.id === "string" &&
			(timer.status === "running" || timer.status === "paused") &&
			Number.isFinite(timer.durationMs) &&
			Number.isFinite(timer.initialDurationMs) &&
			Number.isFinite(timer.elapsedMs) &&
			Number.isFinite(savedAt) &&
			Date.now() - savedAt < RECOVERY_MAX_AGE_MS;
		if (!valid) {
			removeFile(this.sessionFile);
			return null;
		}
		return data;
	}

	/** Résumé de la partie interrompue, pour la question posée au Game Master. */
	getRecoveryInfo() {
		if (!this.recovery) return null;
		const { room, session, timer, savedAt } = this.recovery;
		const downtimeMs = Math.max(0, Date.now() - savedAt);
		// Si le timer tournait, les joueurs ont continué à jouer pendant la coupure
		const elapsedMs = timer.elapsedMs + (timer.status === "running" ? downtimeMs : 0);
		return {
			roomId: room.id,
			roomName: room.name,
			teamName: session.teamName || "",
			status: timer.status,
			ended: !!session.result,
			hints: session.hints || 0,
			remainingMs: timer.durationMs - elapsedMs,
			initialDurationMs: timer.initialDurationMs,
			isPreferenceTimer: !!timer.isPreferenceTimer,
			savedAt,
			downtimeMs,
		};
	}

	/** Reprend la partie interrompue : timer et session sont restaurés. */
	resumeRecovery() {
		const info = this.getRecoveryInfo();
		if (!info) return null;
		const { room, session, timer } = this.recovery;
		this.recovery = null;

		this.room = {
			id: room.id != null ? String(room.id) : null,
			name: cleanText(room.name, 120),
			hintLimit: clampInt(room.hintLimit, 0, MAX_HINT_LIMIT, 0),
		};
		this.schedule = normalizeSchedule(room.schedule);
		this.fired = session.fired && typeof session.fired === "object" ? { ...session.fired } : {};
		this.teamName = cleanText(session.teamName, MAX_TEAM_NAME);
		this.id = session.id;
		this.startedAt = Number(session.startedAt) || Date.now();
		this.hints = clampInt(session.hints, 0, 999, 0);
		this.events = Array.isArray(session.events) ? session.events.slice(-MAX_EVENTS) : [];
		this.result = session.result && typeof session.result === "object" ? session.result : null;
		this.savedResultId = session.savedResultId || null;

		this.timerEngine.restore({
			status: this.result ? "paused" : timer.status,
			durationMs: timer.durationMs,
			initialDurationMs: timer.initialDurationMs,
			elapsedMs: this.result
				? timer.elapsedMs
				: timer.elapsedMs + (timer.status === "running" ? info.downtimeMs : 0),
			isOvertime: !!timer.isOvertime,
			isPreferenceTimer: !!timer.isPreferenceTimer,
		});
		this.log("recovered", { downtimeMs: info.downtimeMs });
		return info;
	}

	discardRecovery() {
		this.recovery = null;
		removeFile(this.sessionFile);
	}

	/** Fermeture volontaire (confirmée) : la partie n'est pas à reprendre. */
	discard() {
		this._clear();
		removeFile(this.sessionFile);
	}

	// --- Classement / historique ---

	readResults() {
		const list = readJson(this.resultsFile, []);
		return Array.isArray(list) ? list.filter((r) => r && typeof r === "object") : [];
	}

	/**
	 * Enregistre la partie terminée. Un second clic met à jour la même ligne
	 * (ex. nom d'équipe corrigé) au lieu de créer un doublon.
	 */
	saveResult(teamName) {
		if (!this.result) return { ok: false, error: "notEnded" };
		if (teamName !== undefined) this.teamName = cleanText(teamName, MAX_TEAM_NAME);

		const adjustMs = this.events
			.filter((e) => e.type === "adjust")
			.reduce((sum, e) => sum + (Number(e.deltaMs) || 0), 0);

		const record = {
			id: this.savedResultId || crypto.randomUUID(),
			roomId: this.room.id,
			roomName: this.room.name,
			teamName: this.teamName,
			outcome: this.result.outcome,
			gameSeconds: this.result.gameSeconds,
			isPreferenceTimer: this.result.isPreferenceTimer,
			hints: this.hints,
			hintLimit: this.room.hintLimit,
			adjustMs,
			startedAt: this.startedAt,
			endedAt: this.result.endedAt,
			events: this.events,
		};

		try {
			const list = this.readResults().filter((r) => r.id !== record.id);
			list.push(record);
			while (list.length > MAX_RESULTS) list.shift();
			writeJsonAtomic(this.resultsFile, list);
		} catch (error) {
			console.error("Impossible d'enregistrer le résultat :", error);
			return { ok: false, error: "writeFailed" };
		}

		const firstSave = !this.savedResultId;
		this.savedResultId = record.id;
		if (firstSave) this.log("saved", { teamName: this.teamName });
		else {
			this.persist();
			this._emit();
		}
		return { ok: true, record };
	}

	deleteResult(id) {
		const list = this.readResults();
		const next = list.filter((r) => r.id !== id);
		if (next.length === list.length) return false;
		writeJsonAtomic(this.resultsFile, next);
		if (this.savedResultId === id) {
			this.savedResultId = null;
			this._emit();
		}
		return true;
	}
}

GameSession.gameSeconds = gameSeconds;
module.exports = GameSession;
