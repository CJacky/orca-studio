// LinkCableArena: one Durable Object per colo that handles matchmaking and
// all battle rooms for that pool. Uses the WebSocket Hibernation API, so any
// per-connection state lives in socket attachments and room state lives in
// Durable Object storage — nothing important is kept only in memory.
import { DurableObject } from 'cloudflare:workers';
import BattleCore from '../../../child-app/modules/battle-core.js';

const SEEK_WINDOW_MS = 4000; // overlap window for two "hold A" presses
const ROOM_IDLE_MS = 10 * 60 * 1000; // drop rooms idle for 10 minutes
const ROOM_MAX_AGE_MS = 60 * 60 * 1000; // hard cap even if someone stays online
const MAX_MESSAGE_BYTES = 1024;
const CODE_ICONS = ['⚡', '🔥', '💧', '🌿', '⭐'];
const TOKEN_RE = /^[A-Za-z0-9-]{16,64}$/;

const other = (role) => (role === 'a' ? 'b' : 'a');

export class LinkCableArena extends DurableObject {
  async fetch(request) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ token: null, roomId: null, role: null, seekAt: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  // ------------------------------------------------------------------
  // Socket helpers
  // ------------------------------------------------------------------

  att(ws) {
    return ws.deserializeAttachment() || {};
  }

  setAtt(ws, patch) {
    ws.serializeAttachment({ ...this.att(ws), ...patch });
  }

  send(ws, msg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket already closing; the close handler will clean up
    }
  }

  socketsFor(roomId, role) {
    return this.ctx.getWebSockets().filter((ws) => {
      const a = this.att(ws);
      return a.roomId === roomId && a.role === role;
    });
  }

  sendRole(room, role, msg) {
    for (const ws of this.socketsFor(room.id, role)) this.send(ws, msg);
  }

  // ------------------------------------------------------------------
  // Room storage
  // ------------------------------------------------------------------

  async getRoom(roomId) {
    return roomId ? (await this.ctx.storage.get(`room:${roomId}`)) || null : null;
  }

  async saveRoom(room) {
    room.updatedAt = Date.now();
    await this.ctx.storage.put(`room:${room.id}`, room);
    await this.ensureAlarm();
  }

  async deleteRoom(room) {
    await this.ctx.storage.delete([
      `room:${room.id}`,
      `token:${room.players.a.token}`,
      `token:${room.players.b.token}`
    ]);
  }

  async ensureAlarm() {
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
    }
  }

  async newTrainerCode() {
    const rooms = await this.ctx.storage.list({ prefix: 'room:' });
    const used = new Set([...rooms.values()].map((r) => r.code));
    for (let i = 0; i < 50; i++) {
      const icon = CODE_ICONS[Math.floor(Math.random() * CODE_ICONS.length)];
      const code = `${icon} ${Math.floor(10 + Math.random() * 90)}`;
      if (!used.has(code)) return code;
    }
    // Pool is crowded; a duplicate code is cosmetic only (rooms are keyed by id)
    return `${CODE_ICONS[0]} ${Math.floor(10 + Math.random() * 90)}`;
  }

  // ------------------------------------------------------------------
  // Perspective-relative views
  // ------------------------------------------------------------------

  snapshot(room, role) {
    const me = room.players[role];
    const opp = room.players[other(role)];
    const revealOpp = room.phase !== 'SELECT';
    return {
      type: 'state_sync',
      code: room.code,
      phase: room.phase,
      round: room.round,
      you: { monId: me.monId, moved: me.slot !== null, rematch: me.rematch },
      opp: {
        monId: revealOpp ? opp.monId : null,
        picked: opp.monId !== null,
        moved: opp.slot !== null,
        rematch: opp.rematch,
        online: opp.online
      },
      hp: { you: room.hp[role], opp: room.hp[other(role)] }
    };
  }

  battleStart(room, role) {
    return {
      type: 'battle_start',
      round: room.round,
      you: room.players[role].monId,
      opp: room.players[other(role)].monId,
      hp: { you: room.hp[role], opp: room.hp[other(role)] }
    };
  }

  // ------------------------------------------------------------------
  // Message dispatch
  // ------------------------------------------------------------------

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_BYTES) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'hello') return this.onHello(ws, msg);

    const a = this.att(ws);
    if (!a.token) return this.send(ws, { type: 'error', reason: 'hello_required' });

    switch (msg.type) {
      case 'seek':
        return this.onSeek(ws);
      case 'cancel_seek':
        return this.setAtt(ws, { seekAt: null });
      case 'pick':
        return this.onPick(ws, msg);
      case 'move':
        return this.onMove(ws, msg);
      case 'rematch':
        return this.onRematch(ws);
      case 'reselect':
        return this.onReselect(ws);
      case 'leave':
        return this.onLeave(ws);
      default:
        return this.send(ws, { type: 'error', reason: 'unknown_type' });
    }
  }

  async onHello(ws, msg) {
    const token = typeof msg.token === 'string' && TOKEN_RE.test(msg.token) ? msg.token : crypto.randomUUID();
    this.setAtt(ws, { token, roomId: null, role: null, seekAt: null });
    this.send(ws, { type: 'welcome', token });

    // Resume an existing room bound to this trainer token
    const roomId = await this.ctx.storage.get(`token:${token}`);
    const room = await this.getRoom(roomId);
    if (!room) return;
    const role = room.players.a.token === token ? 'a' : 'b';

    // Close stale sockets of the same trainer (e.g. a frozen background tab)
    for (const old of this.socketsFor(room.id, role)) {
      if (old !== ws) {
        this.setAtt(old, { roomId: null, role: null });
        try {
          old.close(4000, 'replaced');
        } catch {
          // Already closed
        }
      }
    }

    this.setAtt(ws, { roomId: room.id, role });
    room.players[role].online = true;
    await this.saveRoom(room);
    this.send(ws, this.snapshot(room, role));
    this.sendRole(room, other(role), { type: 'opp_status', online: true });
  }

  async onSeek(ws) {
    const me = this.att(ws);
    if (me.roomId) await this.onLeave(ws);

    const now = Date.now();
    this.setAtt(ws, { seekAt: now });

    // Find the earliest other trainer whose hold overlaps ours
    let partner = null;
    let partnerAtt = null;
    for (const cand of this.ctx.getWebSockets()) {
      if (cand === ws) continue;
      const c = this.att(cand);
      if (!c.token || c.token === me.token || c.roomId || !c.seekAt) continue;
      if (now - c.seekAt > SEEK_WINDOW_MS) continue;
      if (!partnerAtt || c.seekAt < partnerAtt.seekAt) {
        partner = cand;
        partnerAtt = c;
      }
    }
    if (!partner) return;

    const room = {
      id: crypto.randomUUID(),
      code: await this.newTrainerCode(),
      phase: 'SELECT',
      round: 1,
      hp: { a: BattleCore.MAX_HP, b: BattleCore.MAX_HP },
      players: {
        a: { token: partnerAtt.token, monId: null, slot: null, rematch: false, online: true },
        b: { token: me.token, monId: null, slot: null, rematch: false, online: true }
      },
      createdAt: now
    };
    await this.ctx.storage.put({
      [`token:${partnerAtt.token}`]: room.id,
      [`token:${me.token}`]: room.id
    });
    await this.saveRoom(room);

    this.setAtt(partner, { roomId: room.id, role: 'a', seekAt: null });
    this.setAtt(ws, { roomId: room.id, role: 'b', seekAt: null });
    this.send(partner, { type: 'matched', code: room.code });
    this.send(ws, { type: 'matched', code: room.code });
  }

  async loadOwnRoom(ws) {
    const a = this.att(ws);
    const room = await this.getRoom(a.roomId);
    if (!room) {
      if (a.roomId) {
        this.setAtt(ws, { roomId: null, role: null });
        this.send(ws, { type: 'room_closed' });
      }
      return null;
    }
    return { room, role: a.role };
  }

  async onPick(ws, msg) {
    const own = await this.loadOwnRoom(ws);
    if (!own) return;
    const { room, role } = own;
    if (room.phase !== 'SELECT' || room.players[role].monId) return;
    if (!BattleCore.isValidMon(msg.monId)) return this.send(ws, { type: 'error', reason: 'bad_mon' });

    room.players[role].monId = msg.monId;
    const opp = other(role);

    if (room.players[opp].monId) {
      // Both picked: reveal and start the battle simultaneously
      room.phase = 'BATTLE';
      room.round = 1;
      room.hp = { a: BattleCore.MAX_HP, b: BattleCore.MAX_HP };
      room.players.a.slot = room.players.b.slot = null;
      await this.saveRoom(room);
      this.sendRole(room, 'a', this.battleStart(room, 'a'));
      this.sendRole(room, 'b', this.battleStart(room, 'b'));
    } else {
      await this.saveRoom(room);
      this.sendRole(room, opp, { type: 'opp_picked' });
    }
  }

  async onMove(ws, msg) {
    const own = await this.loadOwnRoom(ws);
    if (!own) return;
    const { room, role } = own;
    if (room.phase !== 'BATTLE' || msg.round !== room.round) return;
    if (room.players[role].slot !== null) return;
    if (!BattleCore.isValidSlot(msg.slot)) return this.send(ws, { type: 'error', reason: 'bad_slot' });

    room.players[role].slot = msg.slot;
    const opp = other(role);

    if (room.players[opp].slot === null) {
      await this.saveRoom(room);
      this.sendRole(room, opp, { type: 'opp_moved' });
      return;
    }

    const { a, b } = room.players;
    const res = BattleCore.resolveRound(a.monId, a.slot, b.monId, b.slot, room.hp);
    const resolvedRound = room.round;
    const slots = { a: a.slot, b: b.slot };

    room.hp = res.hp;
    room.round += 1;
    a.slot = b.slot = null;
    if (room.hp.a <= 0 || room.hp.b <= 0) {
      room.phase = 'RESULT';
      a.rematch = b.rematch = false;
    }
    await this.saveRoom(room);

    for (const r of ['a', 'b']) {
      const winner = res.winner === 'DRAW' ? 'DRAW' : res.winner.toLowerCase() === r ? 'YOU' : 'OPP';
      this.sendRole(room, r, {
        type: 'round_result',
        round: resolvedRound,
        yourSlot: slots[r],
        oppSlot: slots[other(r)],
        winner,
        damage: res.damage,
        superEffective: res.superEffective,
        hp: { you: room.hp[r], opp: room.hp[other(r)] },
        phase: room.phase
      });
    }
  }

  async onRematch(ws) {
    const own = await this.loadOwnRoom(ws);
    if (!own) return;
    const { room, role } = own;
    if (room.phase !== 'RESULT' || room.players[role].rematch) return;

    room.players[role].rematch = true;
    const opp = other(role);

    if (room.players[opp].rematch) {
      room.phase = 'BATTLE';
      room.round = 1;
      room.hp = { a: BattleCore.MAX_HP, b: BattleCore.MAX_HP };
      for (const r of ['a', 'b']) {
        room.players[r].slot = null;
        room.players[r].rematch = false;
      }
      await this.saveRoom(room);
      this.sendRole(room, 'a', this.battleStart(room, 'a'));
      this.sendRole(room, 'b', this.battleStart(room, 'b'));
    } else {
      await this.saveRoom(room);
      this.sendRole(room, opp, { type: 'opp_rematch' });
    }
  }

  async onReselect(ws) {
    const own = await this.loadOwnRoom(ws);
    if (!own) return;
    const { room } = own;
    if (room.phase !== 'RESULT') return;

    room.phase = 'SELECT';
    room.round = 1;
    room.hp = { a: BattleCore.MAX_HP, b: BattleCore.MAX_HP };
    for (const r of ['a', 'b']) {
      Object.assign(room.players[r], { monId: null, slot: null, rematch: false });
    }
    await this.saveRoom(room);
    this.sendRole(room, 'a', { type: 'select' });
    this.sendRole(room, 'b', { type: 'select' });
  }

  async onLeave(ws) {
    const a = this.att(ws);
    this.setAtt(ws, { roomId: null, role: null });
    const room = await this.getRoom(a.roomId);
    if (!room) return;
    await this.deleteRoom(room);
    for (const peer of this.socketsFor(room.id, other(a.role))) {
      this.setAtt(peer, { roomId: null, role: null });
      this.send(peer, { type: 'room_closed' });
    }
  }

  // ------------------------------------------------------------------
  // Disconnects and cleanup
  // ------------------------------------------------------------------

  async webSocketClose(ws) {
    await this.onDisconnect(ws);
  }

  async webSocketError(ws) {
    await this.onDisconnect(ws);
  }

  async onDisconnect(ws) {
    const a = this.att(ws);
    this.setAtt(ws, { seekAt: null });
    if (!a.roomId) return;
    // Another live socket may already represent this trainer (reconnect raced the close)
    const stillOnline = this.socketsFor(a.roomId, a.role).some((s) => s !== ws);
    if (stillOnline) return;

    const room = await this.getRoom(a.roomId);
    if (!room) return;
    room.players[a.role].online = false;
    await this.saveRoom(room);
    this.sendRole(room, other(a.role), { type: 'opp_status', online: false });
  }

  async alarm() {
    const now = Date.now();
    const rooms = await this.ctx.storage.list({ prefix: 'room:' });
    let remaining = 0;
    for (const room of rooms.values()) {
      const idle = now - room.updatedAt > ROOM_IDLE_MS;
      const tooOld = now - room.createdAt > ROOM_MAX_AGE_MS;
      if (idle || tooOld) {
        await this.deleteRoom(room);
        for (const r of ['a', 'b']) {
          for (const peer of this.socketsFor(room.id, r)) {
            this.setAtt(peer, { roomId: null, role: null });
            this.send(peer, { type: 'room_closed' });
          }
        }
      } else {
        remaining += 1;
      }
    }
    if (remaining > 0) await this.ctx.storage.setAlarm(now + ROOM_IDLE_MS);
  }
}
