const { ipcRenderer } = window.electron;
import { dataloaded, writeFile } from "../../utils.js";
import { notification } from "../UI/notification.js";
import { tr as _t } from "../../translate.js";

const selectDeleteSong = document.querySelector("#delete-song");
const btnDeleteSong = document.querySelector("#validate-delete_song");

const CATEGORIES = ["end_timer", "notification", "ambient"];

const deleteSongFileObj = {
	async init() {
		await this.loadSong();
		btnDeleteSong.addEventListener("click", this.getSoundName.bind(this));
	},

	async loadSong() {
		// Seuls les sons importés par l'utilisateur peuvent être supprimés
		// (les sons livrés avec l'application sont en lecture seule).
		const [alarmSounds, notificationSounds, ambientSounds] =
			await Promise.all(
				CATEGORIES.map((category) => this.getUserSounds(category)),
			);

		const arr = [
			{
				sounds: alarmSounds,
				label: "Son pour l'alarme",
			},
			{
				sounds: notificationSounds,
				label: "Son pour la notification",
			},
			{
				sounds: ambientSounds,
				label: "Son ambiant",
			},
		];

		if (selectDeleteSong.options.length > 1) {
			const optgroups = selectDeleteSong.querySelectorAll("optgroup");

			optgroups.forEach((el) => selectDeleteSong.removeChild(el));
		}

		arr.forEach((obj, index) => {
			this.createOptions(obj.sounds, obj.label, index);
		});
	},

	async getUserSounds(category) {
		const files = await ipcRenderer.invoke("list-sound-files", category);
		return files
			.filter((file) => file.source === "user")
			.map((file) => file.name);
	},

	createOptions(sounds, label, indexArr) {
		const optgroup = document.createElement("optgroup");
		optgroup.label = label;

		sounds.forEach((sound, index) => {
			const option = document.createElement("option");
			option.value = indexArr + "-" + index;
			option.textContent = sound;

			optgroup.appendChild(option);
		});

		selectDeleteSong.appendChild(optgroup);
	},

	async getSoundName() {
		const selectedValue = selectDeleteSong.value;

		if (selectedValue === "") return;

		const indexGroup = Number(selectedValue.split("-")[0]);
		const indexValue = selectedValue.split("-")[1];

		const category = CATEGORIES[indexGroup];
		const soundNames = await this.getUserSounds(category);
		const soundName = soundNames[indexValue];

		if (!soundName) return;

		this.checkSoundIsNotInATimer(soundName, indexGroup);
		await this.deleteSong(category, soundName);
	},

	async deleteSong(category, soundName) {
		const deleted = await ipcRenderer.invoke("delete-user-sound", {
			category,
			fileName: soundName,
		});

		if (!deleted) {
			notification(
				_t("msg.soundDeleteError", "Impossible de supprimer le son \"{name}\".", { name: soundName }),
				"error",
			);
			return;
		}

		await this.loadSong();
		notification(_t("msg.soundDeleted", "Le son \"{name}\" a été supprimé.", { name: soundName }), "success");
	},

	checkSoundIsNotInATimer(soundName, index) {
		dataloaded.forEach((obj) => {
			if (obj.end_timer_sound === soundName) {
				obj.end_timer_sound = null;
			}

			if (obj.notification_sound === soundName) {
				obj.notification_sound = null;
			}

			if (obj.ambient_sound === soundName) {
				obj.ambient_sound = null;
			}
		});

		// Écrire dans le fichier JSON
		writeFile(dataloaded);
	},
};

export default deleteSongFileObj;
