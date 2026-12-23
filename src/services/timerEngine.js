/**
 * TimerEngine - source de vérité unique du chronomètre (process principal).
 *
 * Avant, chaque fenêtre faisait tourner son propre setInterval : les deux
 * écrans finissaient par se décaler (throttling, fenêtre en arrière-plan,
 * rechargement de la fenêtre joueurs...). Ici le temps est calculé à partir de
 * l'horloge (Date.now), et les fenêtres ne font qu'afficher l'état diffusé.
 */
const { EventEmitter } = require("events");

const TICK_MS = 200;
const MIN_DURATION_MS = 0;
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;

class TimerEngine extends EventEmitter {
	constructor() {
		super();
		this.durationMs = 60 * 60 * 1000;
		this.initialDurationMs = this.durationMs;
		this.accumulatedMs = 0; // temps écoulé avant la séquence en cours
		this.runStartedAt = null; // timestamp du dernier "start"
		this.status = "idle"; // idle | running | paused
		this.isPreferenceTimer = false;
		this.hasExpired = false;
		this.interval = null;
		this.lastBroadcastSecond = null;
	}

	getElapsedMs() {
		const running = this.runStartedAt ? Date.now() - this.runStartedAt : 0;
		return this.accumulatedMs + running;
	}

	snapshot() {
		const elapsedMs = this.getElapsedMs();
		const remainingMs = this.durationMs - elapsedMs;
		return {
			status: this.status,
			durationMs: this.durationMs,
			initialDurationMs: this.initialDurationMs,
			elapsedMs,
			remainingMs,
			isOvertime: this.hasExpired,
			isPreferenceTimer: this.isPreferenceTimer,
		};
	}

	/**
	 * Charge une nouvelle durée (sélection d'une salle ou reset).
	 */
	load(hours = 0, minutes = 0, isPreferenceTimer = this.isPreferenceTimer) {
		this._stopTicking();
		const h = Number(hours) || 0;
		const m = Number(minutes) || 0;
		this.durationMs = this._clampDuration((h * 60 + m) * 60 * 1000);
		this.initialDurationMs = this.durationMs;
		this.accumulatedMs = 0;
		this.runStartedAt = null;
		this.status = "idle";
		this.hasExpired = false;
		if (typeof isPreferenceTimer === "boolean") {
			this.isPreferenceTimer = isPreferenceTimer;
		}
		this._emitState();
	}

	start() {
		if (this.status === "running") return;
		this.runStartedAt = Date.now();
		this.status = "running";
		this._startTicking();
		this._emitState();
	}

	pause() {
		if (this.status !== "running") return;
		this.accumulatedMs = this.getElapsedMs();
		this.runStartedAt = null;
		this.status = "paused";
		this._stopTicking();
		this._emitState();
	}

	toggle() {
		if (this.status === "running") this.pause();
		else this.start();
	}

	reset() {
		this.load(
			Math.floor(this.initialDurationMs / 3600000),
			Math.floor((this.initialDurationMs % 3600000) / 60000),
		);
	}

	/**
	 * Ajoute (ou retire si négatif) du temps à la partie en cours.
	 * Pratique pour une pénalité ou un bonus accordé aux joueurs.
	 */
	adjust(deltaMs) {
		const delta = Number(deltaMs) || 0;
		this.durationMs = this._clampDuration(this.durationMs + delta);

		// Si on rajoute du temps après la fin, on repasse en compte à rebours
		if (this.hasExpired && this.durationMs - this.getElapsedMs() > 0) {
			this.hasExpired = false;
		}
		if (this.status === "idle") {
			this.initialDurationMs = this.durationMs;
		}
		this._checkExpired();
		this._emitState();
	}

	/**
	 * Remet le timer dans un état enregistré (reprise après plantage).
	 * S'il tournait, il repart immédiatement ; s'il a atteint zéro pendant la
	 * coupure, l'alarme de fin se déclenche comme d'habitude.
	 */
	restore({ status, durationMs, initialDurationMs, elapsedMs, isOvertime, isPreferenceTimer } = {}) {
		this._stopTicking();
		this.durationMs = this._clampDuration(Number(durationMs) || 0);
		this.initialDurationMs = this._clampDuration(Number(initialDurationMs) || this.durationMs);
		this.accumulatedMs = Math.max(0, Number(elapsedMs) || 0);
		this.hasExpired = !!isOvertime;
		if (typeof isPreferenceTimer === "boolean") this.isPreferenceTimer = isPreferenceTimer;

		if (status === "running") {
			this.runStartedAt = Date.now();
			this.status = "running";
			this._startTicking();
			this._checkExpired();
		} else {
			this.runStartedAt = null;
			this.status = "paused";
		}
		this._emitState();
	}

	setPreference(isPreferenceTimer) {
		this.isPreferenceTimer = !!isPreferenceTimer;
		this._emitState();
	}

	_clampDuration(ms) {
		return Math.min(MAX_DURATION_MS, Math.max(MIN_DURATION_MS, ms));
	}

	_checkExpired() {
		if (
			!this.hasExpired &&
			this.status !== "idle" &&
			this.durationMs - this.getElapsedMs() <= 0
		) {
			this.hasExpired = true;
			this.emit("expired", this.snapshot());
		}
	}

	_startTicking() {
		this._stopTicking();
		this.interval = setInterval(() => {
			this._checkExpired();
			// Ne diffuser qu'une fois par seconde affichée
			const second = Math.floor(this.getElapsedMs() / 1000);
			if (second !== this.lastBroadcastSecond) {
				this._emitState();
			}
		}, TICK_MS);
	}

	_stopTicking() {
		if (this.interval) {
			clearInterval(this.interval);
			this.interval = null;
		}
	}

	_emitState() {
		this.lastBroadcastSecond = Math.floor(this.getElapsedMs() / 1000);
		this.emit("state", this.snapshot());
	}
}

module.exports = TimerEngine;
