const { ipcRenderer } = window.electron;
import { notification } from "../UI/notification.js";
import { sounds } from "./loadInput.js";
import { tr as _t } from "../../translate.js";

const manageSoundObj = {
	endTimer: null,
	btnNotificationSound: null,
	btnAmbientSound: null,
	btnStopAmbientSound: null,
	notificationSound: null,
	ambientSound: null,

	init() {
		console.log("manageSound.init() called");
		// Sélectionner les éléments DOM
		this.btnNotificationSound = document.querySelector(
			"#btn-notification_sound",
		);
		this.btnAmbientSound = document.querySelector("#btn-ambient_sound");
		this.btnStopAmbientSound = document.querySelector(
			"#btn-stop--ambient_sound",
		);
		this.notificationSound = document.querySelector("#notification_sound");
		this.ambientSound = document.querySelector("#ambient_sound");

		console.log("manageSound elements:", {
			btnNotificationSound: this.btnNotificationSound,
			btnAmbientSound: this.btnAmbientSound,
			notificationSound: this.notificationSound,
		});

		if (!this.btnNotificationSound || !this.btnAmbientSound) {
			console.error("Elements for manageSound not found");
			return;
		}

		const licenseManager = window.licenseManager;
		const canUseAmbient =
			licenseManager && licenseManager.canUseFeature
				? licenseManager.canUseFeature("ambientSounds")
				: true;

		if (!canUseAmbient) {
			this.btnAmbientSound.disabled = true;
			this.btnAmbientSound.title =
				"🔒 Son ambiant disponible en version PRO/BUSINESS";
			this.btnStopAmbientSound.classList.add("hidden");
		}

		this.btnNotificationSound.addEventListener(
			"click",
			this.startNotificationSound.bind(this),
		);
		this.btnAmbientSound.addEventListener(
			"click",
			this.startAmbientSound.bind(this),
		);
		this.btnStopAmbientSound.addEventListener(
			"click",
			this.stopAmbientSoundInRoom.bind(this),
		);
		sounds.forEach((obj) => {
			obj.btnListenMusic.addEventListener("click", () => {
				this.startSound(
					obj.audioFolderName,
					obj.soundList,
					obj.btnStopMusic,
					obj.btnListenMusic,
				);
			});
		});
	},

	startNotificationSound() {
		clearTimeout(this.notificationTimeout);
		// Rejouer depuis le début si on clique plusieurs fois
		this.notificationSound.currentTime = 0;
		this.notificationSound.play().catch((err) => {
			console.error("Lecture de la notification impossible:", err);
		});

		// Les notifications longues sont coupées au bout de 6 secondes
		this.notificationTimeout = setTimeout(() => {
			if (this.notificationSound.duration > 6) {
				this.notificationSound.pause();
				this.notificationSound.currentTime = 0;
			}
		}, 6000);
	},

	startAmbientSound() {
		const licenseManager = window.licenseManager;
		if (
			licenseManager &&
			licenseManager.canUseFeature &&
			!licenseManager.canUseFeature("ambientSounds")
		) {
			notification(
				"🔒 Le son ambiant est disponible uniquement en version PRO/BUSINESS.",
				"error",
			);
			return;
		}

		// Boucle native (avant : un listener "ended" était ajouté à chaque clic)
		this.ambientSound.loop = true;
		this.ambientSound.play().catch((err) => {
			console.error("Lecture du son ambiant impossible:", err);
		});

		this.btnStopAmbientSound.classList.remove("hidden");
		this.btnAmbientSound.classList.add("hidden");
	},

	stopAmbientSoundInRoom() {
		this.ambientSound.pause();
		this.ambientSound.currentTime = 0;

		this.btnStopAmbientSound.classList.add("hidden");
		this.btnAmbientSound.classList.remove("hidden");
	},

	async startSound(audioName, soundList, btnStopMusic, btnListenMusic) {
		const audio = this[audioName];

		if (audio) {
			audio.pause();
			audio.currentTime = 0;
		}

		const soundValue = soundList.value;

		if (!soundValue) {
			return notification(_t("msg.pickSound", "Veuillez sélectionner un son."), "error");
		}

		const soundUrl = await ipcRenderer.invoke(
			"resolve-sound-url",
			audioName,
			soundValue,
		);

		if (!soundUrl) {
			return notification(_t("msg.soundNotFound", "Impossible de trouver ce son."), "error");
		}

		this[audioName] = new Audio(soundUrl);
		const newAudio = this[audioName];
		newAudio.play();

		btnStopMusic.classList.remove("hidden");
		btnListenMusic.classList.add("hidden");

		this.managesSoundButtonEvents(
			btnStopMusic,
			newAudio,
			soundList,
			btnListenMusic,
		);
	},

	resetBtn(stopMusic, btnListenMusic, audio) {
		stopMusic.classList.add("hidden");
		btnListenMusic.classList.remove("hidden");

		audio.pause();
		audio.currentTime = 0;
	},

	managesSoundButtonEvents(
		btnStopMusic,
		newAudio,
		soundList,
		btnListenMusic,
	) {
		// Retirer les gestionnaires d'événements existants
		btnStopMusic.removeEventListener("click", this.resetBtn);
		newAudio.removeEventListener("ended", this.resetBtn);
		soundList.removeEventListener("change", this.resetBtn);
		// closeAddRoom.removeEventListener("click", this.closeModal);

		btnStopMusic.addEventListener("click", () => {
			this.resetBtn(btnStopMusic, btnListenMusic, newAudio);
		});

		newAudio.addEventListener("ended", () => {
			this.resetBtn(btnStopMusic, btnListenMusic, newAudio);
		});

		soundList.addEventListener("change", () => {
			this.resetBtn(btnStopMusic, btnListenMusic, newAudio);
		});
	},
};

export default manageSoundObj;
