/**
 * Timer côté Game Master.
 * Le temps est géré par le TimerEngine du process principal : ce module
 * envoie les commandes (start / pause / reset / ajustement) et affiche l'état
 * diffusé, identique à celui de l'écran joueurs.
 */
const { ipcRenderer } = window.electron;
import {
	formatDuration,
	getGameElapsedSeconds,
	formatTimerState,
	getRemainingRatio,
	getUrgencyLevel,
} from "../../timeFormat.js";

const timer = document.querySelector("#timer-room");
const timerInitial = document.querySelector("#timer-roomNegative");
const timerMiddle = document.querySelector("#timer-clock");
const progressBar = document.querySelector("#timer-progress-bar");
const timerStatus = document.querySelector("#timer-status");
const playTimer = document.querySelector("#play");
const stopTimer = document.querySelector("#stop");
const btnResetTimer = document.querySelector("#reset");
const stopAlert = document.querySelector("#stop-alert");
const endTimerSound = document.querySelector("#end-timer_sound");
const confirmResetModal = document.querySelector("#request-reset");
const confirmResetContent = document.querySelector("#request-reset div");
const confirmReset = document.querySelector("#confirm_reset");
const cancelReset = document.querySelector("#cancel_reset");
const ambientSound = document.querySelector("#ambient_sound");
const btnAmbientSound = document.querySelector("#btn-ambient_sound");
const btnStopAmbientSound = document.querySelector("#btn-stop--ambient_sound");
const btnNotificationSound = document.querySelector("#btn-notification_sound");
const notificationSound = document.querySelector("#notification_sound");
const message = document.querySelector("#message");
const counterMessage = document.querySelector("#counter-message");
const adjustButtons = document.querySelectorAll("[data-adjust-minutes]");
const btnMovePlayerScreen = document.querySelector("#btn-move-player-screen");
const containerRoom = document.querySelector("#container-room");

const URGENCY_CLASSES = ["is-warning", "is-critical", "is-overtime"];
const t = (key, fallback) => {
	const value = window.i18n ? window.i18n.t(key) : key;
	return value === key ? fallback : value;
};

const timerObj = {
	state: null,
	// Résultat de la partie (victoire / défaite), fourni par session.js
	sessionResult: null,

	/** Une partie est-elle en cours (lancée ou en pause) ? */
	get isActive() {
		return !!this.state && this.state.status !== "idle";
	},

	// Conservé pour compatibilité avec l'ancien code (manageTabs)
	set isActive(_value) {},

	init() {
		playTimer.addEventListener("click", () => this.startTimer());
		stopTimer.addEventListener("click", () => this.stopTimer());
		btnResetTimer.addEventListener("click", () =>
			this.confirmResetTimer(),
		);
		stopAlert.addEventListener("click", () => this.resetAlert());
		endTimerSound.addEventListener("ended", () => this.resetAlert());

		// Listeners de la modale de reset enregistrés une seule fois
		// (avant : ajoutés à chaque clic -> reset exécuté plusieurs fois)
		confirmReset.addEventListener("click", () => {
			this.closeResetModal();
			this.resetTimer();
		});
		cancelReset.addEventListener("click", () => this.closeResetModal());
		confirmResetModal.addEventListener("click", () =>
			this.closeResetModal(),
		);
		confirmResetContent.addEventListener("click", (e) =>
			e.stopPropagation(),
		);

		adjustButtons.forEach((btn) => {
			btn.addEventListener("click", () => {
				this.adjust(Number(btn.dataset.adjustMinutes));
			});
		});

		if (btnMovePlayerScreen) {
			btnMovePlayerScreen.addEventListener("click", () =>
				this.movePlayerScreen(),
			);
		}

		document.addEventListener("keydown", (e) => this.handleShortcuts(e));

		ipcRenderer.on("timer-state", (_, state) => this.render(state));
		ipcRenderer.on("timer-expired", () => this.onExpired());

		ipcRenderer.invoke("timer-get-state").then((state) => {
			if (!this.state) this.render(state);
		});

		// Retraduire les libellés dynamiques lors d'un changement de langue
		if (window.i18n && typeof window.i18n.addObserver === "function") {
			window.i18n.addObserver(() => this.render(this.state));
		}
	},

	// --- Commandes ---

	startTimer() {
		ipcRenderer.send("timer-start");
	},

	stopTimer() {
		ipcRenderer.send("timer-pause");
	},

	toggleTimer() {
		ipcRenderer.send("timer-toggle");
	},

	adjust(minutes) {
		if (!minutes || Number.isNaN(minutes)) return;
		ipcRenderer.send("timer-adjust", minutes * 60 * 1000);
	},

	resetTimer() {
		this.resetAlert();
		ipcRenderer.send("timer-reset");

		message.value = "";
		if (counterMessage) counterMessage.textContent = "0";
		ipcRenderer.send("clear-message");
		window.dispatchEvent(new CustomEvent("player-message-changed", { detail: "" }));
	},

	confirmResetTimer() {
		// Rien à confirmer si la partie n'a pas commencé
		if (!this.isActive) return this.resetTimer();
		confirmResetModal.classList.remove("hidden");
		confirmReset.focus();
	},

	closeResetModal() {
		confirmResetModal.classList.add("hidden");
	},

	async movePlayerScreen() {
		try {
			const result = await ipcRenderer.invoke(
				"player-window-next-display",
			);
			const { notification } = await import("../UI/notification.js");
			if (!result || result.displayCount < 2) {
				notification(
					t(
						"room.singleScreen",
						"Un seul écran détecté : branchez un second écran ou un vidéoprojecteur.",
					),
					"error",
				);
			} else {
				notification(
					`${t("room.playerScreenMoved", "Écran joueurs déplacé")} : ${result.display}`,
					"success",
				);
			}
		} catch (error) {
			console.error("Impossible de déplacer l'écran joueurs:", error);
		}
	},

	// --- Affichage ---

	render(state) {
		if (!state) return;
		this.state = state;

		timer.textContent = formatTimerState(state);

		if (state.isOvertime) {
			timerInitial.textContent = formatDuration(
				Math.round(state.initialDurationMs / 1000),
				state.isPreferenceTimer,
			);
			timerInitial.classList.remove("hidden");
		} else {
			timerInitial.classList.add("hidden");
		}

		const level = getUrgencyLevel(state);
		if (timerMiddle) {
			URGENCY_CLASSES.forEach((cls) => timerMiddle.classList.remove(cls));
			if (level !== "normal") timerMiddle.classList.add(`is-${level}`);
			timerMiddle.dataset.status = state.status;
		}
		if (progressBar) {
			progressBar.style.transform = `scaleX(${getRemainingRatio(state)})`;
		}

		const isRunning = state.status === "running";
		playTimer.classList.toggle("hidden", isRunning);
		stopTimer.classList.toggle("hidden", !isRunning);
		playTimer.textContent =
			state.status === "paused"
				? t("room.resume", "Reprendre")
				: t("room.start", "Commencer");

		if (timerStatus) {
			const labels = {
				idle: t("room.statusIdle", "Prêt"),
				running: t("room.statusRunning", "En cours"),
				paused: t("room.statusPaused", "En pause"),
			};
			const elapsed = formatDuration(
				getGameElapsedSeconds(state),
				state.isPreferenceTimer,
			);
			const result = state.status !== "idle" ? this.sessionResult : null;
			if (result) {
				timerStatus.dataset.status = result.outcome;
				timerStatus.textContent = `${
					result.outcome === "victory"
						? t("session.victory", "Victoire")
						: t("session.defeat", "Défaite")
				} · ${formatDuration(result.gameSeconds, state.isPreferenceTimer)}`;
			} else {
				timerStatus.dataset.status = state.isOvertime
					? "overtime"
					: state.status;
				timerStatus.textContent =
					state.status === "idle"
						? labels.idle
						: `${state.isOvertime ? t("room.statusOvertime", "Temps écoulé") : labels[state.status]} · ${t("room.elapsed", "Écoulé")} ${elapsed}`;
			}
		}
	},

	onExpired() {
		// Couper le son d'ambiance
		ambientSound.pause();
		ambientSound.currentTime = 0;
		btnStopAmbientSound.classList.add("hidden");
		btnAmbientSound.classList.remove("hidden");

		// Ne rien afficher/jouer si aucun son de fin n'a été configuré pour cette salle
		if (endTimerSound.getAttribute("src")) {
			stopAlert.style.display = "flex";
			stopAlert.classList.remove("hidden");
			stopAlert.disabled = false;
			stopAlert.children[0].classList.remove("hidden");
			stopAlert.children[1].classList.add("hidden");

			endTimerSound.currentTime = 0;
			endTimerSound.play().catch(() => {});
		}
	},

	resetAlert() {
		endTimerSound.pause();
		endTimerSound.currentTime = 0;

		stopAlert.style.display = "none";
		stopAlert.classList.add("hidden");
		stopAlert.disabled = false;

		stopAlert.children[0].classList.remove("hidden");
		stopAlert.children[1].classList.add("hidden");
	},

	/**
	 * Raccourcis clavier actifs dans l'écran de la salle, hors saisie de texte :
	 *  Espace : lancer / mettre en pause
	 *  + / -  : ajouter / retirer une minute
	 *  N      : jouer la notification
	 */
	handleShortcuts(e) {
		if (!containerRoom || !containerRoom.classList.contains("activeContent"))
			return;
		if (e.ctrlKey || e.altKey || e.metaKey) return;

		const target = e.target;
		const isTyping =
			target &&
			(target.tagName === "INPUT" ||
				target.tagName === "TEXTAREA" ||
				target.tagName === "SELECT" ||
				target.isContentEditable);
		if (isTyping) return;

		// Un bouton qui a le focus serait aussi "cliqué" par Espace : on le
		// libère pour que le raccourci ne s'exécute qu'une fois.
		if (target && target.tagName === "BUTTON" && e.key === " ") {
			target.blur();
		}

		// Une modale ouverte a la priorité
		if (document.querySelector(".modal:not(.hidden)")) return;

		switch (e.key) {
			case " ":
				e.preventDefault();
				this.toggleTimer();
				break;
			case "+":
			case "=":
				e.preventDefault();
				this.adjust(1);
				break;
			case "-":
				e.preventDefault();
				this.adjust(-1);
				break;
			case "n":
			case "N":
				if (btnNotificationSound && !btnNotificationSound.disabled) {
					btnNotificationSound.click();
				}
				break;
			default:
				break;
		}
	},

	/**
	 * Appelé quand le Game Master quitte la salle : coupe les sons,
	 * remet le timer à zéro et efface le message des joueurs.
	 */
	setupHomeButton() {
		if (ambientSound.currentTime > 0) {
			ambientSound.pause();
			ambientSound.currentTime = 0;

			btnStopAmbientSound.classList.add("hidden");
			btnAmbientSound.classList.remove("hidden");
		}

		if (notificationSound.currentTime > 0) {
			notificationSound.pause();
			notificationSound.currentTime = 0;
		}

		if (this.isActive) {
			this.resetAlert();
			ipcRenderer.send("timer-reset");
		}

		if (message.value !== "") {
			message.value = "";
			if (counterMessage) counterMessage.textContent = "0";
		}
		ipcRenderer.send("clear-message");
		window.dispatchEvent(new CustomEvent("player-message-changed", { detail: "" }));
	},
};

export default timerObj;
