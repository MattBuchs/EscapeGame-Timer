/**
 * Logo Settings Manager
 * Gère la personnalisation du logo de la seconde fenêtre (PRO/BUSINESS)
 */

const { ipcRenderer, fs, path } = window.electron;
import { notification } from "../UI/notification.js";
import { tr as _t } from "../../translate.js";

const logoSettingsObj = {
	hideLogoCheckbox: null,
	uploadLogoBtn: null,
	deleteLogoBtn: null,
	logoPreview: null,
	logoPreviewImg: null,
	customLogoContainer: null,

	init() {
		this.hideLogoCheckbox = document.getElementById("hide-logo-checkbox");
		this.uploadLogoBtn = document.getElementById("btn-upload-custom-logo");
		this.deleteLogoBtn = document.getElementById("btn-delete-custom-logo");
		this.logoPreview = document.getElementById("custom-logo-preview");
		this.logoPreviewImg = document.getElementById(
			"custom-logo-preview-img",
		);
		this.customLogoContainer = document.getElementById(
			"container-custom-logo",
		);

		const licenseManager = window.licenseManager;

		// Charger les paramètres actuels
		this.loadSettings();

		// Désactiver les fonctionnalités selon la licence
		this.setupLicenseRestrictions(licenseManager);

		// Event listeners
		if (this.hideLogoCheckbox) {
			this.hideLogoCheckbox.addEventListener("change", () => {
				if (!licenseManager || !licenseManager.isPro()) {
					this.hideLogoCheckbox.checked = false;
					notification(
						_t("msg.featurePro", "🔒 Cette fonctionnalité est réservée aux versions PRO/BUSINESS."),
						"error",
					);
					return;
				}
				this.saveHideLogoSetting();
			});
		}

		if (this.uploadLogoBtn) {
			this.uploadLogoBtn.addEventListener("click", () => {
				if (!licenseManager || !licenseManager.isPro()) {
					notification(
						_t("msg.logoPro", "🔒 Le logo personnalisé est réservé aux versions PRO/BUSINESS."),
						"error",
					);
					return;
				}
				this.uploadCustomLogo();
			});
		}

		if (this.deleteLogoBtn) {
			this.deleteLogoBtn.addEventListener("click", () => {
				this.deleteCustomLogo();
			});
		}

		// Drag and drop pour le logo
		this.setupDragAndDrop();
	},

	setupLicenseRestrictions(licenseManager) {
		// Restreindre le masquage du logo (PRO/BUSINESS)
		if (!licenseManager || !licenseManager.isPro()) {
			this.hideLogoCheckbox.disabled = true;
			this.hideLogoCheckbox.parentElement.style.opacity = "0.5";
			this.hideLogoCheckbox.parentElement.title =
				_t("msg.proRequired", "🔒 Version PRO/BUSINESS requise");
		}

		// Restreindre le logo personnalisé (PRO/BUSINESS)
		if (!licenseManager || !licenseManager.isPro()) {
			if (this.uploadLogoBtn) {
				this.uploadLogoBtn.disabled = true;
				this.uploadLogoBtn.style.opacity = "0.5";
				this.uploadLogoBtn.title = _t("msg.proRequired", "🔒 Version PRO/BUSINESS requise");
			}
			if (this.customLogoContainer) {
				this.customLogoContainer.style.opacity = "0.5";
				this.customLogoContainer.style.pointerEvents = "none";
			}
		}

		// Afficher/masquer les badges premium selon la licence
		this.updatePremiumBadgesVisibility(licenseManager);
	},

	async loadSettings() {
		const settingsManager = window.settingsManager;
		if (!settingsManager) return;

		// Charger le paramètre de masquage
		const hideLogo = await settingsManager.get("hideSecondWindowLogo");
		if (this.hideLogoCheckbox && hideLogo !== undefined) {
			this.hideLogoCheckbox.checked = hideLogo;
		}

		// Charger le logo personnalisé s'il existe
		const customLogoPath = await settingsManager.get("customLogoPath");
		if (customLogoPath && fs.existsSync(customLogoPath)) {
			this.showLogoPreview(customLogoPath);
		}
	},

	async saveHideLogoSetting() {
		const settingsManager = window.settingsManager;
		if (!settingsManager) return;

		const isHidden = this.hideLogoCheckbox.checked;
		await settingsManager.set("hideSecondWindowLogo", isHidden);

		// Notifier la seconde fenêtre
		ipcRenderer.send("update-logo-visibility", isHidden);

		notification(
			isHidden
				? _t("msg.logoHidden", "Le logo sera masqué sur l'écran joueurs.")
				: _t("msg.logoShown", "Le logo sera affiché sur l'écran joueurs."),
			"success",
		);
	},

	async uploadCustomLogo() {
		try {
			const result = await ipcRenderer.invoke("open-file-dialog", {
				title: _t("msg.pickLogo", "Sélectionner un logo"),
				filters: [
					{
						name: "Images",
						extensions: ["png", "jpg", "jpeg", "svg", "webp"],
					},
				],
				properties: ["openFile"],
			});

			// Le handler retourne un tableau d'objets ou null
			if (!result || result.length === 0) {
				return;
			}

			const sourcePath = result[0].path;
			await this.saveCustomLogo(sourcePath);
		} catch (error) {
			console.error("Erreur dans uploadCustomLogo:", error);
			notification(
				_t("msg.fileDialogError", "Impossible d'ouvrir le sélecteur de fichier."),
				"error",
			);
		}
	},

	async saveCustomLogo(sourcePath) {
		try {
			// Le fichier est copié par le processus principal dans le dossier
			// utilisateur (jamais dans le dossier d'installation de l'app).
			const destPath = await ipcRenderer.invoke(
				"save-custom-logo",
				sourcePath,
			);

			// Sauvegarder le chemin
			const settingsManager = window.settingsManager;
			if (settingsManager) {
				await settingsManager.set("customLogoPath", destPath);
			}

			// Afficher la prévisualisation
			this.showLogoPreview(destPath);

			// Notifier la seconde fenêtre
			ipcRenderer.send("update-custom-logo", destPath);

			// Recharger la seconde fenêtre pour appliquer les changements
			setTimeout(() => {
				ipcRenderer.send("reload-second-window");
			}, 200);

			notification(_t("msg.logoAdded", "Logo personnalisé ajouté."), "success");
		} catch (error) {
			console.error("Erreur lors de l'upload du logo:", error);
			notification(
				"Erreur lors de l'ajout du logo: " + error.message,
				"error",
			);
		}
	},

	showLogoPreview(logoPath) {
		if (!this.logoPreview || !this.logoPreviewImg) {
			console.error("Elements de preview manquants");
			return;
		}

		// Convertir le chemin en URL avec timestamp pour éviter le cache
		const timestamp = new Date().getTime();
		const logoUrl = `file://${logoPath}?t=${timestamp}`;

		this.logoPreviewImg.src = logoUrl;
		this.logoPreview.classList.remove("hidden");
		this.customLogoContainer.style.display = "none";
	},

	async deleteCustomLogo() {
		const settingsManager = window.settingsManager;
		if (!settingsManager) return;

		const customLogoPath = await settingsManager.get("customLogoPath");

		if (customLogoPath) {
			await ipcRenderer.invoke("delete-custom-logo", customLogoPath);
		}

		// Supprimer de la config
		await settingsManager.set("customLogoPath", null);

		// Masquer la prévisualisation
		this.logoPreview.classList.add("hidden");
		this.customLogoContainer.style.display = "";

		// Notifier la seconde fenêtre
		ipcRenderer.send("update-custom-logo", null);

		// Recharger la seconde fenêtre pour appliquer les changements
		setTimeout(() => {
			ipcRenderer.send("reload-second-window");
		}, 200);

		notification(_t("msg.logoRemoved", "Logo personnalisé supprimé."), "success");
	},

	updatePremiumBadgesVisibility(licenseManager) {
		// Afficher les badges uniquement en version FREE
		const badges = document.querySelectorAll(".premium-badge");
		const isFree = !licenseManager || !licenseManager.isPro();

		badges.forEach((badge) => {
			if (isFree) {
				badge.style.display = "inline-block";
			} else {
				badge.style.display = "none";
			}
		});
	},

	setupDragAndDrop() {
		if (!this.customLogoContainer) return;

		const licenseManager = window.licenseManager;

		this.customLogoContainer.addEventListener("dragover", (e) => {
			e.preventDefault();
			if (licenseManager && licenseManager.isPro()) {
				this.customLogoContainer.classList.add("dragover");
			}
		});

		this.customLogoContainer.addEventListener("dragleave", () => {
			this.customLogoContainer.classList.remove("dragover");
		});

		this.customLogoContainer.addEventListener("drop", async (e) => {
			e.preventDefault();
			this.customLogoContainer.classList.remove("dragover");

			if (!licenseManager || !licenseManager.isPro()) {
				notification(
					_t("msg.logoPro", "🔒 Le logo personnalisé est réservé aux versions PRO/BUSINESS."),
					"error",
				);
				return;
			}

			const file = e.dataTransfer.files[0];
			if (!file) return;
			const filePath = window.electron.files.getPath(file);
			if (!filePath) return;

			// Vérifier que c'est une image
			const validExtensions = [".png", ".jpg", ".jpeg", ".svg", ".webp"];
			const ext = path.extname(filePath).toLowerCase();

			if (!validExtensions.includes(ext)) {
				notification(
					_t("msg.logoFormat", "Format de fichier non supporté. Utilisez PNG, JPG, JPEG, SVG ou WEBP."),
					"error",
				);
				return;
			}

			await this.saveCustomLogo(filePath);
		});
	},
};

export default logoSettingsObj;
