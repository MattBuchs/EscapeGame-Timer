/**
 * Page Classement : meilleurs temps par salle, historique des parties
 * sauvegardées, chiffres clés et journal de chaque partie.
 * Les données viennent de data/results.json (processus principal).
 */
const { ipcRenderer } = window.electron;
import utils from "../../utils.js";
import { formatDuration } from "../../timeFormat.js";
import { notification } from "../UI/notification.js";
import { renderLogList, tr } from "../session/logFormat.js";

const $ = (selector) => document.querySelector(selector);
const BOARD_SIZE = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const rankingObj = {
	results: [],
	roomFilter: null,
	openResultId: null,
	armedDeleteId: null,

	init() {
		this.section = $("#ranking-section");
		if (!this.section) return;
		this.el = {
			room: $("#ranking-room"),
			period: $("#ranking-period"),
			board: $("#ranking-board"),
			boardEmpty: $("#ranking-board-empty"),
			history: $("#ranking-history"),
			historyEmpty: $("#ranking-history-empty"),
			statGames: $("#stat-games"),
			statSuccess: $("#stat-success"),
			statBest: $("#stat-best"),
			statHints: $("#stat-hints"),
			modal: $("#modal-game-log"),
			modalEyebrow: $("#game-log-modal-eyebrow"),
			modalTitle: $("#game-log-modal-title"),
			modalMeta: $("#game-log-modal-meta"),
			modalList: $("#game-log-modal-list"),
			modalClose: $("#game-log-modal-close"),
			modalExport: $("#game-log-modal-export"),
		};

		this.el.room.addEventListener("change", () => {
			this.roomFilter = this.el.room.value;
			this.render();
		});
		this.el.period.addEventListener("change", () => this.render());

		this.el.history.addEventListener("click", (e) => this.onHistoryClick(e));
		this.el.board.addEventListener("click", (e) => {
			const item = e.target.closest("[data-id]");
			if (item) this.openLog(item.dataset.id);
		});

		this.el.modalClose.addEventListener("click", () => this.closeLog());
		this.el.modal.addEventListener("click", (e) => {
			if (e.target === this.el.modal) this.closeLog();
		});
		this.el.modalExport.addEventListener("click", () => this.exportLog());
		document.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && !this.el.modal.classList.contains("hidden")) this.closeLog();
		});

		// Rafraîchi à chaque affichage de la page
		new MutationObserver(() => {
			if (this.section.classList.contains("activeContent")) this.refresh();
		}).observe(this.section, { attributes: true, attributeFilter: ["class"] });

		if (window.i18n && typeof window.i18n.addObserver === "function") {
			window.i18n.addObserver(() => {
				if (this.section.classList.contains("activeContent")) this.render();
			});
		}
	},

	async refresh() {
		try {
			const list = await ipcRenderer.invoke("results-list");
			this.results = Array.isArray(list) ? list : [];
		} catch (error) {
			console.error("Lecture du classement impossible :", error);
			this.results = [];
		}
		this.armedDeleteId = null;
		this.buildRoomOptions();
		this.render();
	},

	/** Salles présentes dans les résultats (même supprimées depuis) et salles actuelles. */
	buildRoomOptions() {
		const rooms = new Map();
		(Array.isArray(utils.dataloaded) ? utils.dataloaded : []).forEach((r) => rooms.set(r.id, r.name));
		// L'ordre : salle jouée le plus récemment en premier
		const recent = [...this.results].sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0));
		recent.forEach((r) => {
			if (r.roomId && !rooms.has(r.roomId)) rooms.set(r.roomId, r.roomName);
		});

		const select = this.el.room;
		const previous = this.roomFilter;
		select.textContent = "";
		const all = document.createElement("option");
		all.value = "all";
		all.textContent = tr("ranking.allRooms", "Toutes les salles");
		select.appendChild(all);
		rooms.forEach((name, id) => {
			const option = document.createElement("option");
			option.value = id;
			option.textContent = name || id;
			select.appendChild(option);
		});

		const fallback = recent.length && rooms.has(recent[0].roomId) ? recent[0].roomId : "all";
		this.roomFilter = previous && [...select.options].some((o) => o.value === previous) ? previous : fallback;
		select.value = this.roomFilter;
	},

	filtered() {
		const period = this.el.period.value;
		const since = period === "all" ? 0 : Date.now() - Number(period) * DAY_MS;
		return this.results.filter(
			(r) =>
				(this.roomFilter === "all" || r.roomId === this.roomFilter) &&
				(r.endedAt || 0) >= since,
		);
	},

	render() {
		if (!this.el) return;
		const list = this.filtered();
		this.renderStats(list);
		this.renderBoard(list);
		this.renderHistory(list);
	},

	time(record) {
		return formatDuration(record.gameSeconds, !!record.isPreferenceTimer);
	},

	renderStats(list) {
		const { el } = this;
		const victories = list.filter((r) => r.outcome === "victory");
		el.statGames.textContent = String(list.length);
		el.statSuccess.textContent = list.length ? `${Math.round((victories.length / list.length) * 100)} %` : "—";

		// Un meilleur temps n'a de sens que pour une salle
		if (this.roomFilter !== "all" && victories.length) {
			const best = victories.reduce((a, b) => (b.gameSeconds < a.gameSeconds ? b : a));
			el.statBest.textContent = this.time(best);
		} else {
			el.statBest.textContent = "—";
		}
		const avgHints = list.length ? list.reduce((s, r) => s + (Number(r.hints) || 0), 0) / list.length : null;
		el.statHints.textContent =
			avgHints === null ? "—" : avgHints.toLocaleString(undefined, { maximumFractionDigits: 1 });
	},

	renderBoard(list) {
		const { el } = this;
		el.board.textContent = "";

		if (this.roomFilter === "all") {
			el.boardEmpty.textContent = tr(
				"ranking.pickRoom",
				"Choisissez une salle : les temps ne se comparent qu'entre parties d'une même salle.",
			);
			el.boardEmpty.classList.remove("hidden");
			return;
		}

		// Victoires uniquement ; à temps égal, celle avec le moins d'indices passe devant
		const best = list
			.filter((r) => r.outcome === "victory")
			.sort((a, b) => a.gameSeconds - b.gameSeconds || (a.hints || 0) - (b.hints || 0) || a.endedAt - b.endedAt)
			.slice(0, BOARD_SIZE);

		if (!best.length) {
			el.boardEmpty.textContent = tr("ranking.boardEmpty", "Aucune victoire sauvegardée pour cette salle.");
			el.boardEmpty.classList.remove("hidden");
			return;
		}
		el.boardEmpty.classList.add("hidden");

		best.forEach((record, index) => {
			const li = document.createElement("li");
			li.className = `board__item${index < 3 ? ` board__item--top board__item--${index + 1}` : ""}`;
			li.dataset.id = record.id;
			li.title = tr("ranking.openLog", "Voir le journal de la partie");

			const rank = document.createElement("span");
			rank.className = "board__rank";
			rank.textContent = String(index + 1);

			const who = document.createElement("span");
			who.className = "board__team";
			who.textContent = record.teamName || tr("ranking.noTeam", "Équipe sans nom");

			const sub = document.createElement("span");
			sub.className = "board__sub";
			sub.textContent = `${this.date(record.endedAt)} · ${tr("ranking.hintsCount", "{count} indice(s)", {
				count: record.hints || 0,
			})}`;

			const name = document.createElement("span");
			name.className = "board__who";
			name.append(who, sub);

			const time = document.createElement("span");
			time.className = "board__time";
			time.textContent = this.time(record);

			li.append(rank, name, time);
			el.board.appendChild(li);
		});
	},

	date(timestamp, withTime = false) {
		if (!timestamp) return "—";
		const lang = (window.i18n && window.i18n.currentLocale) || document.documentElement.lang || "fr";
		const d = new Date(timestamp);
		const date = d.toLocaleDateString(lang, { day: "2-digit", month: "2-digit", year: "numeric" });
		return withTime ? `${date} ${d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })}` : date;
	},

	renderHistory(list) {
		const { el } = this;
		el.history.textContent = "";
		el.historyEmpty.classList.toggle("hidden", list.length > 0);
		this.section.querySelector(".history").classList.toggle("hidden", list.length === 0);
		this.section.querySelector(".ranking__history").classList.toggle("is-single-room", this.roomFilter !== "all");

		const sorted = [...list].sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0));
		const fragment = document.createDocumentFragment();
		sorted.forEach((record) => {
			const tr_ = document.createElement("tr");
			tr_.dataset.id = record.id;

			const cell = (text, className) => {
				const td = document.createElement("td");
				if (className) td.className = className;
				td.textContent = text;
				return td;
			};

			const outcome = document.createElement("td");
			const badge = document.createElement("span");
			badge.className = `badge badge--${record.outcome}`;
			badge.textContent =
				record.outcome === "victory" ? tr("session.victory", "Victoire") : tr("session.defeat", "Défaite");
			outcome.appendChild(badge);

			const actions = document.createElement("td");
			actions.className = "actions";
			const logBtn = document.createElement("button");
			logBtn.type = "button";
			logBtn.className = "btn btn--ghost btn--sm";
			logBtn.dataset.action = "log";
			logBtn.textContent = tr("ranking.log", "Journal");
			const delBtn = document.createElement("button");
			delBtn.type = "button";
			delBtn.className = "btn btn--ghost btn--sm history__delete";
			delBtn.dataset.action = "delete";
			delBtn.textContent = tr("ranking.delete", "Supprimer");
			actions.append(logBtn, delBtn);

			tr_.append(
				cell(this.date(record.endedAt, true), "history__date"),
				cell(record.teamName || tr("ranking.noTeam", "Équipe sans nom"), "history__team"),
				cell(record.roomName || "—", "history__col-room"),
				outcome,
				cell(this.time(record), "num"),
				cell(record.hintLimit ? `${record.hints || 0} / ${record.hintLimit}` : String(record.hints || 0), "num"),
				actions,
			);
			fragment.appendChild(tr_);
		});
		el.history.appendChild(fragment);
	},

	async onHistoryClick(e) {
		const button = e.target.closest("button[data-action]");
		if (!button) return;
		const id = button.closest("tr").dataset.id;

		if (button.dataset.action === "log") {
			this.openLog(id);
			return;
		}

		// Suppression en deux clics
		if (this.armedDeleteId !== id) {
			this.armedDeleteId = id;
			this.el.history.querySelectorAll(".history__delete.is-armed").forEach((b) => {
				b.classList.remove("is-armed");
				b.textContent = tr("ranking.delete", "Supprimer");
			});
			button.classList.add("is-armed");
			button.textContent = tr("ranking.deleteConfirm", "Confirmer ?");
			setTimeout(() => {
				if (this.armedDeleteId === id && button.isConnected) {
					this.armedDeleteId = null;
					button.classList.remove("is-armed");
					button.textContent = tr("ranking.delete", "Supprimer");
				}
			}, 4000);
			return;
		}

		this.armedDeleteId = null;
		const deleted = await ipcRenderer.invoke("results-delete", id);
		if (deleted) {
			notification(tr("ranking.deleted", "Partie supprimée du classement."), "success");
			this.refresh();
		}
	},

	openLog(id) {
		const record = this.results.find((r) => r.id === id);
		if (!record) return;
		this.openResultId = id;
		const { el } = this;
		el.modalEyebrow.textContent = `${record.roomName || "—"} · ${this.date(record.startedAt || record.endedAt, true)}`;
		el.modalTitle.textContent = record.teamName || tr("ranking.noTeam", "Équipe sans nom");
		el.modalMeta.textContent = `${
			record.outcome === "victory" ? tr("session.victory", "Victoire") : tr("session.defeat", "Défaite")
		} · ${this.time(record)} · ${tr("ranking.hintsCount", "{count} indice(s)", { count: record.hints || 0 })}`;
		renderLogList(el.modalList, record.events || [], {
			newestFirst: false,
			isPreferenceTimer: !!record.isPreferenceTimer,
		});
		el.modal.classList.remove("hidden");
		el.modalClose.focus();
	},

	closeLog() {
		this.openResultId = null;
		this.el.modal.classList.add("hidden");
	},

	async exportLog() {
		if (!this.openResultId) return;
		const response = await ipcRenderer.invoke("session-export-log", this.openResultId);
		if (response && response.ok) notification(tr("session.logExported", "Journal exporté."), "success");
		else if (response && !response.canceled)
			notification(tr("session.logExportError", "Impossible d'exporter le journal."), "error");
	},
};

export default rankingObj;
