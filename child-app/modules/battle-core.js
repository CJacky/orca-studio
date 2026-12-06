/* Shared battle rules for Pocket Battle.
   Loaded as a classic <script> in the browser (exposes window.BattleCore) and
   imported by the link-cable Worker (CommonJS), so both sides resolve rounds
   with exactly the same logic. */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    } else {
        root.BattleCore = api;
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_HP = 100;

    // Elemental type per monster id (the server only needs ids and types)
    const MON_TYPES = {
        voltmouse: 'ELECTRIC',
        firelizard: 'FIRE',
        shellturtle: 'WATER',
        leaffrog: 'GRASS'
    };

    // Every monster shares the same 4-slot layout: STAB, NORMAL, NORMAL, STATUS
    const SLOT_CATEGORY = ['STAB', 'NORMAL', 'NORMAL', 'STATUS'];

    /**
     * Move category matchup (Rock-Paper-Scissors):
     *   STAB   beats STATUS
     *   STATUS beats NORMAL
     *   NORMAL beats STAB
     *
     * Elemental type advantage (bonus "Super Effective!" when winning with a STAB move):
     *   ELECTRIC -> WATER -> FIRE -> GRASS -> ELECTRIC
     */
    const TYPE_ADVANTAGE = {
        ELECTRIC: 'WATER',
        WATER: 'FIRE',
        FIRE: 'GRASS',
        GRASS: 'ELECTRIC'
    };

    function judgeRound(pMove, eMove, playerMon, enemyMon) {
        if (pMove.category === eMove.category) {
            return { winner: 'DRAW', damage: 10, superEffective: false };
        }
        const playerWins =
            (pMove.category === 'STAB' && eMove.category === 'STATUS') ||
            (pMove.category === 'STATUS' && eMove.category === 'NORMAL') ||
            (pMove.category === 'NORMAL' && eMove.category === 'STAB');

        if (playerWins) {
            const isSuper = pMove.category === 'STAB' && TYPE_ADVANTAGE[playerMon.type] === enemyMon.type;
            return { winner: 'PLAYER', damage: isSuper ? 50 : 35, superEffective: isSuper };
        }
        const isSuper = eMove.category === 'STAB' && TYPE_ADVANTAGE[enemyMon.type] === playerMon.type;
        return { winner: 'ENEMY', damage: isSuper ? 50 : 35, superEffective: isSuper };
    }

    function isValidMon(monId) {
        return Object.prototype.hasOwnProperty.call(MON_TYPES, monId);
    }

    function isValidSlot(slot) {
        return Number.isInteger(slot) && slot >= 0 && slot < SLOT_CATEGORY.length;
    }

    /**
     * Resolve one round between side A and side B by monster id and move slot.
     * Returns the outcome from A's point of view plus the new HP of both sides.
     */
    function resolveRound(monA, slotA, monB, slotB, hp) {
        const outcome = judgeRound(
            { category: SLOT_CATEGORY[slotA] },
            { category: SLOT_CATEGORY[slotB] },
            { type: MON_TYPES[monA] },
            { type: MON_TYPES[monB] }
        );
        const next = { a: hp.a, b: hp.b };
        if (outcome.winner === 'PLAYER') next.b = Math.max(0, next.b - outcome.damage);
        else if (outcome.winner === 'ENEMY') next.a = Math.max(0, next.a - outcome.damage);
        else {
            next.a = Math.max(0, next.a - outcome.damage);
            next.b = Math.max(0, next.b - outcome.damage);
        }
        const winner = outcome.winner === 'PLAYER' ? 'A' : outcome.winner === 'ENEMY' ? 'B' : 'DRAW';
        return { winner, damage: outcome.damage, superEffective: outcome.superEffective, hp: next };
    }

    return {
        MAX_HP,
        MON_TYPES,
        SLOT_CATEGORY,
        TYPE_ADVANTAGE,
        judgeRound,
        resolveRound,
        isValidMon,
        isValidSlot
    };
});
