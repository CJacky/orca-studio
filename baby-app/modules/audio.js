/* Shared audio services for Baby App activities. */
(function (window) {
    'use strict';

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const audioContext = AudioContextClass ? new AudioContextClass() : null;
    // Master bus: a gentle limiter keeps many simultaneous notes (multi-touch)
    // from clipping, while single notes pass through unchanged.
    const output = audioContext ? createMasterBus() : null;
    let unlockPromise = null;

    function createMasterBus() {
        const limiter = audioContext.createDynamicsCompressor();
        limiter.threshold.value = -6;
        limiter.knee.value = 6;
        limiter.ratio.value = 12;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.15;
        limiter.connect(audioContext.destination);
        return limiter;
    }
    let warmupSource = null;

    function removeUnlockListeners() {
        ['touchstart', 'touchend', 'pointerdown', 'click'].forEach((eventName) => {
            window.removeEventListener(eventName, unlockAudio, true);
        });
    }

    function unlockAudio() {
        if (!audioContext) return Promise.resolve(false);

        if (audioContext.state !== 'running' && !unlockPromise) {
            const attempt = Promise.resolve(audioContext.resume())
                .then(() => audioContext.state === 'running')
                .catch(() => false);
            unlockPromise = attempt;
            attempt.then(() => {
                if (unlockPromise === attempt) unlockPromise = null;
            });
        }

        if (!warmupSource) {
            const buffer = audioContext.createBuffer(
                1,
                Math.ceil(audioContext.sampleRate * 0.5),
                audioContext.sampleRate
            );
            const source = audioContext.createBufferSource();
            source.buffer = buffer;
            source.connect(output);
            source.onended = () => { warmupSource = null; };
            source.start(0);
            warmupSource = source;
        }

        if (audioContext.state === 'running') {
            removeUnlockListeners();
            return Promise.resolve(true);
        }

        const pendingUnlock = unlockPromise || Promise.resolve(false);
        pendingUnlock.then((isReady) => {
            if (isReady) removeUnlockListeners();
        });
        return pendingUnlock;
    }

    function reverseAudioBuffer(buffer) {
        const reversed = audioContext.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
        for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
            const source = buffer.getChannelData(channel);
            const target = reversed.getChannelData(channel);
            for (let index = 0; index < source.length; index += 1) {
                target[index] = source[source.length - index - 1];
            }
        }
        return reversed;
    }

    function createGeneratedScratchBuffer() {
        const sampleRate = audioContext.sampleRate;
        const length = Math.floor(sampleRate * 1.2);
        const buffer = audioContext.createBuffer(1, length, sampleRate);
        const data = buffer.getChannelData(0);
        const formants = [
            { frequency: 800, q: 5, gain: 1 },
            { frequency: 1250, q: 7, gain: 0.65 }
        ].map(({ frequency, q, gain }) => {
            const omega = 2 * Math.PI * frequency / sampleRate;
            const alpha = Math.sin(omega) / (2 * q);
            return {
                b0: alpha * gain,
                b1: 0,
                b2: -alpha * gain,
                a1: -2 * Math.cos(omega),
                a2: 1 - alpha,
                x1: 0,
                x2: 0,
                y1: 0,
                y2: 0,
                a0: 1 + alpha
            };
        });
        for (let index = 0; index < length; index += 1) {
            const time = index / sampleRate;
            const envelope = Math.min(1, time * 55) * Math.max(0, 1 - time / 1.2);
            const vibrato = 1 + Math.sin(2 * Math.PI * 5 * time) * 0.012;
            const fundamental = 132 * vibrato;
            // A small harmonic stack approximates an open "Ahhh" vocal texture.
            let voice = 0;
            for (let harmonic = 1; harmonic <= 8; harmonic += 1) {
                voice += Math.sin(2 * Math.PI * fundamental * harmonic * time) / harmonic;
            }
            const breath = (Math.random() * 2 - 1) * (0.14 + 0.08 * Math.sin(2 * Math.PI * 7 * time));
            const needleAccent = index < sampleRate * 0.018 ? (Math.random() * 2 - 1) * 0.25 : 0;
            const excitation = voice * 0.2 + breath + needleAccent;
            const formantVoice = formants.reduce((sum, formant) => {
                const output = (formant.b0 * excitation + formant.b1 * formant.x1 + formant.b2 * formant.x2
                    - formant.a1 * formant.y1 - formant.a2 * formant.y2) / formant.a0;
                formant.x2 = formant.x1;
                formant.x1 = excitation;
                formant.y2 = formant.y1;
                formant.y1 = output;
                return sum + output;
            }, 0);
            data[index] = (formantVoice + excitation * 0.12) * envelope;
        }
        let peak = 0;
        for (let index = 0; index < data.length; index += 1) peak = Math.max(peak, Math.abs(data[index]));
        if (peak > 0) {
            const normalization = 0.82 / peak;
            for (let index = 0; index < data.length; index += 1) data[index] *= normalization;
        }
        return buffer;
    }

    function createScratchDeck() {
        if (!audioContext) return null;
        const forwardBuffer = createGeneratedScratchBuffer();
        const reverseBuffer = reverseAudioBuffer(forwardBuffer);
        const vinylFilter = audioContext.createBiquadFilter();
        const saturation = audioContext.createWaveShaper();
        const saturationCurve = new Float32Array(44100);
        const saturationAmount = 12;
        for (let index = 0; index < saturationCurve.length; index += 1) {
            const x = (index * 2) / saturationCurve.length - 1;
            saturationCurve[index] = ((3 + saturationAmount) * x * 20 * (Math.PI / 180))
                / (Math.PI + saturationAmount * Math.abs(x));
        }
        saturation.curve = saturationCurve;
        saturation.oversample = '2x';
        vinylFilter.type = 'lowpass';
        vinylFilter.frequency.setValueAtTime(2600, audioContext.currentTime);
        vinylFilter.Q.setValueAtTime(0.8, audioContext.currentTime);
        saturation.connect(output);
        vinylFilter.connect(saturation);
        const clickBuffer = audioContext.createBuffer(1, Math.ceil(audioContext.sampleRate * 0.008), audioContext.sampleRate);
        const clickData = clickBuffer.getChannelData(0);
        for (let index = 0; index < clickData.length; index += 1) {
            clickData[index] = (Math.random() * 2 - 1) * Math.pow(1 - index / clickData.length, 2);
        }
        let forwardSource = null;
        let reverseSource = null;
        let forwardGain = null;
        let reverseGain = null;
        let stopTimer = null;
        let previousDirection = 0;

        function startSources() {
            if (forwardSource) return;
            const now = audioContext.currentTime;
            const deckOutput = audioContext.createGain();
            forwardGain = audioContext.createGain();
            reverseGain = audioContext.createGain();
            deckOutput.gain.setValueAtTime(1.15, now);
            forwardGain.gain.setValueAtTime(0.001, now);
            reverseGain.gain.setValueAtTime(0.001, now);
            forwardSource = audioContext.createBufferSource();
            reverseSource = audioContext.createBufferSource();
            forwardSource.buffer = forwardBuffer;
            reverseSource.buffer = reverseBuffer;
            forwardSource.loop = true;
            reverseSource.loop = true;
            forwardSource.connect(forwardGain).connect(deckOutput);
            reverseSource.connect(reverseGain).connect(deckOutput);
            deckOutput.connect(vinylFilter);
            forwardSource.start(now);
            reverseSource.start(now);
        }

        function playReversalClick() {
            const source = audioContext.createBufferSource();
            const gain = audioContext.createGain();
            const now = audioContext.currentTime;
            source.buffer = clickBuffer;
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(0.12, now + 0.001);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.008);
            source.connect(gain).connect(vinylFilter);
            source.start(now);
        }

        function move(direction, playbackRate) {
            if (!audioContext) return;
            unlockAudio();
            clearTimeout(stopTimer);
            startSources();
            const now = audioContext.currentTime;
            const rate = Math.max(0.2, Math.min(3, playbackRate));
            const cutoff = Math.min(8000, 800 + rate * 2400);
            vinylFilter.frequency.setTargetAtTime(cutoff, now, 0.015);
            if (previousDirection && previousDirection !== direction) playReversalClick();
            previousDirection = direction;
            const forwardLevel = direction >= 0 ? 0.95 : 0.001;
            const reverseLevel = direction < 0 ? 0.95 : 0.001;
            forwardSource.playbackRate.setTargetAtTime(rate, now, 0.012);
            reverseSource.playbackRate.setTargetAtTime(rate, now, 0.012);
            forwardGain.gain.setTargetAtTime(forwardLevel, now, 0.008);
            reverseGain.gain.setTargetAtTime(reverseLevel, now, 0.008);
        }

        function stop() {
            if (!forwardSource) return;
            const now = audioContext.currentTime;
            forwardGain.gain.setTargetAtTime(0.001, now, 0.018);
            reverseGain.gain.setTargetAtTime(0.001, now, 0.018);
            previousDirection = 0;
            const oldForward = forwardSource;
            const oldReverse = reverseSource;
            forwardSource = null;
            reverseSource = null;
            stopTimer = setTimeout(() => {
                try { oldForward.stop(); oldReverse.stop(); } catch (_) {}
            }, 90);
        }

        return Object.freeze({ move, stop });
    }

    /* Schedules one oscillator note with an exponential decay envelope. */
    function scheduleTone(freq, startTime, duration, type, peakGain, glideUp) {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(freq, startTime);
        if (glideUp) oscillator.frequency.exponentialRampToValueAtTime(freq * 1.15, startTime + duration);
        gain.gain.setValueAtTime(peakGain, startTime);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
        oscillator.connect(gain).connect(output);
        oscillator.start(startTime);
        oscillator.stop(startTime + duration);
    }

    ['touchstart', 'touchend', 'pointerdown', 'click'].forEach((eventName) => {
        window.addEventListener(eventName, unlockAudio, true);
    });

    window.WebAudioEngine = Object.freeze({
        unlock: unlockAudio,
        createScratchDeck,

        playTone(freq, duration = 0.12, type = 'sine', rampGain = true) {
            if (!audioContext) return;
            unlockAudio();
            scheduleTone(freq, audioContext.currentTime, duration, type, 0.2, rampGain);
        },

        playArpeggio(freqs = [523.25, 659.25, 783.99, 1046.50], noteDuration = 0.18, stepTime = 0.05) {
            if (!audioContext) return;
            unlockAudio();
            const baseTime = audioContext.currentTime;
            freqs.forEach((freq, index) => {
                scheduleTone(freq, baseTime + index * stepTime, noteDuration, 'sine', 0.18, false);
            });
        },

        playPluck(freq, duration = 0.9, velocity = 0.7, startOffset = 0) {
            if (!audioContext) return;
            unlockAudio();
            const startTime = audioContext.currentTime + startOffset;
            const oscillator = audioContext.createOscillator();
            const harmonic = audioContext.createOscillator();
            const filter = audioContext.createBiquadFilter();
            const gain = audioContext.createGain();
            oscillator.type = 'triangle';
            harmonic.type = 'sine';
            oscillator.frequency.setValueAtTime(freq, startTime);
            harmonic.frequency.setValueAtTime(freq * 2, startTime);
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(Math.min(2400, freq * 7), startTime);
            filter.frequency.exponentialRampToValueAtTime(Math.max(500, freq * 2), startTime + duration);
            gain.gain.setValueAtTime(0.001, startTime);
            gain.gain.linearRampToValueAtTime(0.14 * velocity, startTime + 0.012);
            gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
            oscillator.connect(filter);
            harmonic.connect(gain);
            filter.connect(gain).connect(output);
            oscillator.start(startTime);
            harmonic.start(startTime);
            oscillator.stop(startTime + duration);
            harmonic.stop(startTime + duration);
        },

        playScratch(direction = 1, intensity = 0.6, part = 'ki') {
            if (!audioContext) return;
            unlockAudio();

            const now = audioContext.currentTime;
            const isWa = part === 'wa';
            const duration = isWa ? 0.16 + Math.min(0.1, Math.abs(intensity) * 0.08) : 0.035 + Math.min(0.045, Math.abs(intensity) * 0.04);
            const strength = Math.min(1, Math.max(0.2, Math.abs(intensity)));
            const startFrequency = isWa ? 110 : (direction < 0 ? 180 : 75);
            const endFrequency = isWa ? 65 : (direction < 0 ? 75 : 180);

            // A quiet low body gives the scratch a club-like thump without becoming a note.
            const oscillator = audioContext.createOscillator();
            const bodyGain = audioContext.createGain();
            const bodyFilter = audioContext.createBiquadFilter();
            oscillator.type = 'triangle';
            oscillator.frequency.setValueAtTime(startFrequency, now);
            oscillator.frequency.exponentialRampToValueAtTime(endFrequency, now + duration);
            bodyFilter.type = 'lowpass';
            bodyFilter.frequency.setValueAtTime(isWa ? 360 : 500 + strength * 450, now);
            bodyFilter.Q.setValueAtTime(isWa ? 0.9 : 2.2, now);
            bodyGain.gain.setValueAtTime(0.001, now);
            bodyGain.gain.linearRampToValueAtTime((isWa ? 0.11 : 0.07) * strength, now + 0.006);
            bodyGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
            oscillator.connect(bodyFilter).connect(bodyGain).connect(output);
            oscillator.start(now);
            oscillator.stop(now + duration);

            // The main scratch character is a short, loud burst whose band-pass sweeps
            // in the direction of the hand, like a real record being moved under a needle.
            const bufferSize = Math.ceil(audioContext.sampleRate * duration);
            const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
            const data = buffer.getChannelData(0);
            const volume = isWa ? Math.min(0.16, 0.05 + strength * 0.1) : Math.min(0.24, 0.09 + strength * 0.15);
            for (let index = 0; index < bufferSize; index += 1) {
                const progress = index / bufferSize;
                const envelope = Math.pow(1 - progress, 0.35);
                const grain = Math.sin(progress * Math.PI * 7) * 0.25 + 0.75;
                data[index] = (Math.random() * 2 - 1) * envelope * grain * volume;
            }

            const source = audioContext.createBufferSource();
            const filter = audioContext.createBiquadFilter();
            const gain = audioContext.createGain();
            source.buffer = buffer;
            filter.type = 'bandpass';
            const scratchStart = isWa ? 3000 : (direction < 0 ? 3600 : 480);
            const scratchEnd = isWa ? 360 : (direction < 0 ? 480 : 3600);
            filter.frequency.setValueAtTime(scratchStart, now);
            filter.frequency.exponentialRampToValueAtTime(scratchEnd, now + duration);
            filter.Q.setValueAtTime(isWa ? 1.5 : 5 + strength * 2, now);
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(1, now + 0.008);
            gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
            source.connect(filter).connect(gain).connect(output);
            source.playbackRate.setValueAtTime(0.92 + strength * 0.2, now);
            source.start(now);
            source.stop(now + duration);
        }
    });
})(window);
