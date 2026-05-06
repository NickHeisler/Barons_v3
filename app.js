/* global io */
const socket = io();

let ROLE = null, ROOM = null, ADMIN_SECRET = null, PLAYER_ID = null, STATE = null;
let CURRENT_ROUND = null, REVEALED = {}, REVEAL_ORDER = [];
let INVEST_FORM_VALUES = {};

const $ = id => document.getElementById(id);
const money = n => (n < 0 ? '-' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
const signedMoney = n => (n >= 0 ? '+' : '-') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
const htmlEscape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ── CHEAT SHEET DATA ──────────────────────────────────────────────────────────

const CHEAT_MACROS = [
  { name: 'Innovation Boom',       shifts: { Growth: +2, Defensive: -1 } },
  { name: 'Commodity Spike',       shifts: { Normal: -2, Growth: +1 } },
  { name: 'Public Safety Mandate', shifts: { Defensive: +2, Growth: -2 } },
  { name: 'Geopolitical Standoff', shifts: { Defensive: +1, Military: -2 } },
  { name: 'Consumer Expansion',    shifts: { Normal: +2, Military: -1 } },
  { name: 'Regulatory Clampdown',  shifts: { Normal: +1, Defensive: -2 } },
  { name: 'War Mobilization',      shifts: { Military: +2, Normal: -2 } },
  { name: 'Credit Crisis',         shifts: { Defensive: +1, Normal: -2, Growth: -2, Military: -2 } },
];
const CHEAT_PROJECTS = [
  { name: 'Municipal Utilities Network',  cls: 'Defensive', table: [{r:'2–4',p:-100},{r:'5–7',p:0},{r:'8–9',p:100},{r:'10–11',p:200},{r:'12',p:300}] },
  { name: 'Food Processing Consortium',   cls: 'Defensive', table: [{r:'2–3',p:-200},{r:'4–6',p:0},{r:'7–8',p:100},{r:'9–10',p:200},{r:'11–12',p:400}] },
  { name: 'Liberty Bonds',                cls: 'Defensive', table: [{r:'2–12',p:100}] },
  { name: 'National Railroad Expansion',  cls: 'Normal',    table: [{r:'2–3',p:-300},{r:'4–6',p:-100},{r:'7–8',p:100},{r:'9–10',p:300},{r:'11–12',p:500}] },
  { name: 'Commercial Banking Expansion', cls: 'Normal',    table: [{r:'2–3',p:-300},{r:'4–5',p:-100},{r:'6–8',p:300},{r:'9–10',p:200},{r:'11–12',p:0}] },
  { name: 'Distillery',                   cls: 'Normal',    table: [{r:'2–3',p:400},{r:'4–5',p:300},{r:'6–7',p:200},{r:'8–9',p:100},{r:'10–11',p:0},{r:'12',p:-100}] },
  { name: 'Steel Foundry Modernization',  cls: 'Growth',    table: [{r:'2–3',p:-300},{r:'4–6',p:-100},{r:'7–8',p:100},{r:'9–10',p:400},{r:'11–12',p:700}] },
  { name: 'Electrical Grid Innovation',   cls: 'Growth',    table: [{r:'2–4',p:-500},{r:'5–7',p:0},{r:'8–9',p:200},{r:'10–12',p:600}] },
  { name: 'Oil Pipeline',                 cls: 'Growth',    table: [{r:'2–4',p:-300},{r:'5–6',p:-100},{r:'7–8',p:200},{r:'9–10',p:400},{r:'11–12',p:600}] },
  { name: 'Arms Manufacturing Contract',  cls: 'Military',  table: [{r:'2–3',p:300},{r:'4–6',p:200},{r:'7–8',p:100},{r:'9–10',p:-100},{r:'11–12',p:-200}] },
  { name: 'Naval Shipyard Expansion',     cls: 'Military',  table: [{r:'2–4',p:-300},{r:'5–6',p:-100},{r:'7–8',p:100},{r:'9–10',p:300},{r:'11–12',p:500}] },
  { name: 'Advanced Weapons R&D',         cls: 'Military',  table: [{r:'2–4',p:-600},{r:'5–7',p:-200},{r:'8–9',p:0},{r:'10–11',p:500},{r:'12',p:1000}] },
  { name: 'Sewer Systems',                cls: 'Defensive', table: [{r:'2–4',p:300},{r:'5–6',p:100},{r:'7',p:0},{r:'8–9',p:-100},{r:'10–12',p:-200}] },
  { name: 'Lumber Mills',                 cls: 'Normal',    table: [{r:'2–5',p:100},{r:'6–9',p:0},{r:'10–12',p:-100}] },
  { name: 'Skyscraper',                   cls: 'Growth',    table: [{r:'2–4',p:300},{r:'5–7',p:200},{r:'8',p:100},{r:'9–12',p:-400}] },
  { name: 'Munitions Plant',              cls: 'Military',  table: [{r:'2–8',p:100},{r:'9–12',p:-200}] },
];
const CHEAT_MODIFIERS = [
  { name: 'Structural Advantage',      type: 'Single',       text: 'If payout is positive → +$200.' },
  { name: 'Demand Stability',          type: 'Single',       text: 'If payout is negative → improve by +$200.' },
  { name: 'Operational Fragility',     type: 'Single',       text: 'If payout is negative → worsen by -$200.' },
  { name: 'Scale Inefficiency',        type: 'Single',       text: 'If over-invested → reduce any positive payout by -$200.' },
  { name: 'Monopoly Amplifier',        type: 'Cross',        text: 'Highest positive payout: all others –$200; this gains half of total removed (ties: no effect).' },
  { name: 'Supply Chain Issues',       type: 'Cross',        text: 'This project gets -$300. Successful projects in same macro group each get +$100.' },
  { name: 'Cost Externalization',      type: 'Cross',        text: 'If –$100 or worse: this +$200; same class projects –$200.' },
  { name: 'Substitute Cannibalization',type: 'Cross',        text: 'If positive and another same-class project also positive: both –$200.' },
  { name: 'Breakthrough Discovery',    type: 'Cross (×1)',   text: 'If payout ≥ +$400 → +$300.' },
  { name: 'Regulatory Backlash',       type: 'Cross (×1)',   text: 'If payout ≥ +$300 → –$300.' },
  { name: 'Catastrophic Non-positive', type: 'Extraordinary',text: 'If payout ≤ –$300 → –$300 more.' },
  { name: 'Systemic Contagion',        type: 'Extraordinary',text: 'If payout ≤ –$300 → ALL projects –$200.' },
];
const CLASS_COLORS = { Defensive: '#4fa8ff', Normal: '#ffd38a', Growth: '#9dffb3', Military: '#ff9aa2' };
const TYPE_COLORS  = { Single: '#cfe3ff', Cross: '#ffd38a', 'Cross (×1)': '#ffd38a', Extraordinary: '#ff9aa2' };

// ── PHASE CONFIG ─────────────────────────────────────────────────────────────
// Labels and instructions shown next to the ready checkbox for each phase.
const PHASE_INFO = {
  LOBBY:     { title: 'Ready to start?',          desc: 'Check in when ready. Game deals once all players are ready.' },
  RESEARCH:  { title: 'Done with research?',      desc: 'Buy research ($100/project) then check ready. All ready → moves to Insurance.' },
  INSURANCE: { title: 'Done with insurance?',     desc: 'Toggle insurance if you want it ($300), then check ready. All ready → moves to Invest.' },
  ROLLING:   { title: 'Seen the roll result?',    desc: 'Admin will roll the dice. Check ready once you\'ve noted the result. All ready → auto-resolves.' },
  REDEAL:    { title: 'Ready for next round?',    desc: 'Review results, then check ready. All ready → deals next round.' },
};

// ── CHEAT SHEET ───────────────────────────────────────────────────────────────

function renderCheatSheet() {
  const el = $('cheatSheet');
  if (!el || el.dataset.loaded === '1') return;
  el.dataset.loaded = '1';

  const macroRows = CHEAT_MACROS.map(m => {
    const shifts = Object.entries(m.shifts).map(([cls, v]) => {
      const color = CLASS_COLORS[cls] || '#e8eef6';
      return `<span style="color:${color}">${cls} ${v > 0 ? '+' : ''}${v}</span>`;
    }).join(', ');
    return `<tr><td><b>${htmlEscape(m.name)}</b></td><td class="tiny">${shifts}</td></tr>`;
  }).join('');

  const classSections = ['Defensive','Normal','Growth','Military'].map(cls => {
    const color = CLASS_COLORS[cls];
    const cards = CHEAT_PROJECTS.filter(p => p.cls === cls).map(p => {
      const cells = p.table.map(row => {
        const c = row.p > 0 ? 'success' : row.p < 0 ? 'bad' : 'warn';
        return `<td class="mono tiny ${c}" style="text-align:center">${row.p > 0 ? '+' : ''}$${row.p}<br/><span class="muted" style="font-size:10px">${row.r}</span></td>`;
      }).join('');
      return `<div style="margin-bottom:8px"><div style="font-size:12px"><b>${htmlEscape(p.name)}</b></div>
        <table style="width:auto"><tbody><tr>${cells}</tr></tbody></table></div>`;
    }).join('');
    return `<div style="margin-bottom:12px">
      <div style="color:${color};font-weight:bold;font-size:13px;margin-bottom:6px;border-bottom:1px solid ${color}33;padding-bottom:3px">${cls}</div>${cards}</div>`;
  }).join('');

  const modRows = CHEAT_MODIFIERS.map(m => {
    const color = TYPE_COLORS[m.type] || '#e8eef6';
    return `<tr><td style="white-space:nowrap"><b>${htmlEscape(m.name)}</b></td>
      <td><span class="pill" style="color:${color}">${htmlEscape(m.type)}</span></td>
      <td class="tiny">${htmlEscape(m.text)}</td></tr>`;
  }).join('');

  el.innerHTML = `<details><summary style="cursor:pointer"><b>Cheat Sheet</b> — Macros, Projects &amp; Modifiers</summary>
    <div style="margin-top:12px">
      <div style="font-size:14px;font-weight:bold;margin-bottom:6px">Macro Regimes (roll shifts only)</div>
      <div style="overflow:auto;margin-bottom:16px"><table><thead><tr><th>Macro</th><th>Roll Shifts</th></tr></thead><tbody>${macroRows}</tbody></table></div>
      <div style="font-size:14px;font-weight:bold;margin-bottom:8px">Projects — Payout per $100 invested</div>
      <div style="columns:2;column-gap:16px;margin-bottom:16px">${classSections}</div>
      <div style="font-size:14px;font-weight:bold;margin-bottom:6px">Modifiers</div>
      <div style="overflow:auto"><table><thead><tr><th>Modifier</th><th>Type</th><th>Effect</th></tr></thead><tbody>${modRows}</tbody></table></div>
    </div></details>`;
}

// ── SHOW APP ──────────────────────────────────────────────────────────────────

function showApp() {
  renderCheatSheet();
  $('landing').style.display = 'none';
  $('app').style.display = 'block';
  $('roomId').textContent = ROOM;
  $('rolePill').textContent = ROLE === 'admin' ? 'ADMIN' : 'PLAYER';
  $('rolePill').className = 'pill';
  $('adminPanel').style.display = ROLE === 'admin' ? 'block' : 'none';
  $('playerPanel').style.display = ROLE === 'player' ? 'block' : 'none';
}

// ── RECONNECT ─────────────────────────────────────────────────────────────────

socket.on('connect', () => {
  if (!ROOM || !ROLE) return;
  socket.emit('rejoin_room', { roomId: ROOM, playerId: PLAYER_ID || undefined, adminSecret: ADMIN_SECRET || undefined },
    resp => { if (!resp?.ok) console.warn('Rejoin failed:', resp?.error); });
});

// ── SCOREBOARD ────────────────────────────────────────────────────────────────

function renderScoreboard() {
  const el = $('scoreboard');
  if (!el) return;
  const maxRounds = STATE?.game?.maxRounds || 5;
  const players = [...(STATE?.players || []), ...(STATE?.eliminatedPlayers || [])];
  if (!players.length) { el.innerHTML = '<h3>Scoreboard</h3><div class="muted tiny">No players yet.</div>'; return; }
  players.sort((a, b) => (!!a.eliminatedAtRound - !!b.eliminatedAtRound) || (b.money - a.money));
  const hdrRounds = Array.from({ length: maxRounds }, (_, i) => `<th class="mono">R${i+1}</th>`).join('');
  const rows = players.map(p => {
    const byRound = new Map((p.history || []).map(h => [h.round, h.net]));
    const roundCells = Array.from({ length: maxRounds }, (_, i) => {
      const net = byRound.get(i+1);
      if (net == null) return '<td class="mono muted">—</td>';
      return `<td class="mono ${net >= 0 ? 'success' : 'bad'}">${signedMoney(net)}</td>`;
    }).join('');
    const totalNet = (p.money ?? 0) - (p.startingMoney ?? p.money ?? 0);
    const elimTag = p.eliminatedAtRound ? ` <span class="pill">ELIM R${p.eliminatedAtRound}</span>` : '';
    return `<tr><td><b>${htmlEscape(p.name||'Player')}</b>${elimTag}</td>${roundCells}
      <td class="mono"><b>${money(p.money??0)}</b><div class="tiny ${totalNet>=0?'success':'bad'}">${signedMoney(totalNet)}</div></td></tr>`;
  }).join('');
  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
    <h3 style="margin:0">Scoreboard</h3>
    <div class="muted tiny">${STATE?.game?.isOver ? '<span class="pill">FINAL</span>' : 'Updates after each round.'}</div></div>
    <div style="overflow:auto;margin-top:8px"><table>
      <thead><tr><th>Player</th>${hdrRounds}<th>Total</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
}

// ── MACRO DETAILS ─────────────────────────────────────────────────────────────

function renderMacroDetails() {
  const el = $('macroDetails');
  if (!el) return;
  const macro = STATE?.round?.macro;
  if (!macro) { el.innerHTML = '<h3>Macro Regime</h3><div class="muted tiny">No macro yet.</div>'; return; }
  const shifts = Object.entries(macro.rollShiftByClass || {}).map(([cls, v]) => {
    const sign = v >= 0 ? '+' : '';
    return `<li><span class="pill mono">${htmlEscape(cls)}</span> roll shift: <span class="mono ${v>=0?'success':'bad'}">${sign}${v}</span></li>`;
  }).join('');
  el.innerHTML = `<h3 style="margin:0 0 6px">Macro: <b>${htmlEscape(macro.name)}</b></h3>
    <div class="tiny"><ul style="margin:0 0 10px 18px;padding:0">${shifts||'<li class="muted">No shifts.</li>'}</ul>
    <div class="muted tiny">Macro only shifts the roll, not payouts directly.</div></div>`;
}

// ── READY CHECK ───────────────────────────────────────────────────────────────

function renderReadyCheck(me, phase, gameOver) {
  const el = $('readyPanel');
  if (!el) return;

  // INVEST: ready is implicit via submit button
  if (phase === 'INVEST') {
    const submitted = !!me.round?.investmentsSubmitted;
    el.innerHTML = submitted
      ? `<div class="card" style="background:#0a1a0a;border-left:3px solid #9dffb3;padding:10px 14px">
           <span class="success" style="font-weight:bold">✓ Investments submitted</span>
           <div class="muted tiny" style="margin-top:4px">Waiting for all players to submit…</div>
         </div>`
      : '';
    return;
  }

  // ROLLING: wait for admin to roll first
  if (phase === 'ROLLING' && !STATE?.round?.marketRoll) {
    el.innerHTML = `<div class="card" style="background:#0e1520;padding:10px 14px">
      <div style="font-weight:bold">Waiting for dice roll</div>
      <div class="muted tiny" style="margin-top:4px">Admin is rolling the market dice…</div>
    </div>`;
    return;
  }

  // ROLLING: show roll result then ready check
  if (phase === 'ROLLING' && STATE?.round?.marketRoll) {
    const roll = STATE.round.marketRoll;
    const info = PHASE_INFO[phase];
    const isReady = !!me.round?.ready_ROLLING;
    const readyCt = (STATE?.players || []).filter(p => !!p.round?.ready_ROLLING).length;
    const total = STATE?.players?.length || 0;
    el.innerHTML = `<div class="card" style="background:#0e1520;padding:10px 14px">
      <div style="margin-bottom:8px">
        <span style="font-weight:bold">Market Roll: </span>
        <span class="mono success" style="font-size:18px">${roll.d1} + ${roll.d2} = <b>${roll.total}</b></span>
      </div>
      ${renderReadyCheckInner(info, isReady, readyCt, total, gameOver)}
    </div>`;
    attachReadyHandler();
    return;
  }

  const info = PHASE_INFO[phase];
  if (!info) { el.innerHTML = ''; return; }
  const isReady = !!me.round?.[`ready_${phase}`];
  const readyCt = (STATE?.players || []).filter(p => !!p.round?.[`ready_${phase}`]).length;
  const total = STATE?.players?.length || 0;
  el.innerHTML = `<div class="card" style="background:#0e1520;padding:10px 14px">
    ${renderReadyCheckInner(info, isReady, readyCt, total, gameOver)}
  </div>`;
  attachReadyHandler();
}

function renderReadyCheckInner(info, isReady, readyCt, total, gameOver) {
  return `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
    <div>
      <div style="font-weight:bold">${htmlEscape(info.title)}</div>
      <div class="muted tiny" style="margin-top:3px">${htmlEscape(info.desc)}</div>
      <div class="tiny" style="margin-top:4px"><span class="mono">${readyCt}/${total}</span> players ready</div>
    </div>
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:14px;white-space:nowrap">
      <input type="checkbox" id="readyCheckbox" ${isReady ? 'checked' : ''} ${gameOver ? 'disabled' : ''}
        style="width:18px;height:18px;cursor:pointer;accent-color:#9dffb3" />
      <span class="${isReady ? 'success' : ''}" style="font-weight:bold">${isReady ? '✓ Ready' : 'Mark Ready'}</span>
    </label>
  </div>`;
}

function attachReadyHandler() {
  const cb = $('readyCheckbox');
  if (!cb) return;
  cb.onchange = () => {
    const ready = cb.checked;
    socket.emit('player_ready', { ready }, resp => {
      if (!resp?.ok) { cb.checked = !ready; alert(resp?.error || 'Error'); }
    });
  };
}

// ── MAIN RENDER ───────────────────────────────────────────────────────────────

function render() {
  if (!STATE) return;

  const phase = STATE.round.phase;
  const gameOver = !!STATE.game?.isOver;

  // Reset caches on new round
  if (ROLE === 'player' && STATE.round.number != null) {
    if (CURRENT_ROUND === null) CURRENT_ROUND = STATE.round.number;
    else if (CURRENT_ROUND !== STATE.round.number) {
      CURRENT_ROUND = STATE.round.number;
      REVEALED = {}; REVEAL_ORDER = []; INVEST_FORM_VALUES = {};
    }
  }

  $('phase').textContent = phase || '—';
  $('roundNum').textContent = String(STATE.round.number || 0);
  $('macroName').textContent = STATE.round.macro?.name || '—';

  renderScoreboard();
  renderMacroDetails();
  renderCheatSheet();
  renderPayoutCalculator();

  // Players list — show name, money, status, ready badge
  const players = STATE.players || [];
  const readyKey = `ready_${phase}`;
  $('players').innerHTML = players.map(p => {
    const bits = [];
    if (p.round?.investmentsSubmitted) bits.push('<span class="pill">invested</span>');
    if (p.round?.boughtInsurance) bits.push('<span class="pill">insured</span>');
    if ((p.round?.researchPurchases || 0) > 0) bits.push(`<span class="pill">research ×${p.round.researchPurchases}</span>`);
    // For INVEST phase, "ready" = submitted
    const isReady = phase === 'INVEST'
      ? !!p.round?.investmentsSubmitted
      : !!p.round?.[readyKey];
    const badge = isReady
      ? '<span class="pill" style="color:#9dffb3;border-color:#9dffb3">✓ ready</span>'
      : '<span class="pill muted">waiting</span>';
    return `<div class="card" style="background:#0e1520;margin:8px 0">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
        <div><div><b>${htmlEscape(p.name)}</b></div><div class="mono">${money(p.money)}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${bits.join('')}${badge}</div>
      </div></div>`;
  }).join('') || '<div class="muted">No players yet.</div>';

  // Projects list
  const projects = STATE.round.projects || [];
  $('projects').innerHTML = projects.map(p => {
    let shownMod = p.modifier;
    if (ROLE === 'player' && shownMod?.type === 'Hidden') {
      const m = REVEALED['id:'+p.id] || REVEALED['name:'+p.name];
      if (m) shownMod = m.modifier;
    }
    const mod = shownMod ? `${htmlEscape(shownMod.name)} <span class="muted">(${htmlEscape(shownMod.type)})</span>` : '—';
    const cheat = CHEAT_PROJECTS.find(c => p.name.startsWith(c.name.slice(0,12)));
    const rollTable = cheat ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px">${
      cheat.table.map(row => {
        const c = row.p > 0 ? 'success' : row.p < 0 ? 'bad' : 'warn';
        return `<div style="text-align:center;background:#0b0f14;border-radius:6px;padding:3px 6px;min-width:36px">
          <div class="mono tiny ${c}">${row.p > 0 ? '+' : ''}$${row.p}</div>
          <div class="muted" style="font-size:10px">${row.r}</div></div>`;
      }).join('')}</div>` : '';
    const color = CLASS_COLORS[p.class] || '#e8eef6';
    return `<div class="card" style="background:#0e1520;margin:8px 0">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div style="flex:1"><div><b>${htmlEscape(p.name)}</b> <span class="pill" style="color:${color}">${htmlEscape(p.class)}</span></div>${rollTable}</div>
        <div class="tiny" style="text-align:right;white-space:nowrap"><div class="muted">Modifier</div><div>${mod}</div></div>
      </div></div>`;
  }).join('') || '<div class="muted">No projects dealt yet.</div>';

  // Player panel
  if (ROLE === 'player') {
    const me = STATE.players.find(p => p.id === PLAYER_ID);
    if (me) {
      $('playerMoney').textContent = `Your money: ${money(me.money)}`;
      $('insuranceToggle').checked = !!me.round?.boughtInsurance;
      $('insuranceStatus').textContent = me.round?.boughtInsurance
        ? 'Insurance active — $300 deducted.' : 'No insurance (toggle to buy $300).';
      if (!me.round?.investmentsSubmitted) renderInvestForm(projects, INVEST_FORM_VALUES);
      renderReadyCheck(me, phase, gameOver);
    }
    renderResearchPicker(projects);
    $('buyResearch').disabled  = (phase !== 'RESEARCH')  || gameOver;
    $('insuranceToggle').disabled = (phase !== 'INSURANCE') || gameOver;
    $('submitInvest').disabled = (phase !== 'INVEST')    || gameOver;
    $('researchResults').innerHTML = REVEAL_ORDER.map(key => {
      const r = REVEALED[key]; if (!r) return '';
      return `<div class="card" style="background:#0b0f14;margin:6px 0">
        <div><b>${htmlEscape(r.projectName)}</b></div>
        <div class="muted tiny">Modifier: <span class="pill">${htmlEscape(r.modifier.type)}</span> <b>${htmlEscape(r.modifier.name)}</b></div>
        <div class="tiny">${htmlEscape(r.modifier.text||'')}</div></div>`;
    }).join('');
  }

  // Admin panel — dice only
  if (ROLE === 'admin') {
    const r = STATE.round.marketRoll;
    $('marketRoll').textContent = r ? `${r.d1}+${r.d2}=${r.total}` : '—';
    // Show current phase status for admin visibility
    const readyCts = players.map(p => {
      const ready = phase === 'INVEST' ? !!p.round?.investmentsSubmitted : !!p.round?.[readyKey];
      return `${htmlEscape(p.name)}: ${ready ? '✓' : '…'}`;
    }).join(' &nbsp; ');
    const adminStatus = $('adminStatus');
    if (adminStatus) adminStatus.innerHTML = `<div class="muted tiny" style="margin-top:6px">Phase: <b>${phase}</b> &nbsp; ${readyCts}</div>`;
  }

  // Resolution
  if (STATE.round.lastResolution) {
    $('resolution').classList.remove('muted');
    $('resolution').innerHTML = renderResolution(STATE.round.lastResolution);
  } else {
    $('resolution').classList.add('muted');
    $('resolution').textContent = 'No resolution yet.';
  }

  // Event log
  const log = (STATE.log || []).slice(-40).reverse();
  $('log').innerHTML = log.map(e => `${new Date(e.t).toLocaleTimeString()}  ${htmlEscape(e.type)}  ${htmlEscape(e.msg)}`).join('<br/>') || '<span class="muted">No events yet.</span>';
}

// ── RESOLUTION ────────────────────────────────────────────────────────────────

function renderResolution(res) {
  const perProject = res.perProject || [];
  const perPlayer = res.perPlayer || {};
  const allPlayers = Object.values(perPlayer);
  const playerNames = { ...(res.playerNames || {}) };
  for (const pp of allPlayers) if (pp.playerId && pp.playerName) playerNames[pp.playerId] = pp.playerName;

  const projRows = perProject.map(p => {
    const cls = p.payoutPer100 > 0 ? 'success' : p.payoutPer100 === 0 ? 'warn' : 'bad';
    const investors = (p.investors || []);
    const investorLines = investors.length
      ? investors.map(inv => `<div>${htmlEscape(playerNames[inv.playerId]||inv.playerId)}: <span class="mono">${money(inv.amount)}</span></div>`).join('')
      : '<div class="muted">None</div>';
    const notes = (p.notes||[]).map(n => `• ${htmlEscape(n)}`).join('<br/>');
    return `<tr>
      <td><b>${htmlEscape(p.name)}</b><div class="muted tiny">${htmlEscape(p.class)}</div></td>
      <td class="mono">${money(p.totalInvested)}</td>
      <td class="tiny">${investorLines}</td>
      <td class="mono">${p.adjustedRoll}</td>
      <td>${p.modifier ? htmlEscape(p.modifier.name) : '—'}</td>
      <td class="mono ${cls}">${p.payoutPer100 >= 0 ? '+' : ''}${money(p.payoutPer100)}</td>
      <td class="tiny">${p.underMin ? '<span class="pill">UNDER MIN</span><br/>' : ''}${notes}</td>
    </tr>`;
  }).join('');

  const playerRows = allPlayers.map(p => {
    const cls = p.endMoney >= 500 ? 'success' : 'bad';
    return `<tr>
      <td><b>${htmlEscape(p.playerName||playerNames[p.playerId]||'?')}</b></td>
      <td class="mono">${money(p.startMoney)}</td>
      <td class="mono">${money(-p.totalInvested)}</td>
      <td class="mono">${money(-p.researchCost)}</td>
      <td class="mono">${money(-p.insuranceCost)}</td>
      <td class="mono">${money(p.returnedCapital)}</td>
      <td class="mono">${money(p.incrementalAfterInsurance)}</td>
      <td class="mono ${cls}"><b>${money(p.endMoney)}</b></td>
    </tr>`;
  }).join('');

  const eliminated = (res.eliminated||[]).map(x => `<div class="bad">Eliminated: ${htmlEscape(x.name)} (${money(x.money)})</div>`).join('');

  return `<div class="tiny" style="margin-bottom:8px">
    Roll: <span class="mono">${res.marketRoll.d1}+${res.marketRoll.d2}=${res.marketRoll.total}</span>
    • Macro: <b>${htmlEscape(res.macro.name)}</b>
    ${res.systemicTriggered ? ' • <span class="bad">Systemic Contagion!</span>' : ''}
  </div>
  <div class="card" style="background:#0e1520"><b>Projects</b><div style="overflow:auto">
    <table><thead><tr><th>Project</th><th>Total Invested</th><th>Investors</th><th>Adj Roll</th><th>Modifier</th><th>Payout/$100</th><th>Notes</th></tr></thead>
    <tbody>${projRows}</tbody></table></div></div>
  <div class="card" style="background:#0e1520"><b>Player Results</b>
    <div class="muted tiny">Research &amp; insurance deducted in real time (shown for reference).</div>
    <div style="overflow:auto"><table>
      <thead><tr><th>Player</th><th>Start</th><th>−Invested</th><th>−Research</th><th>−Insurance</th><th>+Capital</th><th>+Payout</th><th>End</th></tr></thead>
      <tbody>${playerRows}</tbody></table></div>${eliminated}</div>`;
}

// ── INVEST FORM ───────────────────────────────────────────────────────────────

function renderInvestForm(projects, current) {
  const disabled = STATE.round.phase !== 'INVEST';
  $('investForm').innerHTML = projects.map(p => {
    const val = Number(current?.[p.id] || 0);
    return `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin:6px 0">
      <div style="min-width:220px"><b>${htmlEscape(p.name)}</b> <span class="pill">${htmlEscape(p.class)}</span></div>
      <div style="display:flex;gap:6px;align-items:center">
        <button data-dec="${p.id}" ${disabled?'disabled':''}>-$100</button>
        <input data-amt="${p.id}" class="mono" style="width:120px" value="${val}" ${disabled?'disabled':''} />
        <button data-inc="${p.id}" ${disabled?'disabled':''}>+$100</button>
      </div></div>`;
  }).join('');

  $('investForm').querySelectorAll('input[data-amt]').forEach(inp => {
    inp.oninput = () => { INVEST_FORM_VALUES[inp.getAttribute('data-amt')] = Number(inp.value||0); };
  });
  $('investForm').querySelectorAll('button[data-inc]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.getAttribute('data-inc');
      const inp = $('investForm').querySelector(`input[data-amt="${id}"]`);
      const v = Number(inp.value||0) + 100; inp.value = v; INVEST_FORM_VALUES[id] = v;
    };
  });
  $('investForm').querySelectorAll('button[data-dec]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.getAttribute('data-dec');
      const inp = $('investForm').querySelector(`input[data-amt="${id}"]`);
      const v = Math.max(0, Number(inp.value||0) - 100); inp.value = v; INVEST_FORM_VALUES[id] = v;
    };
  });
}

function readInvestForm(projects) {
  const inv = {};
  for (const p of projects) { const v = INVEST_FORM_VALUES[p.id]||0; if (v) inv[p.id] = v; }
  return inv;
}

// ── PAYOUT CALCULATOR ─────────────────────────────────────────────────────────

function renderPayoutCalculator() {
  const el = $('payoutCalculator');
  if (!el) return;
  const projects = STATE?.round?.projects || [];
  const macro = STATE?.round?.macro;
  if (!projects.length) { el.innerHTML = '<div class="muted tiny">No projects dealt yet.</div>'; return; }

  const resolved = projects.map(p => {
    const cheat = CHEAT_PROJECTS.find(c => p.name.startsWith(c.name.slice(0,12)));
    return { proj: p, cheat, shift: macro?.rollShiftByClass?.[p.class] ?? 0 };
  });

  const thCols = resolved.map(({ proj }) => {
    const color = CLASS_COLORS[proj.class] || '#e8eef6';
    return `<th style="text-align:center;min-width:80px;font-size:11px">
      <div style="color:${color}">${htmlEscape(proj.name.split(' ').slice(0,2).join(' '))}</div>
      <div class="muted" style="font-size:10px;font-weight:normal">${htmlEscape(proj.class)}</div></th>`;
  }).join('');

  const marketTotal = STATE?.round?.marketRoll?.total;
  const rows = Array.from({ length: 11 }, (_, i) => {
    const roll = i + 2;
    const cells = resolved.map(({ proj, cheat, shift }) => {
      if (!cheat) return '<td class="mono muted" style="text-align:center">?</td>';
      const adjRoll = Math.max(2, Math.min(12, roll + shift));
      let payout = null;
      for (const row of proj.table || []) { if (adjRoll >= row.min && adjRoll <= row.max) { payout = row.payout; break; } }
      if (payout === null) {
        for (const row of cheat.table) {
          const parts = row.r.includes('–') ? row.r.split('–').map(Number) : [Number(row.r), Number(row.r)];
          if (adjRoll >= parts[0] && adjRoll <= parts[1]) { payout = row.p; break; }
        }
      }
      if (payout === null) return '<td class="mono muted" style="text-align:center">—</td>';
      const c = payout > 0 ? 'success' : payout < 0 ? 'bad' : 'warn';
      const shiftNote = shift !== 0 ? `<div style="font-size:9px;color:#6a7f99">${roll}→${adjRoll}</div>` : '';
      return `<td class="mono ${c}" style="text-align:center;padding:4px 6px">${payout > 0 ? '+' : ''}$${payout}${shiftNote}</td>`;
    }).join('');
    const highlight = roll === marketTotal ? 'background:#1e2d1e;outline:1px solid #9dffb3;' : (roll%2===0?'background:#0e1520':'');
    return `<tr style="${highlight}"><td class="mono" style="text-align:center;color:#6a7f99;padding:4px 8px;font-size:12px">${roll}</td>${cells}</tr>`;
  }).join('');

  const shiftNote = macro ? Object.entries(macro.rollShiftByClass||{})
    .map(([cls,v]) => `<span style="color:${CLASS_COLORS[cls]}">${cls} ${v>0?'+':''}${v}</span>`).join(' · ') : '';

  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
    <b>Payout Calculator</b>
    <div class="muted tiny">${shiftNote ? `Macro shifts: ${shiftNote} &nbsp;·` : ''} Ignores modifiers &amp; penalties.</div></div>
    <div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%">
      <thead><tr><th style="text-align:center;color:#6a7f99;font-size:11px;min-width:36px">Roll</th>${thCols}</tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${marketTotal ? `<div class="muted tiny" style="margin-top:6px">Current roll highlighted: <span class="mono success">${marketTotal}</span></div>` : ''}`;
}

// ── RESEARCH PICKER ───────────────────────────────────────────────────────────

function renderResearchPicker(projects) {
  if (STATE.round.phase !== 'RESEARCH') $('researchPicker').style.display = 'none';
}

function openResearchPicker(projects) {
  $('researchPicker').style.display = 'block';
  const opts = projects.map(p => `<option value="${p.id}">${htmlEscape(p.name)} (${htmlEscape(p.class)})</option>`).join('');
  $('researchPicker').innerHTML = `<div class="muted tiny">Pick 1 project to reveal its modifier ($100):</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      <select id="r1">${opts}</select>
      <button id="doResearch" class="primary">Reveal</button>
      <button id="cancelResearch">Cancel</button>
    </div>`;
  $('cancelResearch').onclick = () => { $('researchPicker').style.display = 'none'; };
  $('doResearch').onclick = () => {
    socket.emit('player_buy_research', { projectIds: [$('r1').value] }, resp => {
      if (!resp?.ok) { alert(resp?.error || 'Error'); return; }
      for (const r of (resp.revealed || [])) {
        const ik = 'id:'+r.projectId, nk = 'name:'+r.projectName;
        if (!REVEALED[ik]) { REVEALED[ik] = { projectName: r.projectName, modifier: r.modifier }; REVEAL_ORDER.push(ik); }
        if (!REVEALED[nk]) REVEALED[nk] = { projectName: r.projectName, modifier: r.modifier };
      }
      $('researchPicker').style.display = 'none';
      render();
    });
  };
}

// ── LANDING ───────────────────────────────────────────────────────────────────

$('createRoom').onclick = () => {
  const adminName = $('adminName').value || 'Admin';
  const seed = $('seed').value.trim();
  socket.emit('create_room', { adminName, seed: seed ? Number(seed) : undefined }, ({ roomId, adminSecret }) => {
    $('createdInfo').innerHTML = `Room: <span class="mono">${roomId}</span><br/>Admin Secret: <span class="mono">${adminSecret}</span><br/><span class="muted">(Keep this private — it lets you roll dice.)</span>`;
    ROOM = roomId; ROLE = 'admin'; ADMIN_SECRET = adminSecret; showApp();
  });
};

$('joinRoom').onclick = () => {
  $('joinError').textContent = '';
  const roomId = $('roomCode').value.trim();
  const name   = $('playerName').value.trim();
  const secret = $('adminSecret').value.trim();
  socket.emit('join_room', { roomId, name, adminSecret: secret || undefined }, resp => {
    if (!resp?.ok) { $('joinError').textContent = resp?.error || 'Could not join.'; return; }
    ROOM = roomId.toUpperCase(); ROLE = resp.role; PLAYER_ID = resp.playerId || null;
    if (resp.role === 'admin') ADMIN_SECRET = secret;
    showApp();
  });
};

// ── ADMIN HANDLERS ────────────────────────────────────────────────────────────

$('rollMarket').onclick = () => {
  $('adminError').textContent = '';
  socket.emit('admin_roll_market', {}, resp => {
    if (!resp?.ok) $('adminError').textContent = resp?.error || 'Error';
  });
};
$('setMarket').onclick = () => {
  socket.emit('admin_set_market_roll', { d1: $('d1').value.trim(), d2: $('d2').value.trim() }, resp => {
    if (!resp?.ok) $('adminError').textContent = resp?.error || 'Error';
  });
};
$('endGame').onclick = () => {
  if (!confirm('End the game now?')) return;
  socket.emit('admin_end_game', {}, resp => {
    if (!resp?.ok) $('adminError').textContent = resp?.error || 'Error';
  });
};
$('saveGame').onclick = () => {
  socket.emit('admin_save', {}, resp => {
    if (!resp?.ok) return;
    const blob = new Blob([JSON.stringify(resp.state, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `barons_${ROOM}_r${STATE?.round?.number||0}.json` });
    a.click(); URL.revokeObjectURL(a.href);
  });
};
$('loadGame').onclick = () => $('loadFile').click();
$('loadFile').onchange = async e => {
  const file = e.target.files?.[0]; if (!file) return;
  socket.emit('admin_load', { state: JSON.parse(await file.text()) }, resp => {
    if (!resp?.ok) $('adminError').textContent = resp?.error || 'Load failed';
  });
  $('loadFile').value = '';
};

// ── PLAYER HANDLERS ───────────────────────────────────────────────────────────

$('buyResearch').onclick = () => openResearchPicker(STATE?.round?.projects || []);

$('insuranceToggle').onchange = () => {
  $('investError').textContent = '';
  socket.emit('player_buy_insurance', { buy: $('insuranceToggle').checked }, resp => {
    if (!resp?.ok) { $('insuranceToggle').checked = !$('insuranceToggle').checked; $('investError').textContent = resp?.error || 'Error'; }
  });
};

$('submitInvest').onclick = () => {
  $('investError').textContent = '';
  const inv = readInvestForm(STATE?.round?.projects || []);
  socket.emit('player_submit_investments', { investments: inv }, resp => {
    if (!resp?.ok) { $('investError').textContent = resp?.error || 'Error'; return; }
    $('investError').innerHTML = '<span class="success">Submitted! Waiting for others…</span>';
  });
};

// ── SOCKET ────────────────────────────────────────────────────────────────────

socket.on('state', state => { STATE = state; render(); });
