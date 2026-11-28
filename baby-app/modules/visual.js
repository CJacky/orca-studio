/* Shared visual feedback services for Baby App activities. */
(function (window) {
    'use strict';

    const defaultColors = ['#FF6B6B', '#4ECDC4', '#FFE66D', '#FF9F1C', '#9B5DE5', '#1A1A1A'];
    // Upper bound on live particles so frantic multi-touch play cannot flood the DOM.
    const MAX_PARTICLES = 160;
    let liveParticles = 0;

    function randomItem(items) {
        return items[Math.floor(Math.random() * items.length)];
    }

    function spawnParticle(x, y, size, color) {
        if (liveParticles >= MAX_PARTICLES) return null;
        const particle = document.createElement('div');
        particle.className = 'particle';
        particle.style.width = `${size}px`;
        particle.style.height = `${size}px`;
        particle.style.backgroundColor = color;
        particle.style.left = `${x}px`;
        particle.style.top = `${y}px`;
        document.body.appendChild(particle);
        liveParticles += 1;
        return particle;
    }

    function despawn(particle) {
        if (!particle.isConnected) return;
        particle.remove();
        liveParticles -= 1;
    }

    window.ParticleEngine = Object.freeze({
        createTrail(x, y, options = {}) {
            if (Math.random() > (options.frequency ?? 0.4)) return;
            const colors = options.colors || defaultColors;
            const sizeLimit = Math.max(14, Math.round(Math.min(window.innerWidth, window.innerHeight) * 0.0625));
            const size = Math.floor(Math.random() * (sizeLimit - 14 + 1)) + 14;
            const particle = spawnParticle(
                x + (Math.random() * 20 - 10),
                y + (Math.random() * 20 - 10),
                size,
                randomItem(colors)
            );
            if (!particle) return;
            // The CSS fadeOut animation (0.8s) drives the effect; remove when it ends.
            particle.addEventListener('animationend', () => despawn(particle), { once: true });
            setTimeout(() => despawn(particle), 1000);
        },

        createExplosion(x, y, count = 20, colors = defaultColors) {
            const centerX = Math.max(20, Math.min(window.innerWidth - 20, x));
            const centerY = Math.max(20, Math.min(window.innerHeight - 20, y));
            for (let index = 0; index < count; index += 1) {
                const size = Math.floor(Math.random() * 16) + 8;
                const particle = spawnParticle(centerX, centerY, size, randomItem(colors));
                if (!particle) return;
                // Disable the CSS fadeOut so only the Web Animation below runs.
                particle.style.animation = 'none';
                const angle = (index / count) * Math.PI * 2;
                const distance = Math.random() * 70 + 30;
                const offsetX = Math.cos(angle) * distance;
                const offsetY = Math.sin(angle) * distance;
                // Animate transform only (no left/top) so the browser can composite it.
                const animation = particle.animate([
                    { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
                    { transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px)) scale(0)`, opacity: 0 }
                ], { duration: 600 + Math.random() * 300, easing: 'cubic-bezier(0.25, 1, 0.5, 1)', fill: 'forwards' });
                animation.onfinish = () => despawn(particle);
                setTimeout(() => despawn(particle), 1100);
            }
        }
    });
})(window);
