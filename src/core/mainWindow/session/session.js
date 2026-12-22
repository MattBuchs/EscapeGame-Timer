/**
 * Partie en cours, côté Game Master : nom d'équipe, compteur d'indices,
 * fin de partie (victoire / défaite), sauvegarde du temps, journal, et
 * proposition de reprise après un plantage.
 *
 * L'état fait foi dans le processus principal (gameSession.js) : ce module
 * envoie les commandes et affiche l'état diffusé ("session-state").
 */
const { ipcRenderer } = window.electron;
import utils from "../../utils.js";
import { formatDuration } from "../../timeFormat.js";
import roomsObj from "../rooms/rooms.js";
import timerObj from "../timer/timer.js";
import { notification } from "../UI/notification.js";
import { renderLogList, tr } from "./logFormat.js";

const $ = (selector) => document.querySelector(selector);

const sessionObj = {
	state: null,
	timerState: null,
	teamTimer: null,
	teamPending: null,
	newGameArmed: false,
	newGameTimer: null,

	init() {
		this.el = {
			cockpit: $("#container-room_timer"),
			team: $("#team-name"),
			endActions: $("#end-actions"),
			victory: $("#btn-victory"),
			defeat: $("#btn-defeat"),
			result: $("#game-result"),
			resultTitle: $("#result-title"),
			resultMeta: $("#result-meta"),
			resultTeam: $("#result-team"),
			saveForm: $("#result-save-form"),
			saveBtn: $("#btn-save-result"),
			saveLabel: $("#btn-save-result-label"),
			cancelEnd: $("#btn-cancel-end"),
			newGame: $("#btn-new-game"),
			hintsPanel: $("#hints-panel"),
			hintCount: $("#hint-count"),
			hintMax: $("#hint-max"),
			hintMinus: $("#btn-hint-minus"),
			hintPlus: $("#btn-hint-plus"),
			hintLimit: $("#hint-limit"),
			showOnPlayer: $("#hints-show-player"),
			log: $("#game-log"),
			logList: $("#log-list"),
			logCount: $("#log-count"),
			logEmpty: $("#log-empty"),
			exportLog: $("#btn-export-log"),
			pending: $("#scheduled-pending"),
			schedPanel: $("#scheduled-panel"),
			schedList: $("#scheduled-list"),
			schedProgress: $("#scheduled-progress"),
		};
		if (!this.el.cockpit) return;

		this.bindEvents();

		// Préférence : compteur visible sur l'écran joueurs (par défaut oui)
		const settings = window.settingsManager;
		const show = settings ? settings.get("showHintsOnPlayer") !== false : true;
		this.el.showOnPlayer.checked = show;
		ipcRenderer.send("session-set-show-hints", show);

		ipcRenderer.on("session-state", (_, state) => this.render(state));
		ipcRenderer.on("scheduled-fired", (_, item) => this.onScheduledFired(item));
		ipcRenderer.on("scheduled-due", (_, item) => this.onScheduledDue(item));
		ipcRenderer.on("timer-state", (_, state) => {
			this.timerState = state;
			this.renderEndActions();
		});
		ipcRenderer.invoke("session-get").then((state) => {
			if (!this.state) this.render(state);
		});
		ipcRenderer.invoke("timer-get-state").then((state) => {
			if (!this.timerState) {
				this.timerState = state;
				this.renderEndActions();
			}
		});

		if (window.i18n && typeof window.i18n.addObserver === "function") {
			window.i18n.addObserver(() => this.render(this.state));
		}

		// Reprise après plantage : une fois les salles chargées (licence prête)
		if (window.__licenseReady) this.checkRecovery();
		else window.addEventListener("license-initialized", () => this.checkRecovery(), { once: true });
	},

	bindEvents() {
		const { el } = this;

		// Nom d'équipe : un seul nom, saisi en haut ou dans la carte de résultat.
		// Envoyé peu après la frappe, et tout de suite en quittant le champ
		// (sinon un clic rapide sur « Commencer » pourrait le faire oublier).
		const onTeamInput = (input, mirror) => {
			input.addEventListener("input", () => {
				if (mirror) mirror.value = input.value;
				clearTimeout(this.teamTimer);
				this.teamPending = input.value;
				this.teamTimer = setTimeout(() => this.flushTeam(), 250);
			});
			input.addEventListener("blur", () => this.flushTeam());
		};
		onTeamInput(el.team, el.resultTeam);
		onTeamInput(el.resultTeam, el.team);

		el.hintMinus.addEventListener("click", () => ipcRenderer.send("session-hints-change", -1));
		el.hintPlus.addEventListener("click", () => ipcRenderer.send("session-hints-change", 1));
		el.hintLimit.addEventListener("change", () => this.setHintLimit(Number(el.hintLimit.value)));
		el.showOnPlayer.addEventListener("change", () => {
			const show = el.showOnPlayer.checked;
			if (window.settingsManager) window.settingsManager.set("showHintsOnPlayer", show);
			ipcRenderer.send("session-set-show-hints", show);
		});

		el.victory.addEventListener("click", () => this.endGame("victory"));
		el.defeat.addEventListener("click", () => this.endGame("defeat"));
		el.cancelEnd.addEventListener("click", () => ipcRenderer.invoke("game-end-cancel"));
		el.newGame.addEventListener("click", () => this.newGame());
		el.saveForm.addEventListener("submit", (e) => {
			e.preventDefault();
			this.saveResult();
		});
		el.exportLog.addEventListener("click", () => this.exportLog());
		el.pending.addEventListener("click", (e) => {
			const button = e.target.closest("button[data-action]");
			if (!button) return;
			button.disabled = true;
			ipcRenderer.invoke("scheduled-resolve", button.dataset.id, button.dataset.action);
		});
	},

	// --- Indices programmés ---

	/** Un indice programmé vient de partir vers l'écran joueurs. */
	onScheduledFired(item) {
		window.dispatchEvent(new CustomEvent("player-message-changed", { detail: item.text }));
		if (item.sound) this.playNotification();
		notification(tr("scheduled.sentToast", "Indice programmé envoyé : « {text} »", { text: item.text }), "info");
	},

	/** Un indice « à proposer » attend la décision du Game Master. */
	onScheduledDue() {
		// Le bandeau est construit depuis l'état ; un son discret attire l'attention
		this.playNotification(0.5);
	},

	playNotification(volumeFactor = 1) {
		const audio = document.querySelector("#notification_sound");
		if (!audio || !audio.getAttribute("src")) return;
		const previous = audio.volume;
		audio.volume = Math.max(0, Math.min(1, previous * volumeFactor));
		audio.currentTime = 0;
		audio.play().catch(() => {});
		audio.onended = () => {
			audio.volume = previous;
			audio.onended = null;
		};
	},

	whenLabel(item) {
		return item.trigger === "remaining"
			? tr("scheduled.whenRemainingShort", "à {minutes} min restantes", { minutes: item.minutes })
			: tr("scheduled.whenElapsedShort", "après {minutes} min", { minutes: item.minutes });
	},

	renderScheduled(state) {
		const { el } = this;
		const items = state.scheduled || [];

		// Propositions en attente
		const pending = items.filter((i) => i.status === "pending");
		el.pending.classList.toggle("hidden", pending.length === 0);
		el.pending.textContent = "";
		pending.forEach((item) => {
			const row = document.createElement("div");
			row.className = "scheduled-due";
			const body = document.createElement("div");
			body.className = "scheduled-due__body";
			const label = document.createElement("span");
			label.className = "scheduled-due__label";
			label.textContent = `${tr("scheduled.dueLabel", "Indice programmé")} · ${this.whenLabel(item)}`;
			const text = document.createElement("p");
			text.className = "scheduled-due__text";
			text.textContent = item.text;
			body.append(label, text);
			const send = document.createElement("button");
			send.type = "button";
			send.className = "btn btn--primary btn--sm";
			send.dataset.action = "send";
			send.dataset.id = item.id;
			send.textContent = tr("scheduled.send", "Envoyer");
			const skip = document.createElement("button");
			skip.type = "button";
			skip.className = "btn btn--ghost btn--sm";
			skip.dataset.action = "skip";
			skip.dataset.id = item.id;
			skip.textContent = tr("scheduled.skip", "Ignorer");
			row.append(body, send, skip);
			el.pending.appendChild(row);
		});

		// Liste de la salle (côté droit)
		el.schedPanel.classList.toggle("hidden", items.length === 0);
		el.schedList.textContent = "";
		const done = items.filter((i) => i.status === "sent" || i.status === "skipped").length;
		el.schedProgress.textContent = items.length ? `${done} / ${items.length}` : "";
		const duration = this.timerState ? Math.round(this.timerState.initialDurationMs / 60000) : 0;
		const key = (i) => (i.trigger === "remaining" ? Math.max(0, duration - i.minutes) : i.minutes);
		[...items]
			.sort((a, b) => key(a) - key(b))
			.forEach((item) => {
				const li = document.createElement("li");
				li.className = `scheduled-row scheduled-row--${item.status}`;
				li.title = item.text;
				const when = document.createElement("span");
				when.className = "scheduled-row__when";
				when.textContent = this.whenLabel(item);
				const text = document.createElement("span");
				text.className = "scheduled-row__text";
				text.textContent = item.text;
				const status = document.createElement("span");
				status.className = "scheduled-row__status";
				status.textContent = {
					sent: tr("scheduled.statusSent", "Envoyé"),
					skipped: tr("scheduled.statusSkipped", "Ignoré"),
					pending: tr("scheduled.statusPending", "À valider"),
					upcoming: item.mode === "propose" ? tr("scheduled.statusPropose", "Proposé") : tr("scheduled.statusAuto", "Auto"),
				}[item.status];
				li.append(when, text, status);
				el.schedList.appendChild(li);
			});
	},

	flushTeam() {
		clearTimeout(this.teamTimer);
		if (this.teamPending === null || this.teamPending === undefined) return;
		ipcRenderer.send("session-set-team", this.teamPending);
		this.teamPending = null;
	},

	// --- Actions ---

	async endGame(outcome) {
		// Les joueurs ont fini : on coupe l'éventuelle alarme de fin
		timerObj.resetAlert();
		this.flushTeam();
		await ipcRenderer.invoke("game-end", outcome);
		this.el.resultTeam.focus();
	},

	newGame() {
		const { state } = this;
		// Résultat non sauvegardé : un second clic confirme
		if (state && state.result && !state.saved && !this.newGameArmed) {
			this.newGameArmed = true;
			this.el.newGame.classList.add("is-armed");
			this.el.newGame.textContent = tr("session.newGameConfirm", "Sans sauvegarder ?");
			clearTimeout(this.newGameTimer);
			this.newGameTimer = setTimeout(() => this.disarmNewGame(), 4000);
			return;
		}
		this.disarmNewGame();
		timerObj.resetTimer();
	},

	disarmNewGame() {
		this.newGameArmed = false;
		clearTimeout(this.newGameTimer);
		this.el.newGame.classList.remove("is-armed");
		this.el.newGame.textContent = tr("session.newGame", "Nouvelle partie");
	},

	async saveResult() {
		this.flushTeam();
		const teamName = this.el.resultTeam.value.trim();
		const response = await ipcRenderer.invoke("results-save", teamName);
		if (response && response.ok) {
			const time = formatDuration(response.record.gameSeconds, response.record.isPreferenceTimer);
			notification(
				tr("session.savedToast", "Temps sauvegardé : {team} — {time}", {
					team: response.record.teamName || tr("session.noTeam", "équipe sans nom"),
					time,
				}),
				"success",
			);
		} else {
			notification(tr("session.saveError", "Impossible de sauvegarder le temps."), "error");
		}
	},

	async exportLog() {
		const response = await ipcRenderer.invoke("session-export-log");
		if (response && response.ok) {
			notification(tr("session.logExported", "Journal exporté."), "success");
		} else if (response && !response.canceled) {
			notification(tr("session.logExportError", "Impossible d'exporter le journal."), "error");
		}
	},

	/** Limite d'indices : enregistrée dans la salle pour les prochaines parties. */
	setHintLimit(limit) {
		ipcRenderer.send("session-set-hint-limit", limit);
		const rooms = utils.dataloaded;
		if (!Array.isArray(rooms)) return;
		const room = rooms.find((r) => r.id === roomsObj.roomId);
		if (room && (Number(room.hint_limit) || 0) !== limit) {
			room.hint_limit = limit;
			utils.writeFile(rooms);
		}
	},

	// --- Affichage ---

	render(state) {
		if (!state) return;
		const previous = this.state;
		this.state = state;
		const { el } = this;

		// Nom d'équipe (sans écraser une saisie en cours ou pas encore envoyée)
		[el.team, el.resultTeam].forEach((input) => {
			if (this.teamPending == null && document.activeElement !== input && input.value !== state.teamName) {
				input.value = state.teamName || "";
			}
		});

		this.renderHints(state);
		this.renderResult(state, previous);
		this.renderEndActions();
		this.renderLog(state);
		this.renderScheduled(state);

		// Le statut du timer affiche le résultat
		timerObj.sessionResult = state.result;
		timerObj.render(timerObj.state);
	},

	renderHints(state) {
		const { el } = this;
		const limit = state.hintLimit || 0;
		el.hintCount.textContent = String(state.hints);
		el.hintMax.textContent = limit ? `/ ${limit}` : "";
		el.hintMax.classList.toggle("hidden", !limit);
		el.hintMinus.disabled = state.hints <= 0 || !!state.result;
		el.hintPlus.disabled = !!state.result;

		let level = "ok";
		if (limit) {
			if (state.hints > limit) level = "over";
			else if (state.hints === limit) level = "reached";
			else if (state.hints === limit - 1) level = "last";
		}
		el.hintsPanel.dataset.state = level;

		// Valeur absente de la liste (ex. 7 via une sauvegarde) : on l'ajoute
		const value = String(limit);
		if (![...el.hintLimit.options].some((o) => o.value === value)) {
			const option = document.createElement("option");
			option.value = value;
			option.textContent = value;
			el.hintLimit.appendChild(option);
		}
		if (el.hintLimit.value !== value) el.hintLimit.value = value;
		el.showOnPlayer.checked = state.showHintsOnPlayer !== false;
	},

	renderResult(state, previous) {
		const { el } = this;
		const result = state.result;
		el.cockpit.classList.toggle("is-ended", !!result);
		el.result.classList.toggle("hidden", !result);
		if (!result) {
			this.disarmNewGame();
			return;
		}

		el.result.dataset.outcome = result.outcome;
		el.resultTitle.textContent =
			result.outcome === "victory" ? tr("session.victory", "Victoire") : tr("session.defeat", "Défaite");

		const time = formatDuration(result.gameSeconds, result.isPreferenceTimer);
		const hints = state.hintLimit ? `${state.hints} / ${state.hintLimit}` : String(state.hints);
		el.resultMeta.textContent = tr("session.resultMeta", "Temps de jeu {time} · {hints} indice(s)", {
			time,
			hints,
		});

		el.saveBtn.classList.toggle("is-saved", !!state.saved);
		el.saveLabel.textContent = state.saved
			? tr("session.savedButton", "Temps sauvegardé ✓")
			: tr("session.saveTime", "Sauvegarder le temps");

		// La carte vient d'apparaître : on la montre
		if (!previous || !previous.result) {
			el.result.scrollIntoView({ block: "nearest", behavior: "smooth" });
		}
	},

	renderEndActions() {
		const active = this.timerState && this.timerState.status !== "idle";
		const ended = this.state && this.state.result;
		this.el.endActions.classList.toggle("hidden", !active || !!ended);
	},

	renderLog(state) {
		const { el } = this;
		const events = state.events || [];
		el.logCount.textContent = String(events.length);
		el.logEmpty.classList.toggle("hidden", events.length > 0);
		el.exportLog.disabled = events.length === 0;
		// Le journal n'est construit que s'il est ouvert (évite du travail à chaque seconde)
		if (el.log.open || events.length === 0) {
			renderLogList(el.logList, events, {
				isPreferenceTimer: this.timerState ? this.timerState.isPreferenceTimer : false,
			});
		}
		if (!el.log.dataset.bound) {
			el.log.dataset.bound = "1";
			el.log.addEventListener("toggle", () => {
				if (el.log.open && this.state) this.renderLog(this.state);
			});
		}
	},

	// --- Reprise après plantage ---

	async checkRecovery() {
		let info;
		try {
			info = await ipcRenderer.invoke("session-recovery-get");
		} catch {
			return;
		}
		if (!info) return;

		const rooms = Array.isArray(utils.dataloaded) ? utils.dataloaded : [];
		const room = rooms.find((r) => r.id === info.roomId);
		if (!room) {
			// La salle n'existe plus (ou est masquée par la licence) : rien à reprendre
			ipcRenderer.invoke("session-recovery-discard");
			return;
		}
		this.showRecoveryModal(info, room);
	},

	showRecoveryModal(info, room) {
		const modal = document.createElement("section");
		modal.className = "modal recovery-modal";
		modal.setAttribute("role", "dialog");
		modal.setAttribute("aria-modal", "true");

		const box = document.createElement("div");
		box.className = "modal__confirm recovery";

		const eyebrow = document.createElement("p");
		eyebrow.className = "eyebrow";
		eyebrow.textContent = tr("session.recoveryEyebrow", "Reprise après interruption");

		const title = document.createElement("h3");
		title.className = "recovery__title";
		title.textContent = tr("session.recoveryTitle", "Une partie était en cours");

		const remaining =
			info.remainingMs >= 0
				? formatDuration(Math.ceil(info.remainingMs / 1000), info.isPreferenceTimer)
				: formatDuration(Math.floor(-info.remainingMs / 1000), info.isPreferenceTimer, "+");

		const facts = document.createElement("dl");
		facts.className = "recovery__facts";
		const addFact = (label, value) => {
			const dt = document.createElement("dt");
			dt.textContent = label;
			const dd = document.createElement("dd");
			dd.textContent = value;
			facts.append(dt, dd);
		};
		addFact(tr("session.recoveryRoom", "Salle"), room.name);
		if (info.teamName) addFact(tr("session.recoveryTeam", "Équipe"), info.teamName);
		addFact(
			info.remainingMs >= 0 ? tr("session.recoveryRemaining", "Temps restant") : tr("session.recoveryOvertime", "Dépassement"),
			remaining,
		);
		addFact(tr("session.hintsTitle", "Indices"), String(info.hints));

		const note = document.createElement("p");
		note.className = "recovery__note";
		const downtime = formatDuration(Math.round(info.downtimeMs / 1000), false);
		if (info.ended) {
			note.textContent = tr("session.recoveryEnded", "La partie était terminée : vous pourrez encore sauvegarder son temps.");
		} else if (info.status === "running") {
			note.textContent = tr(
				"session.recoveryRunning",
				"L'application s'est fermée il y a {downtime}. Le chrono a continué pendant ce temps : il repart immédiatement.",
				{ downtime },
			);
		} else {
			note.textContent = tr("session.recoveryPaused", "La partie était en pause : elle reprendra en pause.");
		}

		const actions = document.createElement("div");
		const resume = document.createElement("button");
		resume.type = "button";
		resume.className = "modal__confirm--reset";
		resume.textContent = tr("session.recoveryResume", "Reprendre la partie");
		const discard = document.createElement("button");
		discard.type = "button";
		discard.className = "modal__confirm--cancel";
		discard.textContent = tr("session.recoveryDiscard", "Ignorer");
		actions.append(resume, discard);

		box.append(eyebrow, title, facts, note, actions);
		modal.appendChild(box);
		document.querySelector("#app").appendChild(modal);
		resume.focus();

		const close = () => modal.remove();
		resume.addEventListener("click", () => {
			close();
			roomsObj.startRoom(room, room.id, { restore: true });
			notification(tr("session.recoveredToast", "Partie reprise."), "success");
		});
		discard.addEventListener("click", () => {
			close();
			ipcRenderer.invoke("session-recovery-discard");
		});
	},
};

export default sessionObj;
