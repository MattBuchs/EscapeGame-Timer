const { fs } = window.electron;

// Binding ES "live" : les modules qui font `import { dataloaded }` voient
// toujours le tableau courant (avant, ils gardaient une copie figée au
// chargement et pouvaient réécrire des données périmées dans rooms.json).
// eslint-disable-next-line import/no-mutable-exports
export let dataloaded = [];
let currentData = null;

// Ce que la licence gratuite masque (salles / phrases au-delà des limites).
// Ces éléments ne sont pas affichés, mais ils doivent être réécrits tels quels :
// avant, toute sauvegarde les effaçait définitivement du fichier.
let hiddenRooms = [];
let hiddenPhrasesByRoomId = new Map();

function readRawRooms(filePath) {
	try {
		if (!fs.existsSync(filePath)) return [];
		const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
		return Array.isArray(raw) ? raw : [];
	} catch (error) {
		return [];
	}
}

function rememberHiddenData(rawRooms, visibleRooms) {
	const visibleById = new Map(visibleRooms.map((room) => [room.id, room]));
	hiddenRooms = rawRooms.filter((room) => !visibleById.has(room.id));
	hiddenPhrasesByRoomId = new Map();

	rawRooms.forEach((room) => {
		const visible = visibleById.get(room.id);
		const rawPhrases = Array.isArray(room.phrases) ? room.phrases : [];
		const shown = Array.isArray(visible?.phrases) ? visible.phrases.length : 0;
		if (visible && rawPhrases.length > shown) {
			hiddenPhrasesByRoomId.set(room.id, rawPhrases.slice(shown));
		}
	});
}

/**
 * Identifiant unique pour une nouvelle salle (prend en compte les salles
 * masquées et les suppressions : avant, "nombre de salles + 1" pouvait
 * dupliquer l'id d'une salle existante).
 */
export function nextRoomId() {
	const all = [...(currentData || []), ...hiddenRooms];
	const max = all.reduce((acc, room) => {
		const n = Number(String(room.id || "").replace(/^btn-room_/, ""));
		return Number.isFinite(n) && n > acc ? n : acc;
	}, 0);
	return `btn-room_${max + 1}`;
}

/** Réintègre les données masquées avant d'écrire le fichier. */
function withHiddenData(rooms) {
	const ids = new Set(rooms.map((room) => room.id));
	const merged = rooms.map((room) => {
		const hidden = hiddenPhrasesByRoomId.get(room.id);
		if (!hidden || hidden.length === 0) return room;
		return {
			...room,
			phrases: [...(Array.isArray(room.phrases) ? room.phrases : []), ...hidden],
		};
	});
	hiddenRooms.forEach((room) => {
		if (!ids.has(room.id)) merged.push(room);
	});
	return merged;
}

const utils = {
	filePath: window.electron.ipcRenderer.sendSync(
		"get-data-path-sync",
		"rooms.json",
	),
	get _dataloaded() {
		return currentData;
	},
	set _dataloaded(value) {
		currentData = Array.isArray(value) ? value : [];
		dataloaded = currentData;
	},

	displayTimer(timer, hours, minutes, isPreferenceTimer, timer2) {
		timer.textContent = `${
			hours ? `${hours}${isPreferenceTimer ? "h : " : " : "}` : ""
		}${
			minutes < 10 && isPreferenceTimer === false
				? "0" + minutes
				: minutes
		}${isPreferenceTimer ? "m" : ""} : 0${isPreferenceTimer ? "s" : "0"}`;

		if (timer2) {
			timer2.textContent = `${
				hours ? `${hours}${isPreferenceTimer ? "h : " : " : "}` : ""
			}${
				minutes < 10 && isPreferenceTimer === false
					? "0" + minutes
					: minutes
			}${isPreferenceTimer ? "m" : ""} : 0${
				isPreferenceTimer ? "s" : "0"
			}`;
		}
	},

	openModal(container, modal, modalContent, otherModal, btn, otherBtn) {
		modalContent.addEventListener("click", (e) => e.stopPropagation());

		modal.classList.remove("hidden");

		if (!otherModal.classList.contains("hidden")) {
			otherModal.classList.add("hidden");
		}

		if (!btn.classList.contains("active")) btn.classList.add("active");
		if (otherBtn.classList.contains("active"))
			otherBtn.classList.remove("active");
	},

	closeModal(modal, btn) {
		modal.classList.add("hidden");

		if (btn.classList.contains("active")) btn.classList.remove("active");
	},

	listSounds(soundDirectories) {
		// Plusieurs dossiers alimentent la même liste (sons fournis + sons
		// importés) : on vide chaque liste une seule fois, AVANT de la remplir.
		// Avant, le 2e dossier effaçait les sons du 1er et la liste restait vide.
		const listIds = [...new Set(soundDirectories.map((d) => d.listId))];
		listIds.forEach((listId) => {
			document
				.querySelectorAll(`${listId} .recover-sound`)
				.forEach((el) => el.remove());
		});

		const seen = new Map(listIds.map((id) => [id, new Set()]));

		soundDirectories.forEach((directory) => {
			const listElement = document.querySelector(directory.listId);
			if (!listElement) return;
			let soundFiles = [];
			try {
				soundFiles = fs
					.readdirSync(directory.path)
					.filter((name) => /\.(mp3|wav|ogg|m4a)$/i.test(name));
			} catch (error) {
				soundFiles = [];
			}

			soundFiles.forEach((fileName) => {
				// Un même nom dans les deux dossiers n'apparaît qu'une fois
				if (seen.get(directory.listId).has(fileName)) return;
				seen.get(directory.listId).add(fileName);
				const option = document.createElement("option");
				option.textContent = fileName;
				option.value = fileName;
				option.classList.add("recover-sound");
				listElement.appendChild(option);
			});
		});
	},

	loadData() {
		// Charger les données brutes sans validation au démarrage
		// La validation se fera après l'initialisation du licenseManager
		try {
			if (fs.existsSync(this.filePath)) {
				const fileContent = fs.readFileSync(this.filePath, "utf8");
				this._dataloaded =
					fileContent.trim().length > 1 ? JSON.parse(fileContent) : [];
			} else {
				this._dataloaded = [];
			}
		} catch (error) {
			// Fichier corrompu : ne pas bloquer l'application
			console.error("rooms.json illisible, liste vide utilisée :", error);
			this._dataloaded = [];
		}
		return this._dataloaded;
	},

	/**
	 * Recharger et valider les données avec le validator
	 * À appeler après l'initialisation du licenseManager
	 * @param {object} dataValidator - Instance initialisée du dataValidator
	 */
	reloadAndValidate(dataValidator) {
		if (!dataValidator) {
			return this.loadData();
		}

		try {
			// Lire le fichier brut AVANT validation (le validateur tronque en mémoire)
			const rawRooms = readRawRooms(this.filePath);
			this._dataloaded = dataValidator.validateRooms();
			rememberHiddenData(rawRooms, this._dataloaded);
			return this._dataloaded;
		} catch (error) {
			console.error("Erreur lors de la validation:", error);
			return this.loadData();
		}
	},

	get dataloaded() {
		return currentData || this.loadData();
	},

	writeFile(data) {
		// Garder la source en mémoire synchronisée pour éviter d'attendre un rechargement manuel
		utils._dataloaded = data;

		try {
			// Écriture atomique : un fichier temporaire puis remplacement,
			// pour ne jamais laisser un rooms.json à moitié écrit (coupure, crash).
			const tmpPath = `${utils.filePath}.tmp`;
			fs.writeFileSync(
				tmpPath,
				JSON.stringify(withHiddenData(data), null, 2),
				"utf8",
			);
			fs.renameSync(tmpPath, utils.filePath);
		} catch (err) {
			console.error(
				"Erreur lors de l'écriture des données dans le fichier :",
				err,
			);
			return;
		}

		// Notifier tous les modules UI qu'une donnée room a changé
		if (typeof window !== "undefined") {
			window.dispatchEvent(new Event("rooms-data-updated"));
		}
	},

	showLoadingIndicator() {
		const app = document.querySelector("#app");

		const container = document.createElement("div");
		const loader = document.createElement("div");

		loader.className = "loader";

		// Créer 5 barres pour l'animation
		for (let i = 0; i < 5; i++) {
			const bar = document.createElement("div");
			bar.className = "bar";
			loader.appendChild(bar);
		}

		container.classList.add("spinner");
		container.appendChild(loader);
		app.appendChild(container);
	},

	hideLoadingIndicator() {
		const spinner = document.querySelector(".spinner");

		spinner.remove();
	},
};

utils.loadData();

export const {
	displayTimer,
	openModal,
	closeModal,
	listSounds,
	writeFile,
	filePath,
	showLoadingIndicator,
	hideLoadingIndicator,
	reloadAndValidate,
} = utils;
export default utils;
