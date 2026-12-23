const fs = require("fs");
const path = require("path");
const { app } = require("electron");

const isDev = process.env.NODE_ENV === "development" || !app.isPackaged;

/**
 * Get path to public resources (images, sounds, etc.) bundled with the app.
 * These are read-only at runtime (inside app.asar.unpacked in production).
 */
function getPublicPath(...segments) {
	if (isDev) {
		return path.join(__dirname, "../../public", ...segments);
	}

	return path.join(
		process.resourcesPath,
		"app.asar.unpacked",
		"public",
		...segments,
	);
}

/**
 * Get path to the bundled default data files (used only to seed userData on first run).
 */
function getBundledDataPath(...segments) {
	if (isDev) {
		return path.join(__dirname, "../../src/data", ...segments);
	}

	return path.join(
		process.resourcesPath,
		"app.asar.unpacked",
		"src",
		"data",
		...segments,
	);
}

/**
 * Get path to the bundled locale files (safe to read directly from inside asar).
 */
function getLocalesPath(...segments) {
	return path.join(app.getAppPath(), "src", "locales", ...segments);
}

/**
 * Get path to writable app data (rooms.json, settings.json, license.json).
 * Always stored in userData so it survives reinstalls/updates and never
 * requires write access to the (potentially admin-protected) install directory.
 */
function getDataPath(...segments) {
	return path.join(app.getPath("userData"), "data", ...segments);
}

/**
 * Get path to user-imported sound files (kept separate from the bundled sounds).
 */
function getUserSoundsPath(...segments) {
	return path.join(app.getPath("userData"), "sounds", ...segments);
}

/**
 * Get path to user-imported assets (custom logo, etc.).
 */
function getUserAssetsPath(...segments) {
	return path.join(app.getPath("userData"), "assets", ...segments);
}

/**
 * Get user data path for custom files created by user
 * Always uses app.getPath("userData") for user-generated content
 */
function getUserDataPath(...segments) {
	return path.join(app.getPath("userData"), ...segments);
}

/**
 * Convert path to file:// URL for use in HTML/CSS
 */
function pathToFileUrl(filePath) {
	return `file:///${filePath.replace(/\\/g, "/")}`;
}

/**
 * Seed the userData data folder from the bundled defaults on first run.
 */
function ensureUserDataInitialized() {
	const dataDir = path.join(app.getPath("userData"), "data");
	fs.mkdirSync(dataDir, { recursive: true });

	const seedFiles = {
		"rooms.json": "[]",
		"settings.json": "{}",
	};

	Object.entries(seedFiles).forEach(([fileName, emptyContent]) => {
		const dest = getDataPath(fileName);
		if (fs.existsSync(dest)) return;

		const bundled = getBundledDataPath(fileName);
		if (fs.existsSync(bundled)) {
			fs.copyFileSync(bundled, dest);
		} else {
			fs.writeFileSync(dest, emptyContent, "utf8");
		}
	});
}

/**
 * Make sure the folders used to store user-imported sounds/assets exist.
 */
function ensureUserFoldersExist() {
	["end_timer", "ambient", "notification"].forEach((category) => {
		fs.mkdirSync(getUserSoundsPath(category), { recursive: true });
	});
	fs.mkdirSync(getUserAssetsPath(), { recursive: true });
}

module.exports = {
	getPublicPath,
	getBundledDataPath,
	getLocalesPath,
	getDataPath,
	getUserSoundsPath,
	getUserAssetsPath,
	getUserDataPath,
	pathToFileUrl,
	ensureUserDataInitialized,
	ensureUserFoldersExist,
	isDev,
};
