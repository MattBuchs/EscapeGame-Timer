const { ipcRenderer } = window.electron;

const messageSection = document.querySelector(".timer2__message");
const messageReceived = document.querySelector("#message-received");

/**
 * Ajuste la taille du texte à la longueur du message : un indice court
 * s'affiche en grand, un long message reste lisible sans déborder.
 */
function fitMessage(text) {
	const length = text.length;
	let size = "lg";
	if (length > 160) size = "sm";
	else if (length > 80) size = "md";
	messageReceived.dataset.size = size;
}

function showMessage(text) {
	const message = String(text ?? "");
	messageReceived.textContent = message;
	fitMessage(message);

	if (messageSection) {
		messageSection.classList.toggle("is-empty", message === "");
		// Rejouer l'animation d'apparition à chaque nouveau message
		messageSection.classList.remove("is-new");
		void messageSection.offsetWidth;
		if (message) messageSection.classList.add("is-new");
	}
}

ipcRenderer.on("send-message", (_, message) => showMessage(message));
ipcRenderer.on("clear-message", () => showMessage(""));

// Retrouver le message affiché si la fenêtre a été rechargée
ipcRenderer
	.invoke("get-current-message")
	.then((message) => showMessage(message))
	.catch(() => showMessage(""));
