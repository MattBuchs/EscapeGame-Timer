/**
 * IPC de la partie en cours : indices, fin de partie, équipe, journal,
 * classement et reprise après plantage. Voir gameSession.js.
 */
const fs = require("fs");
const { getDataPath } = require("./paths");

const TEXTS = {
	fr: {
		exportTitle: "Exporter le journal de partie",
		filterName: "Fichier texte",
		header: "Journal de partie",
		room: "Salle",
		team: "Équipe",
		noTeam: "(sans nom)",
		date: "Date",
		result: "Résultat",
		victory: "Victoire",
		defeat: "Défaite",
		inProgress: "Partie non terminée",
		gameTime: "Temps de jeu",
		hints: "Indices",
		adjustments: "Ajustements du temps",
		remaining: "restant",
		events: {
			start: "Lancement de la partie",
			pause: "Pause",
			resume: "Reprise",
			adjust: "Temps ajusté : {delta}",
			hint: "Indice n°{count} : {text}",
			hintScheduled: "Indice programmé n°{count} : {text}",
			messageScheduled: "Message programmé : {text}",
			scheduledSkipped: "Indice programmé ignoré : {text}",
			hintCorrection: "Compteur d'indices corrigé : {count}",
			message: "Message : {text}",
			timeUp: "Temps écoulé",
			victory: "Victoire",
			defeat: "Défaite",
			endCancelled: "Fin de partie annulée",
			recovered: "Partie reprise après une interruption de {downtime}",
			saved: "Temps sauvegardé",
		},
	},
	en: {
		exportTitle: "Export game log",
		filterName: "Text file",
		header: "Game log",
		room: "Room",
		team: "Team",
		noTeam: "(no name)",
		date: "Date",
		result: "Result",
		victory: "Victory",
		defeat: "Defeat",
		inProgress: "Game not finished",
		gameTime: "Game time",
		hints: "Hints",
		adjustments: "Time adjustments",
		remaining: "left",
		events: {
			start: "Game started",
			pause: "Paused",
			resume: "Resumed",
			adjust: "Time adjusted: {delta}",
			hint: "Hint #{count}: {text}",
			hintScheduled: "Scheduled hint #{count}: {text}",
			messageScheduled: "Scheduled message: {text}",
			scheduledSkipped: "Scheduled hint skipped: {text}",
			hintCorrection: "Hint counter corrected: {count}",
			message: "Message: {text}",
			timeUp: "Time is up",
			victory: "Victory",
			defeat: "Defeat",
			endCancelled: "End of game cancelled",
			recovered: "Game resumed after a {downtime} interruption",
			saved: "Time saved",
		},
	},
};

function language() {
	try {
		const settings = JSON.parse(fs.readFileSync(getDataPath("settings.json"), "utf8"));
		return settings.language === "fr" ? "fr" : "en";
	} catch {
		return "fr";
	}
}

const pad = (n) => String(n).padStart(2, "0");

function clock(totalSeconds) {
	const s = Math.max(0, Math.floor(totalSeconds));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

function remainingLabel(event) {
	const ms = Number(event.remainingMs) || 0;
	if (event.isOvertime || ms < 0) return `+${clock(Math.floor(Math.abs(ms) / 1000))}`;
	return clock(Math.ceil(ms / 1000));
}

function minutesLabel(deltaMs) {
	const minutes = Math.round((Number(deltaMs) || 0) / 60000);
	return `${minutes > 0 ? "+" : "−"}${Math.abs(minutes)} min`;
}

function fill(template, params) {
	return template.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? "").toString());
}

function eventText(event, t) {
	const type =
		event.scheduled && (event.type === "hint" || event.type === "message") ? `${event.type}Scheduled` : event.type;
	const template = t.events[type] || event.type;
	return fill(template, {
		count: event.count ?? "",
		text: event.text ?? "",
		delta: minutesLabel(event.deltaMs),
		downtime: clock(Math.round((Number(event.downtimeMs) || 0) / 1000)),
	});
}

/** Journal lisible (fichier .txt) d'une partie en cours ou sauvegardée. */
function buildLogText(game, t, lang) {
	const date = new Date(game.startedAt || Date.now());
	const locale = lang === "fr" ? "fr-FR" : "en-GB";
	// Typographie : « Salle : » en français, "Room:" en anglais
	const sep = lang === "fr" ? " : " : ": ";
	const lines = [
		`GameMaster OS — ${t.header}`,
		"",
		`${t.room}${sep}${game.roomName || "—"}`,
		`${t.team}${sep}${game.teamName || t.noTeam}`,
		`${t.date}${sep}${date.toLocaleDateString(locale)} ${date.toLocaleTimeString(locale)}`,
	];
	if (game.outcome) {
		lines.push(`${t.result}${sep}${t[game.outcome]}`);
		lines.push(`${t.gameTime}${sep}${clock(game.gameSeconds)}`);
	} else {
		lines.push(`${t.result}${sep}${t.inProgress}`);
	}
	lines.push(
		`${t.hints}${sep}${game.hints}${game.hintLimit ? ` / ${game.hintLimit}` : ""}`,
	);
	if (game.adjustMs) lines.push(`${t.adjustments}${sep}${minutesLabel(game.adjustMs)}`);
	lines.push("", "—".repeat(40), "");

	(game.events || []).forEach((event) => {
		const at = new Date(event.at).toLocaleTimeString(locale);
		const overtime = event.isOvertime || Number(event.remainingMs) < 0;
		const chrono = overtime ? remainingLabel(event) : `${remainingLabel(event)} ${t.remaining}`;
		lines.push(`${at}  [${chrono}]  ${eventText(event, t)}`);
	});
	return lines.join("\r\n") + "\r\n";
}

function safeFilePart(value) {
	return String(value || "")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-zA-Z0-9_-]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
}

function registerSessionHandlers({
	ipcMain,
	dialog,
	getMainWindow,
	sendToAll,
	sendToMain,
	sendPlayerMessage,
	gameSession,
	timerEngine,
}) {
	gameSession.on("state", (state) => sendToAll("session-state", state));

	// --- Indices programmés ---
	const deliverScheduled = (item) => {
		sendPlayerMessage(item.text, { countAsHint: item.countAsHint, scheduled: true });
		// Le Game Master voit le message partir (aperçu, son, notification)
		sendToMain("scheduled-fired", item);
	};
	gameSession.on("scheduled-send", deliverScheduled);
	gameSession.on("scheduled-due", (item) => sendToMain("scheduled-due", item));
	ipcMain.on("session-set-schedule", (_, list) => gameSession.setSchedule(list));
	ipcMain.handle("scheduled-resolve", (_, id, action) => {
		const item = gameSession.resolveScheduled(String(id), action === "send" ? "send" : "skip");
		if (item) deliverScheduled(item);
		return !!item;
	});

	// Préférence d'affichage lue au démarrage
	try {
		const settings = JSON.parse(fs.readFileSync(getDataPath("settings.json"), "utf8"));
		gameSession.setShowHintsOnPlayer(settings.showHintsOnPlayer !== false);
	} catch {
		// réglage par défaut
	}

	ipcMain.handle("session-get", () => gameSession.snapshot());

	// --- Indices ---
	ipcMain.on("session-hints-change", (_, delta) => gameSession.changeHints(delta));
	ipcMain.on("session-set-hint-limit", (_, limit) => gameSession.setHintLimit(limit));
	ipcMain.on("session-set-show-hints", (_, show) => gameSession.setShowHintsOnPlayer(show));
	ipcMain.on("session-set-team", (_, name) => gameSession.setTeamName(name));

	// --- Fin de partie ---
	ipcMain.handle("game-end", (_, outcome) => gameSession.end(outcome));
	ipcMain.handle("game-end-cancel", () => gameSession.cancelEnd());

	// --- Classement ---
	ipcMain.handle("results-save", (_, teamName) => gameSession.saveResult(teamName));
	ipcMain.handle("results-list", () => gameSession.readResults());
	ipcMain.handle("results-delete", (_, id) => gameSession.deleteResult(String(id)));

	// --- Journal ---
	ipcMain.handle("session-export-log", async (_, resultId) => {
		const lang = language();
		const t = TEXTS[lang];
		let game;
		if (resultId) {
			game = gameSession.readResults().find((r) => r.id === resultId);
		} else {
			const s = gameSession.snapshot();
			game = {
				roomName: s.roomName,
				teamName: s.teamName,
				startedAt: s.startedAt,
				outcome: s.result ? s.result.outcome : null,
				gameSeconds: s.result ? s.result.gameSeconds : 0,
				hints: s.hints,
				hintLimit: s.hintLimit,
				adjustMs: s.events
					.filter((e) => e.type === "adjust")
					.reduce((sum, e) => sum + (Number(e.deltaMs) || 0), 0),
				events: s.events,
			};
		}
		if (!game || !Array.isArray(game.events) || game.events.length === 0) {
			return { ok: false, error: "empty" };
		}

		const d = new Date(game.startedAt || Date.now());
		const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
		const name = [
			lang === "fr" ? "journal" : "game-log",
			safeFilePart(game.roomName),
			safeFilePart(game.teamName),
			stamp,
		]
			.filter(Boolean)
			.join("_");

		const parent = getMainWindow();
		const options = {
			title: t.exportTitle,
			defaultPath: `${name}.txt`,
			filters: [{ name: t.filterName, extensions: ["txt"] }],
		};
		const choice = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
		if (choice.canceled || !choice.filePath) return { ok: false, canceled: true };
		try {
			// BOM : le Bloc-notes et Excel lisent alors bien les accents
			fs.writeFileSync(choice.filePath, `\ufeff${buildLogText(game, t, lang)}`, "utf8");
			return { ok: true };
		} catch (error) {
			console.error("Export du journal impossible :", error);
			return { ok: false, error: "writeFailed" };
		}
	});

	// --- Reprise après plantage ---
	ipcMain.handle("session-recovery-get", () => gameSession.getRecoveryInfo());
	ipcMain.handle("session-recovery-resume", () => gameSession.resumeRecovery());
	ipcMain.handle("session-recovery-discard", () => {
		gameSession.discardRecovery();
		return true;
	});

	// Le timer est piloté ici pour que le journal suive chaque commande
	return {
		load(hours, minutes, isPreferenceTimer, room) {
			timerEngine.load(hours, minutes, isPreferenceTimer);
			gameSession.openRoom(room || {});
		},
		start() {
			if (gameSession.isEnded) return;
			const previous = timerEngine.snapshot().status;
			timerEngine.start();
			gameSession.onStart(previous);
		},
		pause() {
			const previous = timerEngine.snapshot().status;
			timerEngine.pause();
			gameSession.onPause(previous);
		},
		toggle() {
			if (timerEngine.snapshot().status === "running") this.pause();
			else this.start();
		},
		reset() {
			timerEngine.reset();
			gameSession.reset();
		},
		adjust(deltaMs) {
			if (gameSession.isEnded) return;
			timerEngine.adjust(deltaMs);
			gameSession.onAdjust(deltaMs);
		},
	};
}

module.exports = { registerSessionHandlers, buildLogText, TEXTS };
