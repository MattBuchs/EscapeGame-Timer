/**
 * Fenêtre joueurs : simple afficheur de l'état diffusé par le TimerEngine
 * (process principal). Aucun calcul de temps ici -> aucune dérive possible
 * avec l'écran du Game Master, même après un rechargement de la fenêtre.
 */
const { ipcRenderer } = window.electron;
import {
	formatDuration,
	getGameElapsedSeconds,
	formatTimerState,
	getRemainingRatio,
	getUrgencyLevel,
} from "../timeFormat.js";

const container = document.querySelector(".timer2");
const timer = document.querySelector("#timer2-room");
const timerInitial = document.querySelector("#timer-roomNegative");
const progress = document.querySelector("#timer2-progress");
const progressBar = document.querySelector("#timer2-progress-bar");

const URGENCY_CLASSES = ["is-warning", "is-critical", "is-overtime"];

let lastState = null;

// Le chrono doit toujours tenir sur la largeur de l'écran, quel que soit le
// format ("05 : 00", "1 : 00 : 00", "1h : 00m : 00s"...). Les chiffres étant à
// chasse fixe, la largeur ne change qu'avec le nombre de caractères : on ne
// recalcule la taille qu'à ce moment-là (et au redimensionnement).
let fittedLength = -1;
function fitTimer(force = false) {
	const length = timer.textContent.length;
	if (!force && length === fittedLength) return;
	fittedLength = length;

	timer.style.fontSize = "";
	const available = timer.parentElement.clientWidth;
	const needed = timer.scrollWidth;
	if (available > 0 && needed > available) {
		const base = parseFloat(getComputedStyle(timer).fontSize);
		timer.style.fontSize = `${Math.floor((base * available * 0.97) / needed)}px`;
	}
}
window.addEventListener("resize", () => fitTimer(true));

function render(state) {
	if (!state) return;
	const previous = lastState;
	lastState = state;

	// Pause = mode "photo" : on affiche le temps de jeu (complément du chrono GM)
	const isPhoto = state.status === "paused";
	container.classList.toggle("photo", isPhoto);

	timer.textContent = isPhoto
		? formatDuration(
				getGameElapsedSeconds(state),
				state.isPreferenceTimer,
			)
		: formatTimerState(state);
	fitTimer();

	// Temps initial affiché au-dessus du dépassement
	if (state.isOvertime && !isPhoto) {
		timerInitial.textContent = formatDuration(
			Math.round(state.initialDurationMs / 1000),
			state.isPreferenceTimer,
		);
		timerInitial.classList.remove("hidden");
	} else {
		timerInitial.classList.add("hidden");
	}

	// Niveau d'urgence (couleurs / pulsation)
	const level = getUrgencyLevel(state);
	URGENCY_CLASSES.forEach((cls) => container.classList.remove(cls));
	if (level !== "normal") container.classList.add(`is-${level}`);

	// Barre de progression
	if (progress && progressBar) {
		const ratio = getRemainingRatio(state);
		progressBar.style.transform = `scaleX(${ratio})`;
		progress.classList.toggle(
			"hidden",
			state.status === "idle" || state.isOvertime || isPhoto,
		);
	}

	// Petit flash quand le Game Master ajoute / retire du temps
	if (
		previous &&
		previous.durationMs !== state.durationMs &&
		previous.status !== "idle"
	) {
		const cls =
			state.durationMs > previous.durationMs
				? "time-added"
				: "time-removed";
		timer.classList.remove("time-added", "time-removed");
		// Forcer le reflow pour rejouer l'animation
		void timer.offsetWidth;
		timer.classList.add(cls);
	}
}

ipcRenderer.on("timer-state", (_, state) => render(state));

// État initial (utile si la fenêtre est rechargée en pleine partie)
ipcRenderer
	.invoke("timer-get-state")
	.then(render)
	.catch((err) => console.error("Impossible de lire l'état du timer:", err));

export default { render };
