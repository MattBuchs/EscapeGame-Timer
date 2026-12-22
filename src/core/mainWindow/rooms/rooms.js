const { ipcRenderer } = window.electron;
import utils from "../../utils.js";
import addPhrasesObj from "../phrases/addPhrases.js";
import utilsSettingsObj from "../settings/utilsSettings.js";
import { tr as _t } from "../../translate.js";

const containerRoom = document.querySelector("#container-room");
const containerBtnRooms = document.querySelector("#container-btn_rooms");
const endTimerSound = document.querySelector("#end-timer_sound");
const notificationSound = document.querySelector("#notification_sound");
const ambientSound = document.querySelector("#ambient_sound");
const endTimerRange = document.querySelector("#volume-end_timer");
const notificationRange = document.querySelector("#volume-notification");
const amibentRange = document.querySelector("#volume-amibent");
const pourcentageVolume = document.querySelectorAll(".volume p");
const btnHome = document.querySelector("#btn-home");
const btnTimerSelected = document.querySelector("#btn-timer_selected");
const content = document.querySelectorAll(".content");
const navbarTimer = document.querySelector("#navbar-timer");
const btnNotification = document.querySelector("#btn-notification_sound");
const btnAmbient = document.querySelector("#btn-ambient_sound");
const sectionHome = document.querySelector("#container-home");

const roomsObj = {
	hours: null,
	minutes: null,
	resetHours: null,
	resetMinutes: null,
	roomId: null,
	rangeValue: [],

	init() {
		this.loadRooms();
	},

	loadRooms() {
		// On reconstruit toute la grille (cartes + tuile "nouvelle salle")
		containerBtnRooms.textContent = "";

		const rooms = Array.isArray(utils.dataloaded) ? utils.dataloaded : [];
		this.rangeValue = rooms;

		rooms.forEach((room) => {
			containerBtnRooms.appendChild(this.createRoomCard(room));
		});

		containerBtnRooms.appendChild(this.createNewRoomTile(rooms.length === 0));
	},

	t(key, fallback) {
		const value = window.i18n ? window.i18n.t(key) : key;
		return typeof value === "string" && value !== key ? value : fallback;
	},

	createRoomCard(room) {
		const card = document.createElement("button");
		card.type = "button";
		card.classList.add("home__container--btn", "room-card");

		const top = document.createElement("div");
		top.className = "room-card__top";
		const name = document.createElement("h3");
		name.className = "room-card__name";
		name.textContent = room.name;
		top.appendChild(name);

		const duration = document.createElement("p");
		duration.className = "room-card__duration";
		const h = Number(room.hours) || 0;
		const m = Number(room.minutes) || 0;
		duration.textContent =
			h > 0 ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;

		const sounds = document.createElement("ul");
		sounds.className = "room-card__sounds";
		[
			["home.endTimerSoundLabel", "Alarme", room.end_timer_sound],
			["home.notificationSoundLabel", "Notification", room.notification_sound],
			["home.ambientSoundLabel", "Ambiance", room.ambient_sound],
		].forEach(([key, fallback, value]) => {
			sounds.appendChild(
				this.createParagraphWithSpan(
					value,
					this.t(key, fallback).replace(/\s*:\s*$/, ""),
				),
			);
		});

		const cta = document.createElement("span");
		cta.className = "room-card__cta";
		cta.textContent = this.t("home.openRoom", "Ouvrir la salle");

		card.append(top, duration, sounds, cta);
		card.addEventListener("click", () => this.startRoom(room, room.id));
		return card;
	},

	createNewRoomTile(isEmpty) {
		const tile = document.createElement("button");
		tile.type = "button";
		tile.className = `room-card room-card--new${isEmpty ? " home__container--noRoom" : ""}`;

		const plus = document.createElement("span");
		plus.className = "room-card__plus";
		plus.textContent = "+";

		const title = document.createElement("h3");
		title.className = "room-card__name";
		title.textContent = isEmpty
			? this.t("home.noTimer", "Aucune salle pour le moment")
			: this.t("home.newRoom", "Nouvelle salle");

		const hint = document.createElement("p");
		hint.className = "room-card__hint";
		hint.textContent = this.t(
			"home.newRoomHint",
			"Créez une salle : durée, alarme, sons et indices.",
		);

		tile.append(plus, title, hint);
		tile.addEventListener("click", () => {
			const btnAddRoom = document.querySelector("#btn-add_room");
			if (btnAddRoom) btnAddRoom.click();
		});
		return tile;
	},

	/**
	 * Ouvre l'écran de pilotage d'une salle.
	 * options.restore : reprise d'une partie interrompue (plantage) ; le timer
	 * n'est pas rechargé, c'est la session enregistrée qui est restaurée.
	 */
	startRoom(room, idOfRoom, options = {}) {
		this.roomId = idOfRoom;
		this.hours = room.hours;
		this.minutes = room.minutes;
		this.resetHours = room.hours;
		this.resetMinutes = room.minutes;
		const licenseManager = window.licenseManager;
		const canUseAmbient =
			licenseManager && licenseManager.canUseFeature
				? licenseManager.canUseFeature("ambientSounds")
				: true;

		if (room.end_timer_sound) {
			ipcRenderer
				.invoke("resolve-sound-url", "end_timer", room.end_timer_sound)
				.then((url) => {
					endTimerSound.src = url || "";
				});
		} else {
			// Aucun son configuré : ne rien laisser jouer (pas de son "par défaut" resté en mémoire)
			endTimerSound.removeAttribute("src");
			endTimerSound.load();
		}

		if (room.notification_sound) {
			ipcRenderer
				.invoke(
					"resolve-sound-url",
					"notification",
					room.notification_sound,
				)
				.then((url) => {
					notificationSound.src = url || "";
				});

			if (btnNotification.disabled === true)
				btnNotification.disabled = false;
		} else {
			notificationSound.removeAttribute("src");
			notificationSound.load();
			btnNotification.disabled = true;
		}

		if (room.ambient_sound && canUseAmbient) {
			ipcRenderer
				.invoke("resolve-sound-url", "ambient", room.ambient_sound)
				.then((url) => {
					ambientSound.src = url || "";
				});

			if (btnAmbient.disabled === true) btnAmbient.disabled = false;
		} else {
			ambientSound.removeAttribute("src");
			ambientSound.load();
			btnAmbient.disabled = true;
			if (!canUseAmbient) {
				btnAmbient.title =
					_t("msg.ambientPro", "🔒 Son ambiant disponible en version PRO/BUSINESS");
			}
		}

		// Le TimerEngine (process principal) charge la durée et la diffuse
		// aux deux fenêtres.
		if (options.restore) {
			ipcRenderer.invoke("session-recovery-resume");
		} else ipcRenderer.send(
			"timer-load",
			this.resetHours,
			this.resetMinutes,
			!!utilsSettingsObj.isPreferenceTimer,
			{
				id: idOfRoom,
				name: room.name,
				hintLimit: Number(room.hint_limit) || 0,
				schedule: Array.isArray(room.scheduled_hints) ? room.scheduled_hints : [],
			},
		);
		this.updateRangeAndSound(idOfRoom);

		if (sectionHome.classList.contains("activeContent")) {
			navbarTimer.classList.remove("hidden");
			btnHome.classList.remove("active");
			btnTimerSelected.classList.add("active");

			for (let i = 0; i < content.length; i++) {
				content[i].classList.remove("activeContent");
			}

			containerRoom.classList.add("activeContent");
		}

		this.loadOption();

		// En-tête de l'écran de pilotage
		const roomTitle = document.querySelector("#room-title");
		if (roomTitle) roomTitle.textContent = room.name;
		const prettySound = (name) =>
			name ? String(name).replace(/\.(mp3|wav|ogg|flac|m4a)$/i, "") : "—";
		const notifName = document.querySelector("#sound-name-notification");
		const ambientName = document.querySelector("#sound-name-ambient");
		if (notifName) notifName.textContent = prettySound(room.notification_sound);
		if (ambientName)
			ambientName.textContent = canUseAmbient
				? prettySound(room.ambient_sound)
				: "PRO";
	},

	loadOption() {
		const index = utils.dataloaded.findIndex(
			(obj) => obj.id === this.roomId,
		);
		addPhrasesObj.loadOption(utils.dataloaded[index]);
	},

	updateRangeAndSound(idOfRoom) {
		const findRoom = this.rangeValue.find((el) => el.id === idOfRoom);
		if (!findRoom) return;

		endTimerRange.value = findRoom.end_timer_volume * 100;
		notificationRange.value = findRoom.notification_volume * 100;
		amibentRange.value = findRoom.ambient_volume * 100;

		pourcentageVolume[0].textContent = endTimerRange.value + "%";
		pourcentageVolume[1].textContent = notificationRange.value + "%";
		pourcentageVolume[2].textContent = amibentRange.value + "%";

		endTimerSound.volume = Number(endTimerRange.value) / 100;
		notificationSound.volume = Number(notificationRange.value) / 100;
		ambientSound.volume = Number(amibentRange.value) / 100;
	},

	createParagraphWithSpan(textValue, textLabel) {
		const p = document.createElement("li");
		const strong = document.createElement("strong");
		const span = document.createElement("span");

		strong.textContent = textLabel;
		strong.classList.add("room-label-home");

		// Nom de fichier sans extension, tiret si aucun son n'est configuré
		span.textContent = textValue
			? String(textValue).replace(/\.(mp3|wav|ogg|flac|m4a)$/i, "")
			: "—";

		p.appendChild(strong);
		p.appendChild(span);

		return p;
	},
};

export const { startRoom, updateRangeAndSound, loadRooms } = roomsObj;
export default roomsObj;
