/**
 * Hook electron-builder (afterPack) : met l'icône et les informations de
 * version dans GameMaster OS.exe.
 *
 * Pourquoi : la config a "signAndEditExecutable": false (l'outil de signature
 * d'electron-builder échoue sur beaucoup de postes Windows). Mais cette option
 * désactive aussi la pose de l'icône : l'exe gardait l'icône d'Electron, et
 * donc les raccourcis (bureau, menu Démarrer) et la barre des tâches aussi.
 */
const path = require("path");
const rcedit = require("rcedit");

exports.default = async function afterPack(context) {
	if (context.electronPlatformName !== "win32") return;

	const appInfo = context.packager.appInfo;
	const { productFilename, productName, version } = appInfo;
	const exe = path.join(context.appOutDir, `${productFilename}.exe`);
	const icon = path.join(context.packager.projectDir, "public/img/app-icon.ico");

	await rcedit(exe, {
		icon,
		"file-version": version,
		"product-version": version,
		"version-string": {
			ProductName: productName,
			FileDescription: productName,
			CompanyName: appInfo.companyName || productName,
			LegalCopyright: appInfo.copyright || "",
			OriginalFilename: `${productFilename}.exe`,
		},
	});
	console.log(`  • icône et version appliquées à ${path.basename(exe)}`);
};
