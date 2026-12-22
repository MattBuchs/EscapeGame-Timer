/**
 * Fenêtre joueurs : compteur d'indices et écran de fin de partie
 * (victoire / défaite), d'après l'état diffusé par le processus principal.
 */
const { ipcRenderer } = window.electron;
import { formatDuration } from "../timeFormat.js";

const container = document.querySelector(".timer2");
const hints = document.querySelector("#player-hints");
const hintsValue = document.querySelector("#player-hints-value");
const end = document.querySelector("#player-end");
const endEyebrow = document.querySelector("#player-end-eyebrow");
const endTitle = document.querySelector("#player-end-title");
const endTeam = document.querySelector("#player-end-team");
const endTimeLabel = document.querySelector("#player-end-time-label");
const endTime = document.querySelector("#player-end-time");
const endHintsWrap = document.querySelector("#player-end-hints-wrap");
const endHints = document.querySelector("#player-end-hints");

let lastSession = null;
let timerStatus = "idle";

const t = (key, fallback, params) => {
	if (!window.i18n) return fallback;
	const value = window.i18n.t(key, params);
	return value === key ? fallback.replace(/\{(\w+)\}/g, (_, k) => (params ? params[k] ?? "" : "")) : value;
};

function hintsText(session) {
	return session.hintLimit ? `${session.hints} / ${session.hintLimit}` : String(session.hints);
}

function render(session) {
	if (!session) return;
	const previous = lastSession;
	lastSession = session;
	const result = session.result;

	// Compteur : visible pendant la partie, si le Game Master l'a choisi
	const showHints = session.showHintsOnPlayer !== false && timerStatus !== "idle" && !result;
	hints.classList.toggle("hidden", !showHints);
	hintsValue.textContent = hintsText(session);
	hints.classList.toggle("is-limit", !!session.hintLimit && session.hints >= session.hintLimit);
	if (previous && session.hints > previous.hints && showHints) {
		hints.classList.remove("is-bump");
		void hints.offsetWidth;
		hints.classList.add("is-bump");
	}

	// Écran de fin
	container.classList.toggle("is-ended", !!result);
	end.classList.toggle("hidden", !result);
	if (!result) return;

	const victory = result.outcome === "victory";
	end.dataset.outcome = result.outcome;
	endEyebrow.textContent = victory ? t("player.victoryEyebrow", "Mission accomplie") : t("player.defeatEyebrow", "Merci d'avoir joué");
	// « Le temps est écoulé » seulement s'il l'est vraiment (défaite déclarée avant la fin sinon)
	endTitle.textContent = victory
		? t("player.victoryTitle", "Bravo !")
		: result.isOvertime
			? t("player.defeatTitle", "Le temps est écoulé")
			: t("player.defeatTitleEarly", "Partie terminée");
	endTeam.textContent = session.teamName || "";
	endTeam.classList.toggle("hidden", !session.teamName);
	endTimeLabel.textContent = victory ? t("player.victoryTime", "Sortis en") : t("player.gameTime", "Temps de jeu");
	endTime.textContent = formatDuration(result.gameSeconds, result.isPreferenceTimer);
	endHints.textContent = hintsText(session);
	endHintsWrap.classList.toggle("hidden", session.showHintsOnPlayer === false);

	// Rejouer l'apparition quand la fin vient d'être déclarée
	if (!previous || !previous.result) {
		end.classList.remove("is-new");
		void end.offsetWidth;
		end.classList.add("is-new");
	}
}

ipcRenderer.on("session-state", (_, session) => render(session));
ipcRenderer.on("timer-state", (_, state) => {
	if (state.status === timerStatus) return;
	timerStatus = state.status;
	render(lastSession);
});
// Les textes suivent la langue choisie par le Game Master
ipcRenderer.on("language-changed", () => setTimeout(() => render(lastSession), 50));

Promise.all([ipcRenderer.invoke("timer-get-state"), ipcRenderer.invoke("session-get")])
	.then(([state, session]) => {
		if (state) timerStatus = state.status;
		render(session);
	})
	.catch((error) => console.error("Impossible de lire la partie en cours :", error));
