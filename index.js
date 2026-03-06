console.log("SERVER VERSION: barons-ready-v1");
import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { newGameState, startNextRound, resolveRound, roll2d6, deepCopy } from './gameEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 8080;
const rooms = new Map();

app.use(express.static(__dirname));
app.get('*', (req, res) => {
  if (req.path.includes('.')) return res.status(404).send('Not found');
  res.sendFile(path.join(__dirname, 'index.html'));
});

function makeRoomId() {
  const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 5 }, () => alpha[Math.floor(Math.random() * alpha.length)]).join('');
}
function makeSecret() { return crypto.randomBytes(16).toString('hex'); }
function getStartingMoney(n) { return 1000 * n; }

// ── READY SYSTEM ──────────────────────────────────────────────────────────────
// Phase flow (all player-driven):
//   LOBBY  → all ready → deal round → RESEARCH
//   RESEARCH → all ready → INSURANCE
//   INSURANCE → all ready → INVEST
//   INVEST → all submitted → ROLLING
//   ROLLING → roll set AND all ready → auto-resolve → REDEAL (or GAME_OVER)
//   REDEAL → all ready → deal next round → RESEARCH

function readyCount(state, phase) {
  return state.players.filter(p => !!p.round?.[`ready_${phase}`]).length;
}
function allReady(state, phase) {
  return state.players.length > 0 && readyCount(state, phase) === state.players.length;
}
function clearReady(state) {
  for (const p of state.players) {
    if (!p.round) p.round = {};
    for (const k of Object.keys(p.round)) {
      if (k.startsWith('ready_')) delete p.round[k];
    }
  }
}

function tryAdvance(roomId) {
  const state = rooms.get(roomId);
  if (!state || state.game?.isOver) return;
  const phase = state.round.phase;

  if (phase === 'LOBBY' && allReady(state, 'LOBBY') && state.players.length >= 2) {
    clearReady(state);
    rooms.set(roomId, startNextRound(state));
    emitState(roomId);
    return;
  }
  if (phase === 'RESEARCH' && allReady(state, 'RESEARCH')) {
    clearReady(state);
    state.round.phase = 'INSURANCE';
    state.log.push({ t: Date.now(), type: 'PHASE', msg: 'All ready → Insurance' });
    emitState(roomId); return;
  }
  if (phase === 'INSURANCE' && allReady(state, 'INSURANCE')) {
    clearReady(state);
    state.round.phase = 'INVEST';
    state.log.push({ t: Date.now(), type: 'PHASE', msg: 'All ready → Invest' });
    emitState(roomId); return;
  }
  if (phase === 'INVEST' && state.players.every(p => !!p.round?.investmentsSubmitted)) {
    clearReady(state);
    state.round.phase = 'ROLLING';
    state.log.push({ t: Date.now(), type: 'PHASE', msg: 'All invested → Rolling' });
    emitState(roomId); return;
  }
  if (phase === 'ROLLING' && state.round.marketRoll && allReady(state, 'ROLLING')) {
    clearReady(state);
    try {
      const tmp = deepCopy(state);
      for (const p of tmp.players) { p.round._insurancePrePaid = !!p.round?.insurancePaid; p.round._researchPrePaid = true; }
      const { state: next } = resolveRound(tmp, { insurancePrePaid: true, researchPrePaid: true });
      rooms.set(roomId, next);
      emitState(roomId);
    } catch (e) {
      state.log.push({ t: Date.now(), type: 'ERROR', msg: e.message });
      emitState(roomId);
    }
    return;
  }
  if (phase === 'REDEAL' && allReady(state, 'REDEAL')) {
    clearReady(state);
    rooms.set(roomId, startNextRound(state));
    emitState(roomId); return;
  }
}

// ── STATE SERIALISATION ───────────────────────────────────────────────────────

function publicStateFor(socket, state) {
  const isAdmin = socket.data?.isAdmin === true;
  const viewerId = socket.data?.playerId;
  const s = deepCopy(state);
  delete s.adminSecret;

  // Research reveals
  const researched = new Set();
  if (!isAdmin && viewerId) {
    const me = s.players.find(p => p.id === viewerId);
    for (const e of (me?.round?.researchLog || [])) {
      if (e?.projectId != null) researched.add(String(e.projectId));
    }
  }
  s.round.projects = s.round.projects.map(proj => {
    const p = { ...proj };
    if (!isAdmin) {
      p.modifier = { id: 'face_down', name: 'Face-down Modifier', type: 'Hidden' };
      if (researched.has(String(proj.id))) p.modifier = proj.modifier;
      if (s.round.lastResolution) {
        const r = s.round.lastResolution.perProject?.find(x => String(x.projectId) === String(proj.id));
        if (r?.modifier) p.modifier = r.modifier;
      }
    }
    return p;
  });

  // Hide other players' private data but expose ready flags
  s.players = s.players.map(p => {
    if (isAdmin || p.id === viewerId) return p;
    return {
      ...p,
      round: {
        investmentsSubmitted: !!p.round?.investmentsSubmitted,
        boughtInsurance: !!p.round?.boughtInsurance,
        researchPurchases: p.round?.researchPurchases || 0,
        ready_LOBBY:      !!p.round?.ready_LOBBY,
        ready_RESEARCH:   !!p.round?.ready_RESEARCH,
        ready_INSURANCE:  !!p.round?.ready_INSURANCE,
        ready_ROLLING:    !!p.round?.ready_ROLLING,
        ready_REDEAL:     !!p.round?.ready_REDEAL,
      },
    };
  });
  return s;
}

function emitState(roomId) {
  const state = rooms.get(roomId);
  if (!state) return;
  for (const sid of (io.sockets.adapter.rooms.get(roomId) || [])) {
    const sock = io.sockets.sockets.get(sid);
    if (sock) sock.emit('state', publicStateFor(sock, state));
  }
}

// ── SOCKET EVENTS ─────────────────────────────────────────────────────────────

io.on('connection', socket => {

  socket.on('rejoin_room', ({ roomId, playerId, adminSecret } = {}, cb) => {
    roomId = (roomId || '').toUpperCase().trim();
    const state = rooms.get(roomId);
    if (!state) return cb?.({ ok: false, error: 'Room not found' });
    socket.join(roomId);
    socket.data.roomId = roomId;
    if (adminSecret && adminSecret === state.adminSecret) {
      socket.data.isAdmin = true; socket.data.playerId = null;
      cb?.({ ok: true, role: 'admin' });
      socket.emit('state', publicStateFor(socket, state)); return;
    }
    if (playerId) {
      const player = state.players.find(p => p.id === playerId);
      if (!player) return cb?.({ ok: false, error: 'Player not found' });
      socket.data.isAdmin = false; socket.data.playerId = playerId;
      cb?.({ ok: true, role: 'player' });
      socket.emit('state', publicStateFor(socket, state)); return;
    }
    cb?.({ ok: false, error: 'No credentials' });
  });

  socket.on('create_room', ({ adminName, seed } = {}, cb) => {
    const roomId = makeRoomId();
    const secret = makeSecret();
    const state = newGameState({ roomId, adminSecret: secret, seed: seed ?? null });
    state.admin = { name: adminName || 'Admin' };
    rooms.set(roomId, state);
    socket.join(roomId);
    socket.data.roomId = roomId; socket.data.isAdmin = true; socket.data.adminSecret = secret;
    cb?.({ roomId, adminSecret: secret });
    emitState(roomId);
  });

  socket.on('join_room', ({ roomId, name, adminSecret } = {}, cb) => {
    roomId = (roomId || '').toUpperCase().trim();
    const state = rooms.get(roomId);
    if (!state) return cb?.({ ok: false, error: 'Room not found' });
    socket.join(roomId);
    socket.data.roomId = roomId;
    if (adminSecret && adminSecret === state.adminSecret) {
      socket.data.isAdmin = true;
      cb?.({ ok: true, role: 'admin' });
      emitState(roomId); return;
    }
    const nAfter = state.players.length + 1;
    const startMoney = getStartingMoney(nAfter);
    if (state.round.number === 0) {
      for (const p of state.players) { p.money = startMoney; p.startingMoney = startMoney; }
    }
    const id = crypto.randomBytes(8).toString('hex');
    const player = {
      id, name: (name || 'Player').slice(0, 24),
      money: startMoney, startingMoney: startMoney,
      round: { investments: {}, investmentsSubmitted: false, researchPurchases: 0, boughtInsurance: false, researchLog: [] },
    };
    state.players.push(player);
    socket.data.playerId = id; socket.data.isAdmin = false;
    cb?.({ ok: true, role: 'player', playerId: id });
    state.log.push({ t: Date.now(), type: 'JOIN', msg: `${player.name} joined` });
    emitState(roomId);
  });

  // ── PLAYER READY ──────────────────────────────────────────────────────────
  socket.on('player_ready', ({ ready } = {}, cb) => {
    const roomId = socket.data.roomId;
    const state = rooms.get(roomId);
    if (!state) return cb?.({ ok: false, error: 'Room not found' });
    const playerId = socket.data.playerId;
    if (!playerId) return cb?.({ ok: false, error: 'Players only' });
    const p = state.players.find(x => x.id === playerId);
    if (!p) return cb?.({ ok: false, error: 'Player not found' });
    const phase = state.round.phase;
    p.round[`ready_${phase}`] = !!ready;
    cb?.({ ok: true });
    state.log.push({ t: Date.now(), type: 'READY', msg: `${p.name} ${ready ? '✓' : '✗'} ready (${phase})` });
    emitState(roomId);
    tryAdvance(roomId);
  });

  // ── RESEARCH ──────────────────────────────────────────────────────────────
  socket.on('player_buy_research', ({ projectIds }, cb) => {
    const roomId = socket.data.roomId;
    const state = rooms.get(roomId);
    if (!state) return cb?.({ ok: false, error: 'Room not found' });
    const playerId = socket.data.playerId;
    if (!playerId) return cb?.({ ok: false, error: 'Players only' });
    if (state.round.phase !== 'RESEARCH') return cb?.({ ok: false, error: 'Not in research phase' });
    const p = state.players.find(x => x.id === playerId);
    if (!p) return cb?.({ ok: false, error: 'Player not found' });
    const pid = String(Array.isArray(projectIds) ? projectIds[0] : projectIds);
    const proj = state.round.projects.find(x => String(x.id) === pid);
    if (!proj) return cb?.({ ok: false, error: 'Project not found' });
    if (p.money < 100) return cb?.({ ok: false, error: 'Not enough money' });
    p.money -= 100;
    p.round.researchLog = p.round.researchLog || [];
    p.round.researchPurchases = (p.round.researchPurchases || 0) + 1;
    const entry = { t: Date.now(), kind: 'RESEARCH', projectId: String(proj.id), projectName: proj.name, modifier: proj.modifier };
    p.round.researchLog.push(entry);
    cb?.({ ok: true, revealed: [{ projectId: entry.projectId, projectName: entry.projectName, modifier: { id: proj.modifier.id, name: proj.modifier.name, type: proj.modifier.type, text: proj.modifier.text } }] });
    state.log.push({ t: Date.now(), type: 'RESEARCH', msg: `${p.name} researched ${proj.name} (-$100)` });
    emitState(roomId);
  });

  // ── INSURANCE ─────────────────────────────────────────────────────────────
  socket.on('player_buy_insurance', ({ buy }, cb) => {
    const roomId = socket.data.roomId;
    const state = rooms.get(roomId);
    if (!state) return cb?.({ ok: false, error: 'Room not found' });
    const playerId = socket.data.playerId;
    if (!playerId) return cb?.({ ok: false, error: 'Players only' });
    if (state.round.phase !== 'INSURANCE') return cb?.({ ok: false, error: 'Not in insurance phase' });
    const p = state.players.find(x => x.id === playerId);
    if (!p) return cb?.({ ok: false, error: 'Player not found' });
    const had = !!p.round.boughtInsurance;
    if (buy && !had) {
      if (p.money < 300) return cb?.({ ok: false, error: 'Not enough money' });
      p.money -= 300; p.round.boughtInsurance = true; p.round.insurancePaid = true;
    } else if (!buy && had) {
      p.money += 300; p.round.boughtInsurance = false; p.round.insurancePaid = false;
    }
    cb?.({ ok: true });
    state.log.push({ t: Date.now(), type: 'INSURANCE', msg: `${p.name} insurance: ${buy ? 'ON (-$300)' : 'OFF (+$300)'}` });
    emitState(roomId);
  });

  // ── INVEST ────────────────────────────────────────────────────────────────
  socket.on('player_submit_investments', ({ investments }, cb) => {
    const roomId = socket.data.roomId;
    const state = rooms.get(roomId);
    if (!state) return cb?.({ ok: false, error: 'Room not found' });
    const playerId = socket.data.playerId;
    if (!playerId) return cb?.({ ok: false, error: 'Players only' });
    if (state.round.phase !== 'INVEST') return cb?.({ ok: false, error: 'Not in invest phase' });
    const p = state.players.find(x => x.id === playerId);
    if (!p) return cb?.({ ok: false, error: 'Player not found' });
    const inv = investments || {};
    let total = 0;
    const cleaned = {};
    for (const proj of state.round.projects) {
      const amt = Number(inv[proj.id] || 0);
      if (!amt) continue;
      if (amt < 0 || amt % 100 !== 0) return cb?.({ ok: false, error: 'Invalid amount' });
      cleaned[proj.id] = amt; total += amt;
    }
    if (total > p.money) return cb?.({ ok: false, error: `Total $${total} exceeds available $${p.money}` });
    p.round.investments = cleaned; p.round.investmentsSubmitted = true;
    cb?.({ ok: true });
    state.log.push({ t: Date.now(), type: 'INVEST', msg: `${p.name} submitted investments` });
    emitState(roomId);
    tryAdvance(roomId);
  });

  // ── ADMIN: DICE ONLY ──────────────────────────────────────────────────────
  socket.on('admin_roll_market', ({}, cb) => {
    const roomId = socket.data.roomId;
    const state = rooms.get(roomId);
    if (!state) return cb?.({ ok: false, error: 'Room not found' });
    if (!socket.data.isAdmin) return cb?.({ ok: false, error: 'Admin only' });
    if (state.round.phase !== 'ROLLING') return cb?.({ ok: false, error: 'Not in rolling phase' });
    const r = roll2d6();
    state.round.marketRoll = r;
    state.log.push({ t: Date.now(), type: 'ROLL', msg: `Roll: ${r.d1}+${r.d2}=${r.total}` });
    cb?.({ ok: true, roll: r });
    emitState(roomId);
    tryAdvance(roomId);
  });

  socket.on('admin_set_market_roll', ({ d1, d2 }, cb) => {
    const roomId = socket.data.roomId;
    const state = rooms.get(roomId);
    if (!state) return cb?.({ ok: false, error: 'Room not found' });
    if (!socket.data.isAdmin) return cb?.({ ok: false, error: 'Admin only' });
    if (state.round.phase !== 'ROLLING') return cb?.({ ok: false, error: 'Not in rolling phase' });
    const a = Number(d1), b = Number(d2);
    if (![a,b].every(x => Number.isInteger(x) && x >= 1 && x <= 6)) return cb?.({ ok: false, error: 'Invalid dice' });
    state.round.marketRoll = { d1: a, d2: b, total: a+b };
    state.log.push({ t: Date.now(), type: 'ROLL', msg: `Roll set: ${a}+${b}=${a+b}` });
    cb?.({ ok: true });
    emitState(roomId);
    tryAdvance(roomId);
  });

  socket.on('admin_end_game', ({}, cb) => {
    const roomId = socket.data.roomId;
    const state = rooms.get(roomId);
    if (!state || !socket.data.isAdmin) return cb?.({ ok: false, error: 'Not allowed' });
    state.game.isOver = true;
    state.log.push({ t: Date.now(), type: 'GAME_OVER', msg: 'Game ended by admin' });
    cb?.({ ok: true }); emitState(roomId);
  });

  socket.on('admin_save', ({}, cb) => {
    const state = rooms.get(socket.data.roomId);
    if (!state || !socket.data.isAdmin) return cb?.({ ok: false, error: 'Not allowed' });
    cb?.({ ok: true, state });
  });

  socket.on('admin_load', ({ state }, cb) => {
    const roomId = socket.data.roomId;
    const cur = rooms.get(roomId);
    if (!cur || !socket.data.isAdmin) return cb?.({ ok: false, error: 'Not allowed' });
    if (!state || state.roomId !== roomId) return cb?.({ ok: false, error: 'Room mismatch' });
    state.adminSecret = cur.adminSecret;
    rooms.set(roomId, state);
    cb?.({ ok: true }); emitState(roomId);
  });

  socket.on('disconnect', () => {});
});

server.listen(PORT, () => console.log(`The Barons running on port ${PORT}`));
