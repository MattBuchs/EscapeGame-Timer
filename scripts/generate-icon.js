/**
 * Génère l'icône de l'application (public/img/app-icon.ico + app-icon.png)
 * à partir du logo GameMaster OS.
 *
 * Lancement :  npm run generate-icon
 * (le script tourne dans Electron, qui sert de moteur de rendu : pas de
 * dépendance d'image à installer)
 *
 * - 48 px et plus : le logo complet sur un carré arrondi sombre
 * - 16 à 32 px : le logo serait illisible, on affiche le monogramme « GM »
 */
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const LOGO = path.join(ROOT, "public/img/logo_gamemaster-og_white.png");
const OUT_ICO = path.join(ROOT, "public/img/app-icon.ico");
const OUT_PNG = path.join(ROOT, "public/img/app-icon.png");
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const PNG_SIZE = 512;

const html = `<!doctype html><html><body style="margin:0;background:transparent">
<canvas id="c"></canvas>
<script>
window.render = async (size, logoDataUrl) => {
	const c = document.getElementById("c");
	c.width = size; c.height = size;
	const g = c.getContext("2d");
	g.clearRect(0, 0, size, size);

	// Carré arrondi (marge de 4 % comme les icônes Windows modernes)
	const m = Math.round(size * 0.04);
	const s = size - m * 2;
	const r = s * 0.22;
	g.beginPath();
	g.roundRect(m, m, s, s, r);
	const bg = g.createLinearGradient(0, m, 0, m + s);
	bg.addColorStop(0, "#1e2a44");
	bg.addColorStop(1, "#0a1020");
	g.fillStyle = bg;
	g.fill();

	// Halo bleu discret au centre
	g.save();
	g.clip();
	const glow = g.createRadialGradient(size / 2, size * 0.55, 0, size / 2, size * 0.55, s * 0.62);
	glow.addColorStop(0, "rgba(59,130,246,0.35)");
	glow.addColorStop(1, "rgba(59,130,246,0)");
	g.fillStyle = glow;
	g.fillRect(0, 0, size, size);
	g.restore();

	// Liseré
	if (size >= 32) {
		g.beginPath();
		g.roundRect(m + 0.5, m + 0.5, s - 1, s - 1, r);
		g.strokeStyle = "rgba(255,255,255,0.10)";
		g.lineWidth = Math.max(1, size / 128);
		g.stroke();
	}

	if (size >= 48) {
		const img = new Image();
		img.src = logoDataUrl;
		await img.decode();
		const w = s * 0.84;
		const h = (w * img.height) / img.width;
		g.imageSmoothingQuality = "high";
		g.drawImage(img, (size - w) / 2, (size - h) / 2 + s * 0.02, w, h);
	} else {
		// Monogramme lisible en petite taille
		g.fillStyle = "#ffffff";
		g.textAlign = "center";
		g.textBaseline = "middle";
		g.font = "700 " + Math.round(s * 0.56) + "px Bahnschrift, 'Segoe UI', sans-serif";
		g.fillText("GM", size / 2, size / 2 - s * 0.05);
		g.fillStyle = "#3b82f6";
		const bw = s * 0.5, bh = Math.max(1, Math.round(s * 0.08));
		g.fillRect((size - bw) / 2, m + s * 0.76, bw, bh);
	}
	return c.toDataURL("image/png");
};
</script></body></html>`;

/** Fichier .ico : une entrée PNG par taille (format accepté depuis Windows Vista). */
function buildIco(images) {
	const header = Buffer.alloc(6);
	header.writeUInt16LE(0, 0);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(images.length, 4);
	const entries = [];
	let offset = 6 + images.length * 16;
	for (const { size, data } of images) {
		const e = Buffer.alloc(16);
		e.writeUInt8(size >= 256 ? 0 : size, 0);
		e.writeUInt8(size >= 256 ? 0 : size, 1);
		e.writeUInt8(0, 2);
		e.writeUInt8(0, 3);
		e.writeUInt16LE(1, 4);
		e.writeUInt16LE(32, 6);
		e.writeUInt32LE(data.length, 8);
		e.writeUInt32LE(offset, 12);
		offset += data.length;
		entries.push(e);
	}
	return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

app.whenReady().then(async () => {
	const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
	await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
	const logo = `data:image/png;base64,${fs.readFileSync(LOGO).toString("base64")}`;

	const render = async (size) => {
		const url = await win.webContents.executeJavaScript(`window.render(${size}, ${JSON.stringify(logo)})`);
		return Buffer.from(url.split(",")[1], "base64");
	};

	const images = [];
	for (const size of ICO_SIZES) images.push({ size, data: await render(size) });
	fs.writeFileSync(OUT_ICO, buildIco(images));
	fs.writeFileSync(OUT_PNG, await render(PNG_SIZE));
	console.log(`Icône générée : ${path.relative(ROOT, OUT_ICO)} (${ICO_SIZES.join(", ")} px) et ${path.relative(ROOT, OUT_PNG)}`);
	app.quit();
});
