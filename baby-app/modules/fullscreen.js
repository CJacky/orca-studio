/* Shared fullscreen helper for Baby App activities.
   Browsers only allow fullscreen from a user gesture, so the first touch on the
   page hides the browser toolbars (address bar, share, reload, ...). Where the
   Fullscreen API is unavailable (e.g. iPhone Safari), this is a silent no-op. */
(function (window, document) {
    'use strict';

    const root = document.documentElement;
    const request = root.requestFullscreen || root.webkitRequestFullscreen;

    function isFullscreen() {
        return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    }

    function enterFullscreen() {
        if (!request || isFullscreen()) return;
        try {
            const result = request.call(root, { navigationUI: 'hide' });
            if (result && typeof result.catch === 'function') result.catch(() => {});
        } catch (error) {
            // Ignore: fullscreen is a nice-to-have, never block play.
        }
    }

    // Capture phase so it runs even when an activity calls preventDefault().
    // Re-arms on every touch, so leaving fullscreen (e.g. back gesture) is undone
    // on the next tap.
    window.addEventListener('pointerup', enterFullscreen, true);

    window.BabyFullscreen = Object.freeze({ enter: enterFullscreen, isFullscreen });
})(window, document);
