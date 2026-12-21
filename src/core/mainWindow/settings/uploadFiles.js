const { ipcRenderer } = window.electron;
import { hideLoadingIndicator, showLoadingIndicator } from "../../utils.js";
import addRoomObj from "../rooms/addRooms.js";
import updateRoomObj from "../rooms/updateRoom.js";
import { notification } from "../UI/notification.js";
import deleteSongFileObj from "./deleteSongFile.js";

const btnAddFileEndTimer = document.querySelector("#btn-add_file-endtimer");
const btnAddFileNotification = document.querySelector(
	"#btn-add_file-notification",
);
const btnAddFileAmbient = document.querySelector("#btn-add_file-ambient");

const uploadFilesObj = {
	MAX_FILE_SIZE: 524288000, // 500 Mo (en octets)

	init() {
		btnAddFileEndTimer.addEventListener("click", () =>
			this.loadFiles("end_timer"),
		);
		btnAddFileNotification.addEventListener("click", () =>
			this.loadFiles("notification"),
		);
		btnAddFileAmbient.addEventListener("click", () =>
			this.loadFiles("ambient"),
		);
	},

	async loadFiles(pathName) {
		const files = await ipcRenderer.invoke("open-file-dialog");

		if (files) this.uploadFiles(files, pathName);
	},

	async handleFolder(file, pathName) {
		// Le fichier est copié par le processus principal directement dans le
		// dossier utilisateur (jamais dans le dossier d'installation de l'app).
		const result = await ipcRenderer.invoke("save-sound-file", {
			sourcePath: file.path,
			category: pathName,
			fileName: file.name,
		});

		if (!result.success) {
			return notification(
				`Le fichier ${file.name} est déja présent.`,
				"error",
			);
		}

		// Ajout de "false" pour reload les endroits ou il y a besoin d'ajouter le nouveau fichier
		addRoomObj.isOptionCreatedInAddRoom = false;
		updateRoomObj.isOptionCreatedInUpdateRoom = false;

		notification(`Le fichier ${file.name} a été ajouté.`, "success");
	},

	async uploadFiles(files, pathName) {
		// Affiche l'élément de chargement si un fichier est déposé
		if (files.length > 0) {
			showLoadingIndicator();
		}

		for (const file of Array.from(files)) {
			if (file.size === 0) {
				notification(
					"Une erreur est survenue, veuillez réésayer.",
					"error",
				);
				continue;
			}
			if (file.type !== "audio/mpeg") {
				notification("Le fichier n'est pas de type audio.", "error");
				continue;
			}
			if (file.size > this.MAX_FILE_SIZE) {
				notification("Le fichier est trop volumineux.", "error");
				continue;
			}

			await this.handleFolder(file, pathName);
			deleteSongFileObj.loadSong();
		}

		// Masque le chargement une fois le traitement terminé
		setTimeout(() => {
			hideLoadingIndicator();
		}, 300);
	},
};

export default uploadFilesObj;
