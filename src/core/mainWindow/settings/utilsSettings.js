const { ipcRenderer } = window.electron;
import utils, { writeFile } from "../../utils.js";

// Toujours relire la donnée courante : l'export "dataloaded" est une copie
// figée au chargement du module (vide s'il n'y avait aucune salle).
const getRooms = () => (Array.isArray(utils.dataloaded) ? utils.dataloaded : []);
import { notification } from "../UI/notification.js";
import { tr as _t } from "../../translate.js";

// const inputColor = document.querySelector("#update-color");
// const buttons = document.querySelectorAll("button");
// const containerTimer = document.querySelector("#container-room_timer");
const inputsRadio = document.getElementsByName("preference-timer");
const imgs = document.querySelectorAll("img");

const utilsSettingsObj = {
	isPreferenceTimer: null,

	init() {
		const licenseManager = window.licenseManager;

		const settingsManager = window.settingsManager;
		const savedPreference = settingsManager
			? settingsManager.get("preferenceTimer")
			: undefined;
		this.isPreferenceTimer = !!(
			getRooms()[0]?.isPreferenceTimer ?? savedPreference
		);
		ipcRenderer.send("update-preference", this.isPreferenceTimer);

		if (this.isPreferenceTimer) inputsRadio[0].checked = true;
		else inputsRadio[1].checked = true;

		// Désactiver en version gratuite
		if (!licenseManager.canUseFeature("timerPreference")) {
			inputsRadio.forEach((input) => {
				input.disabled = true;
				input.parentElement.style.opacity = "0.5";
				input.parentElement.title = _t("msg.proRequired", "🔒 Version PRO/BUSINESS requise");
			});
		}

		// inputColor.value = "#e4c600";
		// inputColor.addEventListener("input", this.updateColor.bind(this));

		inputsRadio.forEach((input) => {
			input.addEventListener("click", async () => {
				// Vérifier la licence
				if (!licenseManager.canUseFeature("timerPreference")) {
					notification(
						_t("msg.featureProOnly", "🔒 Cette fonctionnalité est réservée à la version PRO."),
						"error",
					);
					return;
				}

				await this.updatePreferenceTimer(input);
				notification(
					_t("msg.timerPrefSaved", "La préférence du timer a été prise en compte."),
					"success",
				);
			});
		});

		imgs.forEach((img) => {
			img.addEventListener("dragstart", (e) => e.preventDefault());
		});
	},

	// updateColor() {
	//     buttons.forEach((btn) => {
	//         btn.style.background = inputColor.value;
	//     });

	//     containerTimer.style.borderColor = inputColor.value;
	//     containerTimer.style.color = inputColor.value;
	// },

	async updatePreferenceTimer(input) {
		let value;
		if (input.value === "true") value = true;
		if (input.value === "false") value = false;

		if (this.isPreferenceTimer === value) return;

		const rooms = getRooms();
		this.isPreferenceTimer = value;
		rooms.forEach((obj) => {
			obj.isPreferenceTimer = value;
		});

		// Sauvegarder dans settingsManager
		const settingsManager = window.settingsManager;
		if (settingsManager) {
			await settingsManager.set("preferenceTimer", value);
		}

		ipcRenderer.send("update-preference", this.isPreferenceTimer);

		writeFile(rooms);
	},
};

export default utilsSettingsObj;
