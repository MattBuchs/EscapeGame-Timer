const { ipcRenderer } = window.electron;
import { hideLoadingIndicator, showLoadingIndicator } from "../../utils.js";
import addRoomObj from "../rooms/addRooms.js";
import updateRoomObj from "../rooms/updateRoom.js";
import { notification } from "../UI/notification.js";
import deleteSongFileObj from "./deleteSongFile.js";
import { tr as _t } from "../../translate.js";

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
			// Fichier choisi dans la boîte de dialogue (path) ou glissé-déposé (File)
			sourcePath: file.path || window.electron.files.getPath(file),
			category: pathName,
			fileName: file.name,
		});

		if (!result.success) {
			return notification(
				_t("msg.fileExists", "Le fichier {name} est déjà présent.", { name: file.name }),
				"error",
			);
		}

		// Ajout de "false" pour reload les endroits ou il y a besoin d'ajouter le nouveau fichier
		addRoomObj.isOptionCreatedInAddRoom = false;
		updateRoomObj.isOptionCreatedInUpdateRoom = false;

		notification(_t("msg.fileAdded", "Le fichier {name} a été ajouté.", { name: file.name }), "success");
	},

	async uploadFiles(files, pathName) {
		// Affiche l'élément de chargement si un fichier est déposé
		if (files.length > 0) {
			showLoadingIndicator();
		}

		for (const file of Array.from(files)) {
			if (file.size === 0) {
				notification(
					_t("msg.genericError", "Une erreur est survenue, veuillez réessayer."),
					"error",
				);
				continue;
			}
			if (file.type !== "audio/mpeg") {
				notification(_t("msg.notAudio", "Le fichier n'est pas un fichier audio."), "error");
				continue;
			}
			if (file.size > this.MAX_FILE_SIZE) {
				notification(_t("msg.fileTooBig", "Le fichier est trop volumineux."), "error");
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
