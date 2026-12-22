const { ipcRenderer } = window.electron;

const hintsCounterHidden = () =>
	!!document.querySelector("#container-room_timer")?.classList.contains("hide-hints");

const formMessage = document.querySelector("#form-message");
const message = document.querySelector("#message");
const phrasesSelected = document.querySelector("#phrases-select");
const btnClear = document.querySelector("#btn-clear");
const supprMessage = document.querySelector("#img-delete");
const getMessage = document.querySelector("#img-back");
const counterMessage = document.querySelector("#counter-message");
const notificationMessage = document.querySelector("#notification-message");
const playerPreview = document.querySelector("#player-preview");
const playerPreviewText = document.querySelector("#player-preview-text");

const tr = (key, fallback) => {
	const value = window.i18n ? window.i18n.t(key) : key;
	return value === key ? fallback : value;
};

/** Affiche au Game Master ce que les joueurs voient en ce moment. */
function updatePlayerPreview(text) {
	if (!playerPreview || !playerPreviewText) return;
	const isEmpty = !text;
	playerPreview.classList.toggle("is-empty", isEmpty);
	playerPreviewText.textContent = isEmpty
		? tr("room.nothingDisplayed", "Aucun message affiché")
		: text;
	// Le texte est géré dynamiquement : ne pas le laisser retraduire
	if (isEmpty) playerPreviewText.setAttribute("data-i18n", "room.nothingDisplayed");
	else playerPreviewText.removeAttribute("data-i18n");

	// Petit signal visuel : le message vient de changer à l'écran
	playerPreview.classList.remove("is-updated");
	void playerPreview.offsetWidth;
	playerPreview.classList.add("is-updated");
}

window.addEventListener("player-message-changed", (e) =>
	updatePlayerPreview(e.detail),
);

const messagesObj = {
	message: null,
	isNotificationPush: false,

	init() {
		formMessage.addEventListener("submit", this.sendMessage.bind(this));
		btnClear.addEventListener("click", this.clearMessage.bind(this));
		phrasesSelected.addEventListener("change", this.changeValue.bind(this));
		message.addEventListener("input", this.updateSelect.bind(this));
		supprMessage.addEventListener("click", this.deleteMessage.bind(this));
		getMessage.addEventListener("click", this.getMessage.bind(this));
		message.addEventListener("keydown", this.handleKeyDown.bind(this));
	},

	sendMessage(e) {
		e.preventDefault();

		const messageWrited = message.value.trim().slice(0, 230);

		if (messageWrited !== "") {
			if ("selectedIndex" in phrasesSelected) {
				phrasesSelected.selectedIndex = 0;
			}

			const countAsHint = document.querySelector("#count-as-hint");
			ipcRenderer.send("send-message", messageWrited, {
				// Compteur d'indices caché (« Personnaliser ») : les messages ne comptent pas
				countAsHint: hintsCounterHidden() ? false : countAsHint ? countAsHint.checked : true,
			});
			// Décocher ne vaut que pour ce message : le suivant compte à nouveau
			if (countAsHint) countAsHint.checked = true;
			this.message = messageWrited;
			updatePlayerPreview(messageWrited);

			// Message parti : on libère la zone de saisie pour le suivant
			message.value = "";
			counterMessage.textContent = "0";

			// Afficher la confirmation d'envoi
			this.showSendConfirmation();

			if (!this.isNotificationPush) {
				this.isNotificationPush = true;
				notificationMessage.classList.add("notification-message");

				setTimeout(() => {
					notificationMessage.classList.remove(
						"notification-message",
					);
					this.isNotificationPush = false;
				}, 5000);
			}
		}
	},

	showSendConfirmation() {
		// Trouver le bouton d'envoi
		const sendButton = formMessage.querySelector('button[type="submit"]');
		if (!sendButton) return;

		// Créer ou récupérer l'élément de confirmation
		let checkMark = sendButton.querySelector(".send-check");
		if (!checkMark) {
			checkMark = document.createElement("span");
			checkMark.className = "send-check";
			checkMark.textContent = "✓";
			sendButton.appendChild(checkMark);
		}

		// Afficher avec animation
		checkMark.classList.add("show");

		// Masquer après 2 secondes
		setTimeout(() => {
			checkMark.classList.remove("show");
		}, 2000);
	},

	changeValue() {
		// #phrases-select est désormais un champ de recherche (autocomplétion) :
		// la sélection est gérée par phrasesAutocomplete.
		if (!phrasesSelected.options) return;
		const index = phrasesSelected.selectedIndex;

		if (phrasesSelected.options[index].value === "") {
			message.value = "";
			counterMessage.textContent = message.value.length;

			return;
		}

		const value = phrasesSelected.options[index].textContent;
		message.value = value;
		counterMessage.textContent = message.value.length;
	},

	updateSelect() {
		if ("selectedIndex" in phrasesSelected) {
			phrasesSelected.selectedIndex = 0;
		}
		counterMessage.textContent = message.value.length;
	},

	getMessage() {
		if (!this.message) return;
		message.value = this.message;
		counterMessage.textContent = message.value.length;
		message.focus();
	},

	clearMessage() {
		ipcRenderer.send("clear-message");
		updatePlayerPreview("");
	},

	deleteMessage() {
		message.value = "";
		counterMessage.textContent = "0";
		if ("selectedIndex" in phrasesSelected) {
			phrasesSelected.selectedIndex = 0;
		}
	},

	handleKeyDown(e) {
		// Shift+Entrée ou Ctrl+Entrée : envoyer
		if ((e.shiftKey || e.ctrlKey) && e.key === "Enter") this.sendMessage(e);
		if (!e.shiftKey && e.key === "Delete") this.deleteMessage();
		if (e.shiftKey && e.key === "Delete") this.clearMessage();
	},
};

export default messagesObj;
