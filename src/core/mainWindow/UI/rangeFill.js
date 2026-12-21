/**
 * Remplit la piste des curseurs (input[type=range]) jusqu'à la valeur courante
 * via la variable CSS --fill. Les valeurs posées par le code ne déclenchent pas
 * d'événement « input » : on resynchronise donc aussi à l'ouverture d'une modale.
 */
function syncRange(range) {
	const min = Number(range.min || 0);
	const max = Number(range.max || 100);
	const ratio = max > min ? (Number(range.value) - min) / (max - min) : 0;
	range.style.setProperty("--fill", `${Math.round(ratio * 1000) / 10}%`);
}

function syncAll(root = document) {
	root.querySelectorAll('input[type="range"]').forEach(syncRange);
}

document.addEventListener("input", (event) => {
	if (event.target.matches?.('input[type="range"]')) syncRange(event.target);
});

new MutationObserver((mutations) => {
	for (const m of mutations) {
		if (m.target.classList?.contains("modal") && !m.target.classList.contains("hidden")) {
			syncAll(m.target);
		}
	}
}).observe(document.body, { attributes: true, attributeFilter: ["class"], subtree: true });

syncAll();
