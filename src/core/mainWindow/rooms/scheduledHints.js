/**
 * Éditeur des indices programmés (page « Modifier la salle »).
 * Les éléments sont enregistrés dans la salle (rooms.json, champ
 * scheduled_hints) et transmis à la partie en cours.
 */
const { ipcRenderer } = window.electron;
import utils from "../../utils.js";
import { tr } from "../session/logFormat.js";
import { notification } from "../UI/notification.js";
import roomsObj from "./rooms.js";

const $ = (selector) => document.querySelector(selector);
const MAX_ITEMS = 50;

const scheduledHintsObj = {
	editingId: null,

	init() {
		this.el = {
			list: $("#scheduled-editor-list"),
			empty: $("#scheduled-editor-empty"),
			form: $("#scheduled-form"),
			formTitle: $("#scheduled-form-title"),
			trigger: $("#scheduled-trigger"),
			minutes: $("#scheduled-minutes"),
			whenHint: $("#scheduled-when-hint"),
			phrase: $("#scheduled-phrase"),
			text: $("#scheduled-text"),
			sound: $("#scheduled-sound"),
			count: $("#scheduled-count"),
			mode: $("#scheduled-mode"),
			submit: $("#scheduled-submit"),
			cancel: $("#scheduled-cancel"),
		};
		if (!this.el.form) return;

		this.el.form.addEventListener("submit", (e) => {
			e.preventDefault();
			this.save();
		});
		this.el.cancel.addEventListener("click", () => this.resetForm());
		this.el.trigger.addEventListener("change", () => this.updateWhenHint());
		this.el.phrase.addEventListener("change", () => {
			if (this.el.phrase.value) this.el.text.value = this.el.phrase.value;
			this.el.phrase.value = "";
		});
		this.el.list.addEventListener("click", (e) => this.onListClick(e));

		// Rechargé à chaque ouverture de la page
		const btnUpdateRoom = $("#update-timer");
		if (btnUpdateRoom) btnUpdateRoom.addEventListener("click", () => this.load());
		window.addEventListener("rooms-data-updated", () => {
			if ($("#update-room")?.classList.contains("activeContent")) this.render();
		});
		if (window.i18n && typeof window.i18n.addObserver === "function") {
			window.i18n.addObserver(() => {
				this.updateWhenHint();
				this.render();
			});
		}
		this.updateWhenHint();
	},

	room() {
		const rooms = Array.isArray(utils.dataloaded) ? utils.dataloaded : [];
		return rooms.find((r) => r.id === roomsObj.roomId) || null;
	},

	items() {
		const room = this.room();
		return room && Array.isArray(room.scheduled_hints) ? room.scheduled_hints : [];
	},

	load() {
		this.resetForm();
		this.fillPhrases();
		this.render();
	},

	updateWhenHint() {
		const remaining = this.el.trigger.value === "remaining";
		this.el.whenHint.textContent = remaining
			? tr("scheduled.remainingHint", "au chrono")
			: tr("scheduled.elapsedHint", "de jeu (pauses non comptées)");
		this.el.trigger.setAttribute("aria-label", tr("scheduled.trigger", "Déclenchement"));
	},

	fillPhrases() {
		const room = this.room();
		const select = this.el.phrase;
		while (select.options.length > 1) select.remove(1);
		(room && Array.isArray(room.phrases) ? room.phrases : []).forEach((p) => {
			const text = typeof p === "string" ? p : p && p.text;
			if (!text) return;
			const option = document.createElement("option");
			option.value = text;
			option.textContent = text.length > 80 ? `${text.slice(0, 77)}…` : text;
			select.appendChild(option);
		});
		select.disabled = select.options.length <= 1;
	},

	/** Libellé du moment de déclenchement : « Après 15 min » / « Quand il reste 10 min » */
	whenLabel(item) {
		return item.trigger === "remaining"
			? tr("scheduled.whenRemaining", "Quand il reste {minutes} min", { minutes: item.minutes })
			: tr("scheduled.whenElapsed", "Après {minutes} min de jeu", { minutes: item.minutes });
	},

	/** Ordre chronologique dans la partie (les deux types mélangés). */
	sorted(items) {
		const room = this.room();
		const duration = room ? (Number(room.hours) || 0) * 60 + (Number(room.minutes) || 0) : 0;
		const key = (i) => (i.trigger === "remaining" ? Math.max(0, duration - i.minutes) : i.minutes);
		return [...items].sort((a, b) => key(a) - key(b));
	},

	render() {
		const { el } = this;
		const items = this.sorted(this.items());
		el.list.textContent = "";
		el.empty.classList.toggle("hidden", items.length > 0);
		el.list.classList.toggle("hidden", items.length === 0);

		items.forEach((item) => {
			const li = document.createElement("li");
			li.className = `scheduled-item${item.id === this.editingId ? " is-editing" : ""}`;
			li.dataset.id = item.id;

			const when = document.createElement("span");
			when.className = "scheduled-item__when";
			when.textContent = this.whenLabel(item);

			const text = document.createElement("p");
			text.className = "scheduled-item__text";
			text.textContent = item.text;

			const tags = document.createElement("span");
			tags.className = "scheduled-item__tags";
			const tag = (label, cls = "") => {
				const t = document.createElement("span");
				t.className = `tag ${cls}`;
				t.textContent = label;
				tags.appendChild(t);
			};
			tag(
				item.mode === "propose" ? tr("scheduled.tagPropose", "Proposé") : tr("scheduled.tagAuto", "Automatique"),
				item.mode === "propose" ? "tag--warn" : "tag--accent",
			);
			if (item.sound !== false) tag(tr("scheduled.tagSound", "Son"));
			if (item.countAsHint !== false) tag(tr("scheduled.tagHint", "Indice"));

			const actions = document.createElement("span");
			actions.className = "scheduled-item__actions";
			const edit = document.createElement("button");
			edit.type = "button";
			edit.className = "btn btn--ghost btn--sm";
			edit.dataset.action = "edit";
			edit.textContent = tr("scheduled.edit", "Modifier");
			const del = document.createElement("button");
			del.type = "button";
			del.className = "btn btn--ghost btn--sm scheduled-item__delete";
			del.dataset.action = "delete";
			del.textContent = tr("scheduled.delete", "Supprimer");
			actions.append(edit, del);

			li.append(when, text, tags, actions);
			el.list.appendChild(li);
		});
	},

	onListClick(e) {
		const button = e.target.closest("button[data-action]");
		if (!button) return;
		const id = button.closest("li").dataset.id;
		const item = this.items().find((i) => i.id === id);
		if (!item) return;

		if (button.dataset.action === "edit") {
			this.editingId = id;
			const { el } = this;
			el.trigger.value = item.trigger;
			el.minutes.value = item.minutes;
			el.text.value = item.text;
			el.sound.checked = item.sound !== false;
			el.count.checked = item.countAsHint !== false;
			el.mode.value = item.mode === "propose" ? "propose" : "auto";
			el.formTitle.textContent = tr("scheduled.editTitle", "Modifier l'indice programmé");
			el.submit.textContent = tr("scheduled.saveEdit", "Enregistrer");
			el.cancel.classList.remove("hidden");
			this.updateWhenHint();
			this.render();
			el.text.focus();
			return;
		}

		// Suppression en deux clics
		if (!button.classList.contains("is-armed")) {
			button.classList.add("is-armed");
			button.textContent = tr("scheduled.deleteConfirm", "Confirmer ?");
			setTimeout(() => {
				if (button.isConnected) {
					button.classList.remove("is-armed");
					button.textContent = tr("scheduled.delete", "Supprimer");
				}
			}, 4000);
			return;
		}
		this.write(this.items().filter((i) => i.id !== id));
		if (this.editingId === id) this.resetForm();
		notification(tr("scheduled.deleted", "Indice programmé supprimé."), "success");
	},

	save() {
		const { el } = this;
		const text = el.text.value.replace(/\s+/g, " ").trim().slice(0, 230);
		const minutes = Math.round(Number(el.minutes.value));
		if (!text) {
			notification(tr("scheduled.errorText", "Écrivez le texte à afficher aux joueurs."), "warning");
			el.text.focus();
			return;
		}
		if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) {
			notification(tr("scheduled.errorMinutes", "Indiquez un nombre de minutes entre 0 et 1440."), "warning");
			el.minutes.focus();
			return;
		}

		const room = this.room();
		const duration = room ? (Number(room.hours) || 0) * 60 + (Number(room.minutes) || 0) : 0;
		if (duration && minutes > duration) {
			notification(
				tr("scheduled.warnBeyond", "Attention : la salle dure {duration} min, ce moment ne sera atteint qu'en cas de temps ajouté.", {
					duration,
				}),
				"warning",
			);
		}

		const item = {
			id: this.editingId || `sch_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
			trigger: el.trigger.value === "remaining" ? "remaining" : "elapsed",
			minutes,
			text,
			sound: el.sound.checked,
			countAsHint: el.count.checked,
			mode: el.mode.value === "propose" ? "propose" : "auto",
		};

		const items = this.items();
		if (!this.editingId && items.length >= MAX_ITEMS) {
			notification(tr("scheduled.errorMax", "50 indices programmés au maximum par salle."), "warning");
			return;
		}
		const next = this.editingId ? items.map((i) => (i.id === item.id ? item : i)) : [...items, item];
		const wasEditing = !!this.editingId;
		this.write(next);
		this.resetForm();
		notification(
			wasEditing
				? tr("scheduled.updated", "Indice programmé modifié.")
				: tr("scheduled.added", "Indice programmé ajouté : {when}.", { when: this.whenLabel(item).toLowerCase() }),
			"success",
		);
	},

	write(items) {
		const room = this.room();
		if (!room) return;
		room.scheduled_hints = items;
		utils.writeFile(utils.dataloaded);
		// La salle ouverte utilise tout de suite la nouvelle liste
		ipcRenderer.send("session-set-schedule", items);
		this.render();
	},

	resetForm() {
		const { el } = this;
		this.editingId = null;
		el.form.reset();
		el.minutes.value = "15";
		el.formTitle.textContent = tr("scheduled.addTitle", "Ajouter un indice programmé");
		el.submit.textContent = tr("scheduled.add", "Ajouter");
		el.cancel.classList.add("hidden");
		this.updateWhenHint();
		this.render();
	},
};

export default scheduledHintsObj;
