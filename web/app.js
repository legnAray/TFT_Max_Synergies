'use strict';
// Web UI 前端：纯原生 JS，无构建步骤。数据来自 /api/data，求解来自 /api/solve（server.js）。

const LEVELS = [6, 7, 8, 9, 10];
const TOPKS = [5, 10];
const EMBLEM_MAX = 10;
const state = {
  set: 18,
  levels: new Set([8]),
  topk: 5,
  mode: 'tiers',          // tiers 羁绊质量 | count 羁绊数量
  noInherent: false,      // 仅 count 模式：不计固有羁绊（宝石骑士/翠神等单人自带；宿敌被规则简化过、照常计数）
  locked: [],             // 必带棋子 key
  emblems: {},            // 羁绊 key -> 纹章数
  pins: {},               // 羁绊 key -> 至少档位
  banUnits: [],           // 屏蔽棋子 key
  banTraits: [],          // 屏蔽羁绊 key
  ban5cost: false,
  disabledGroups: new Set(), // 禁用的互斥组（组名，如 拉克丝各形态/卡兹克进化家族）
  evoCaps: {},            // 进化次数上限 { 基座key: 最大进化次数 }
  exalted: [],            // 本局尊者棋子 key（S11 画之灵；数据声明 data.exalted 时可用）
  ensemble: [],           // 本局额外获得合奏的弈子，娑娜自带
  usePreset: false,
  data: null,
};
const $ = id => document.getElementById(id);
const $picker = name => document.querySelector(`.picker[data-picker="${name}"]`);
const $list = name => document.querySelector(`.chips[data-list="${name}"]`);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

init();

async function init() {
  renderLevelChips();
  renderTopkChips();
  renderModeChips();
  $('ban5costChip').onclick = () => {
    state.ban5cost = !state.ban5cost;
    $('ban5costChip').classList.toggle('on', state.ban5cost);
  };
  $('solveBtn').addEventListener('click', solve);
  $('ensembleClear').onclick = () => {
    state.ensemble = [];
    renderEnsembleSelection();
    setStatus('');
  };
  document.addEventListener('click', e => {
    // 点击其他选择器时收起已展开的下拉（避免遮挡），点击选择器外部则全部收起
    const picker = e.target.closest('.picker');
    document.querySelectorAll('.suggest').forEach(s => {
      if (!picker || !picker.contains(s)) s.classList.add('hidden');
    });
  });

  // 赛季下拉：/api/sets 动态发现 data/ 里的赛季，默认取最新
  try {
    const res = await fetch('/api/sets');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { sets } = await res.json();
    const sel = $('setSelect');
    sel.innerHTML = sets.map(s =>
      `<option value="${s.set}">S${s.set}${s.name ? ' · ' + esc(s.name) : ''}（${s.champions}棋子）</option>`).join('');
    sel.onchange = () => switchSet(Number(sel.value));
    if (sets.length) await switchSet(sets[0].set);
  } catch (e) {
    setStatus(`赛季列表加载失败: ${e.message}`, true);
  }
  setupPickers();
  renderAll();
}

/** 切换赛季：重置与赛季数据绑定的选择状态，重新加载棋子/羁绊 */
async function switchSet(n) {
  if (state.usePreset) setPreset(false);
  state.set = n;
  state.data = null;
  state.locked = [];
  state.emblems = {};
  state.pins = {};
  state.banUnits = [];
  state.banTraits = [];
  state.ban5cost = false;
  state.noInherent = false;
  state.disabledGroups = new Set();
  state.evoCaps = {};
  state.exalted = [];
  state.ensemble = [];
  $('ban5costChip').classList.remove('on');
  $('results').innerHTML = '';
  renderSetControls();
  try {
    const res = await fetch('/api/data?set=' + n);
    if (!res.ok) throw new Error((await res.json()).error || `HTTP ${res.status}`);
    const data = await res.json();
    if (n !== state.set) return;
    state.data = data;
    state.banUnits = [...(data.defaultBanUnits || [])];
    if (data.preset) setPreset(true);
    const label = `S${state.data.set}${state.data.name ? ' ' + state.data.name : ''}`;
    $('subtitle').textContent =
      `${label} · ${state.data.champions.length} 棋子 / ${state.data.traits.length} 羁绊 · ` +
      '整数规划精确最优（羁绊质量=档位总和 / 羁绊数量=不同名计数）';
    setStatus('');
  } catch (e) {
    if (n !== state.set) return;
    setStatus(`数据加载失败: ${e.message}`, true);
  }
  renderSetControls();
  renderMechanics();
  renderAll();
}

function setPreset(on) {
  const { preset } = state.data;
  state.usePreset = on;
  if (on) {
    state.locked = [...new Set([...preset.units, ...state.locked])];
    state.banUnits = state.banUnits.filter(key => !preset.units.includes(key));
    state.pins = { ...state.pins, ...preset.pins };
    state.banTraits = state.banTraits.filter(key => preset.pins[key] == null);
  } else {
    state.locked = state.locked.filter(key => !preset.units.includes(key));
    for (const key of Object.keys(preset.pins)) delete state.pins[key];
  }
  state.levels = new Set([on ? preset.level : 8]);
  state.mode = on ? preset.mode : 'tiers';
  state.noInherent = on && preset.noInherent;
  renderLevelChips();
  renderModeChips();
}

function renderSetControls() {
  const { preset, ensemble, producer } = state.data || {};
  $('presetField').hidden = !preset;
  $('ensembleField').hidden = !ensemble;
  $('guestField').hidden = !producer;
  if (ensemble) renderEnsemblePicker();
  if (preset) {
    const chip = $('presetChip');
    chip.textContent = preset.name;
    const markPreset = () => {
      chip.classList.toggle('on', state.usePreset);
      chip.setAttribute('aria-pressed', state.usePreset);
    };
    markPreset();
    chip.onclick = () => {
      setPreset(!state.usePreset);
      markPreset();
      $('results').replaceChildren();
      setStatus('');
      renderAll();
    };
  }
  if (producer) {
    const select = $('guestSelect');
    select.replaceChildren(new Option('自动选择', ''), ...producer.traits.map(key => new Option(traitName(key), key)));
  }
}

function setStatus(msg, isErr) {
  const el = $('status');
  el.textContent = msg;
  el.className = 'status' + (isErr ? ' err' : '');
}

/* ---- 基础 chips ---- */

function renderLevelChips() {
  const box = $('levelChips');
  box.innerHTML = '';
  for (const lv of LEVELS) {
    const b = document.createElement('button');
    b.className = 'chip' + (state.levels.has(lv) ? ' on' : '');
    b.textContent = `${lv} 人口`;
    b.disabled = state.usePreset && lv < state.data.preset.level;
    b.onclick = () => { state.levels.has(lv) ? state.levels.delete(lv) : state.levels.add(lv); renderLevelChips(); };
    box.appendChild(b);
  }
}

function renderTopkChips() {
  const box = $('topkChips');
  box.innerHTML = '';
  for (const k of TOPKS) {
    const b = document.createElement('button');
    b.className = 'chip' + (state.topk === k ? ' on' : '');
    b.textContent = `${k} 套`;
    b.onclick = () => { state.topk = k; renderTopkChips(); };
    box.appendChild(b);
  }
}

function renderModeChips() {
  const box = $('modeChips');
  box.innerHTML = '';
  for (const [mode, label] of [['tiers', '羁绊质量'], ['count', '羁绊数量']]) {
    const b = document.createElement('button');
    b.className = 'chip' + (state.mode === mode ? ' on' : '');
    b.textContent = label;
    b.title = mode === 'tiers' ? '每踩一个断点记 1 档，档位总和最大' : '不同名激活羁绊计数最多';
    b.onclick = () => {
      state.mode = mode;
      if (mode !== 'count') state.noInherent = false; // 仅数量模式有效，切走时复位
      renderModeChips();
    };
    box.appendChild(b);
  }
  if (state.mode === 'count') {
    const b = document.createElement('button');
    b.className = 'chip' + (state.noInherent ? ' on' : '');
    b.textContent = '不计固有羁绊';
    b.title = '固有羁绊=数据里自然形成的独有羁绊（宝石骑士/翠神等单人自带）；激活照常展示，只是不进羁绊数量。被规则简化过的（如宿敌）不算固有，照常计数';
    b.onclick = () => { state.noInherent = !state.noInherent; renderModeChips(); };
    box.appendChild(b);
  }
}

/* ---- 数据查询辅助 ---- */

const traitByKey = key => (state.data?.traits || []).find(t => t.key === key);
const traitName = key => traitByKey(key)?.name || key;
const champByKey = key => (state.data?.champions || []).find(c => c.key === key);
const emblemTotal = () => Object.values(state.emblems).reduce((s, n) => s + n, 0);
const isUnitPicker = name => ['locked', 'banUnit', 'exalted'].includes(name);

function renderEnsemblePicker() {
  const { champions, ensemble } = state.data;
  const pool = champions.filter(c => c.key !== ensemble.fixedMember);
  const costs = [...new Set(pool.map(c => c.cost))].sort((a, b) => a - b);
  const filters = costs.map(cost => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `chip ensemble-cost c${cost}`;
    button.dataset.cost = cost;
    const count = document.createElement('span');
    count.className = 'ensemble-cost-count';
    count.setAttribute('aria-hidden', 'true');
    button.append(`${cost}费`, count);
    button.onclick = () => {
      if (button.getAttribute('aria-pressed') !== 'true') showEnsembleCost(pool, cost);
    };
    return button;
  });
  $('ensembleCosts').replaceChildren(...filters);
  showEnsembleCost(pool, costs[0]);
}

function showEnsembleCost(pool, cost) {
  for (const button of $('ensembleCosts').children) {
    const active = Number(button.dataset.cost) === cost;
    button.classList.toggle('on', active);
    button.setAttribute('aria-pressed', active);
  }
  const cards = pool.filter(c => c.cost === cost).map(c => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `ensemble-card c${c.cost}`;
    card.dataset.key = c.key;
    const portrait = document.createElement('span');
    portrait.className = 'ensemble-portrait';
    portrait.setAttribute('aria-hidden', 'true');
    portrait.textContent = c.name[0];
    if (c.portrait) {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.onerror = () => { img.hidden = true; };
      img.src = c.portrait;
      portrait.append(img);
    }
    const name = document.createElement('span');
    name.className = 'ensemble-name';
    name.textContent = c.name;
    card.append(portrait, name);
    card.onclick = () => toggleEnsemble(c.key);
    return card;
  });
  $('ensembleCards').replaceChildren(...cards);
  renderEnsembleSelection();
  const nextCost = [...$('ensembleCosts').children].map(button => Number(button.dataset.cost)).find(fee => fee > cost);
  for (const c of pool.filter(c => c.cost === nextCost && c.portrait)) {
    const preload = new Image();
    preload.fetchPriority = 'low';
    preload.src = c.portrait;
  }
}

function toggleEnsemble(key) {
  if (state.ensemble.includes(key)) {
    state.ensemble = state.ensemble.filter(selected => selected !== key);
  } else {
    state.ensemble.push(key);
  }
  setStatus('');
  renderEnsembleSelection();
}

function renderEnsembleSelection() {
  const selected = state.ensemble.map(champByKey);
  $('ensembleCount').textContent = `已选 ${selected.length} 名`;
  $('ensembleClear').hidden = selected.length === 0;
  const summary = $('ensembleSelected');
  summary.hidden = selected.length === 0;
  summary.replaceChildren(...selected.map(c => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `chip ensemble-remove c${c.cost}`;
    button.textContent = `${c.name} ×`;
    button.setAttribute('aria-label', `移除${c.name}`);
    button.onclick = () => toggleEnsemble(c.key);
    return button;
  }));
  for (const button of $('ensembleCosts').children) {
    const cost = Number(button.dataset.cost);
    const count = selected.filter(c => c.cost === cost).length;
    const badge = button.firstElementChild;
    badge.hidden = count === 0;
    badge.textContent = count;
    button.setAttribute('aria-label', count ? `${cost}费，已选${count}名` : `${cost}费`);
  }
  for (const card of $('ensembleCards').children) {
    const active = state.ensemble.includes(card.dataset.key);
    card.setAttribute('aria-pressed', active);
  }
}

const namedGroups = () => (state.data?.groups || []).filter(g => g && Array.isArray(g.units));
const groupLabel = g => (g.name || '').replace(/（.*?）/, '') || '互斥组';

/** 实际生效的屏蔽棋子 = 手选屏蔽 + 被禁用互斥组成员 + 超出进化次数上限的变体 */
function effectiveBanUnits() {
  const bans = new Set(state.banUnits);
  for (const g of namedGroups()) {
    if (state.disabledGroups.has(g.name)) g.units.forEach(k => bans.add(k));
  }
  for (const [baseKey, cap] of Object.entries(state.evoCaps)) {
    for (const c of state.data?.champions || []) {
      if (c.variantOf === baseKey && c.evo > cap) bans.add(c.key);
    }
  }
  return [...bans];
}

/** 特殊机制区：按数据自动渲染（互斥组→禁用开关；进化变体→次数上限下拉；尊者→本局持有者选择器） */
function renderMechanics() {
  const box = $('mechanicsBox');
  box.innerHTML = '';
  const groups = namedGroups();
  const evoBases = [...new Set((state.data?.champions || []).filter(c => c.evo != null).map(c => c.variantOf))];
  const hasExalted = !!state.data?.exalted;
  $('mechanicsField').style.display = (groups.length || evoBases.length || hasExalted) ? '' : 'none';
  for (const g of groups) {
    const b = document.createElement('button');
    b.className = 'chip' + (state.disabledGroups.has(g.name) ? ' on' : '');
    b.textContent = `禁用${groupLabel(g)}`;
    b.title = `${g.name}：同组最多上场 1 个，禁用后整组不可上场`;
    b.onclick = () => {
      if (state.disabledGroups.has(g.name)) {
        state.disabledGroups.delete(g.name);
      } else {
        state.disabledGroups.add(g.name);
        state.locked = state.locked.filter(k => !g.units.includes(k)); // 必带里的组员一并移除
      }
      renderAll();
      renderMechanics();
    };
    box.appendChild(b);
  }
  for (const baseKey of evoBases) {
    const base = champByKey(baseKey);
    if (!base) continue;
    const variants = (state.data?.champions || []).filter(c => c.variantOf === baseKey);
    const maxEvo = Math.max(...variants.map(c => c.evo));
    const cap = state.evoCaps[baseKey] ?? maxEvo;
    const item = document.createElement('span');
    item.className = 'mech-item';
    item.append(`${base.name}进化 `);
    const sel = document.createElement('select');
    sel.className = 'control';
    for (let k = maxEvo; k >= 0; k--) {
      const o = document.createElement('option');
      o.value = k;
      o.textContent = k === 0 ? '不进化' : (k === maxEvo ? `最多${k}次（默认）` : `最多${k}次`);
      if (k === cap) o.selected = true;
      sel.appendChild(o);
    }
    sel.onchange = () => {
      const v = Number(sel.value);
      state.evoCaps[baseKey] = v;
      state.locked = state.locked.filter(k => { // 必带里超上限的进化变体一并移除
        const c = champByKey(k);
        return !(c && c.variantOf === baseKey && c.evo > v);
      });
      setStatus('');
    };
    item.appendChild(sel);
    box.appendChild(item);
  }
  // 尊者（S11 画之灵）：选择本局成为尊者的棋子（选中者获得尊者羁绊，断点 3/5）
  if (hasExalted) {
    const wrap = document.createElement('div');
    wrap.className = 'mech-exalted';
    wrap.innerHTML =
      `<span class="mech-label">本局尊者</span>` +
      `<div class="picker" data-picker="exalted">` +
      `<input placeholder="点击选择本局成为尊者的棋子（${state.exalted.length}/${state.data.exalted.maxPicks}）" autocomplete="off">` +
      `<div class="suggest hidden"></div></div>` +
      `<div class="chips picked" data-list="exalted"></div>`;
    box.appendChild(wrap);
    setupPicker('exalted'); // 动态创建的选择器，创建后立即绑事件
  }
}

/* ---- 通用选择器（必带/纹章/固定/屏蔽棋子/屏蔽羁绊 共用） ---- */

function pickerItems(name) {
  if (!state.data) return [];
  const traitNameOf = key => (state.data.traits.find(t => t.key === key) || {}).name || key;
  if (isUnitPicker(name)) {
    return state.data.champions.map(c => ({
      key: c.key, name: c.name, cls: `c${c.cost}`, cost: c.cost,
      aliases: c.aliases || [],
      traitCount: c.traits.length,
      sub: `${c.cost}费 · ${c.traits.map(traitNameOf).join(' / ')}`,
    }));
  }
  return state.data.traits.map(t => ({
    key: t.key, name: t.name, cls: '', cost: 0,
    sub: `断点 ${t.breakpoints.join('/')}${t.unique ? ' · 独有' : ''}`,
    trait: t,
  }));
}

// 各选择器的"选中/排除"规则：已选的不出现在候选里；冲突项自动解除
function pickerFilter(name, item) {
  const bans = new Set(effectiveBanUnits());
  if (name === 'locked') return !state.locked.includes(item.key) && !bans.has(item.key);
  if (name === 'banUnit') return !state.banUnits.includes(item.key) && !state.locked.includes(item.key) && !bans.has(item.key);
  // 尊者是逐局事实，被屏蔽/必带的棋子也可能成为尊者（屏蔽它只是不上场而已），只排除已选；
  // 且羁绊上限 3 条——已有 3 条羁绊的棋子不可能成为尊者，不出现在候选里
  if (name === 'exalted') {
    const maxTraits = state.data?.exalted?.maxTraits ?? 3;
    return !state.exalted.includes(item.key) && item.traitCount < maxTraits;
  }
  if (name === 'emblem') {
    return !state.emblems[item.key] && !item.trait.unique && !state.banTraits.includes(item.key);
  }
  if (name === 'pin') return state.pins[item.key] == null && !state.banTraits.includes(item.key);
  if (name === 'banTrait') return !state.banTraits.includes(item.key) && state.pins[item.key] == null && !state.emblems[item.key];
  return true;
}

function pickerPick(name, key) {
  if (name === 'locked') {
    state.locked.push(key);
  } else if (name === 'banUnit') {
    state.banUnits.push(key);
  } else if (name === 'exalted') {
    const max = state.data?.exalted?.maxPicks || 10;
    if (state.exalted.length >= max) return setStatus(`尊者最多选 ${max} 个`, true);
    state.exalted.push(key);
  } else if (name === 'emblem') {
    if (emblemTotal() >= EMBLEM_MAX) return setStatus(`纹章最多 ${EMBLEM_MAX} 个`, true);
    state.emblems[key] = (state.emblems[key] || 0) + 1;
  } else if (name === 'pin') {
    state.pins[key] = 1;
  } else if (name === 'banTrait') {
    state.banTraits.push(key);
  }
  setStatus('');
  renderAll(); // 选完收起下拉（展开的下拉会遮挡下方选择器），点击输入框可再次展开
}

function setupPickers() {
  for (const name of ['locked', 'emblem', 'pin', 'banUnit', 'banTrait']) setupPicker(name);
}

/** 绑定单个选择器的事件（静态选择器 init 时绑定；特殊机制区的尊者选择器每次重建后绑定） */
function setupPicker(name) {
  const box = $picker(name);
  if (!box) return;
  const input = box.querySelector('input');
  const suggest = box.querySelector('.suggest');
  const open = () => renderSuggest(name, input.value.trim(), suggest);
  input.addEventListener('input', open);
  // 聚焦/点击即展开完整列表：不打字也能直接选（聚焦后再次点击不会重发 focus，故挂两个事件）
  input.addEventListener('focus', open);
  input.addEventListener('click', open);
  // 失焦收起（mousedown 选项先于 blur 触发，不影响点选）；点击下拉空白区也收起
  input.addEventListener('blur', () => setTimeout(() => {
    if (document.activeElement !== input) suggest.classList.add('hidden');
  }, 0));
  suggest.addEventListener('mousedown', e => { if (e.target === suggest) suggest.classList.add('hidden'); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const first = suggest.classList.contains('hidden') ? null : suggest.querySelector('.opt');
      if (first) pickerPick(name, first.dataset.key);
      e.preventDefault();
    } else if (e.key === 'Escape') {
      suggest.classList.add('hidden');
    }
  });
}

function renderSuggest(name, q, suggest) {
  if (!state.data) return suggest.classList.add('hidden');
  const isUnit = isUnitPicker(name);
  let items = pickerItems(name).filter(it => pickerFilter(name, it));
  if (q) items = items.filter(it => it.name.includes(q) || it.aliases?.some(alias => alias.includes(q)));
  items.sort((a, b) => {
    if (q && (a.name === q) !== (b.name === q)) return a.name === q ? -1 : 1; // 精确命中优先
    if (isUnit) return b.cost - a.cost || a.name.localeCompare(b.name, 'zh'); // 棋子按费用降序
    return a.name.localeCompare(b.name, 'zh');
  });
  const hits = q ? items.slice(0, 12) : items; // 输入时取前12；空输入展示全部（可滚动）
  if (!hits.length) return suggest.classList.add('hidden');
  suggest.innerHTML = hits.map(it =>
    `<div class="opt" data-key="${esc(it.key)}">` +
    `<span class="pick-name ${it.cls}">${esc(it.name)}</span><span class="t">${esc(it.sub)}</span></div>`
  ).join('');
  suggest.classList.remove('hidden');
  suggest.querySelectorAll('.opt').forEach(o =>
    o.addEventListener('mousedown', e => {
      e.preventDefault(); // 连续选择时保留输入框焦点，避免上次失焦关闭新列表。
      pickerPick(name, o.dataset.key);
    }));
}

/* ---- 已选项 chips 渲染 ---- */

function chipX(onclick) {
  const x = document.createElement('span');
  x.className = 'x';
  x.textContent = '×';
  x.onclick = onclick;
  return x;
}

function renderAll() {
  renderListLocked();
  renderListEmblem();
  renderListPin();
  renderListBanUnit();
  renderListBanTrait();
  renderListExalted();
  $('emblemCount').textContent = `${emblemTotal()}/${EMBLEM_MAX}`;
  document.querySelectorAll('.suggest').forEach(s => s.classList.add('hidden'));
  for (const name of ['locked', 'emblem', 'pin', 'banUnit', 'banTrait', 'exalted']) {
    const box = $picker(name);
    if (box) box.querySelector('input').value = '';
  }
}

function baseChip(cls, text) {
  const chip = document.createElement('span');
  chip.className = 'chip on' + (cls ? ' ' + cls : '');
  chip.appendChild(document.createTextNode(text));
  return chip;
}

function renderListLocked() {
  const box = $list('locked');
  box.innerHTML = '';
  for (const key of state.locked) {
    const c = champByKey(key);
    const chip = baseChip(c ? `c${c.cost}` : '', c ? c.name : key);
    if (!state.usePreset || !state.data.preset.units.includes(key)) {
      chip.appendChild(chipX(() => { state.locked = state.locked.filter(k => k !== key); renderAll(); }));
    }
    box.appendChild(chip);
  }
}

function renderListEmblem() {
  const box = $list('emblem');
  box.innerHTML = '';
  for (const [key, n] of Object.entries(state.emblems)) {
    if (n <= 0) continue;
    const chip = baseChip('emblem', `${traitName(key)} ×${n}`);
    const minus = document.createElement('span');
    minus.className = 'x';
    minus.textContent = '−';
    minus.onclick = () => { state.emblems[key] = Math.max(0, n - 1); renderAll(); };
    const plus = document.createElement('span');
    plus.className = 'plus';
    plus.textContent = '+';
    plus.onclick = () => {
      if (emblemTotal() >= EMBLEM_MAX) return setStatus(`纹章最多 ${EMBLEM_MAX} 个`, true);
      state.emblems[key] = n + 1; renderAll();
    };
    chip.appendChild(minus);
    chip.appendChild(plus);
    chip.appendChild(chipX(() => { delete state.emblems[key]; renderAll(); }));
    box.appendChild(chip);
  }
}

function renderListPin() {
  const box = $list('pin');
  box.innerHTML = '';
  for (const [key, tier] of Object.entries(state.pins)) {
    const t = traitByKey(key);
    const chip = baseChip('pin', `${traitName(key)} ≥`);
    const sel = document.createElement('select');
    sel.className = 'tier-select';
    for (let i = 1; i <= (t ? t.breakpoints.length : 1); i++) {
      const o = document.createElement('option');
      o.value = i; o.textContent = `${i}档`;
      if (i === tier) o.selected = true;
      sel.appendChild(o);
    }
    sel.onchange = () => { state.pins[key] = Number(sel.value); };
    chip.appendChild(sel);
    if (!state.usePreset || state.data.preset.pins[key] == null) {
      chip.appendChild(chipX(() => { delete state.pins[key]; renderAll(); }));
    }
    box.appendChild(chip);
  }
}

function renderListBanUnit() {
  const box = $list('banUnit');
  box.innerHTML = '';
  for (const key of state.banUnits) {
    const c = champByKey(key);
    const chip = baseChip(c ? `c${c.cost}` : '', `禁 ${c ? c.name : key}`);
    chip.appendChild(chipX(() => { state.banUnits = state.banUnits.filter(k => k !== key); renderAll(); }));
    box.appendChild(chip);
  }
}

function renderListBanTrait() {
  const box = $list('banTrait');
  box.innerHTML = '';
  for (const key of state.banTraits) {
    const chip = baseChip('ban', '禁 ' + traitName(key));
    chip.appendChild(chipX(() => { state.banTraits = state.banTraits.filter(k => k !== key); renderAll(); }));
    box.appendChild(chip);
  }
}

function renderRoster(name, prefix = '') {
  const box = $list(name);
  if (!box) return;
  box.innerHTML = '';
  for (const key of state[name]) {
    const c = champByKey(key);
    const chip = baseChip(c ? `c${c.cost}` : '', prefix + (c?.name || key));
    chip.appendChild(chipX(() => { state[name] = state[name].filter(k => k !== key); renderAll(); }));
    box.appendChild(chip);
  }
}

function renderListExalted() {
  renderRoster('exalted', '尊者 ');
  const input = $picker('exalted')?.querySelector('input');
  if (input) {
    const max = state.data?.exalted?.maxPicks || 10;
    input.placeholder = `点击选择本局成为尊者的棋子（${state.exalted.length}/${max}）`;
  }
}

/* ---- 求解与结果渲染 ---- */

async function solve() {
  if (!state.data) return setStatus('请等待赛季数据加载', true);
  const levels = [...state.levels].sort((a, b) => a - b);
  if (!levels.length) return setStatus('请至少选择一个人口档位', true);
  if (state.usePreset) {
    const key = state.data.ensemble.trait;
    const breakpoint = traitByKey(key).breakpoints[state.pins[key] - 1];
    const more = breakpoint - (state.ensemble.length + 1 + (state.emblems[key] || 0));
    if (more > 0) return setStatus(`娑娜自带合奏，请在「本局合奏」再选 ${more} 名弈子。`, true);
  }
  const btn = $('solveBtn');
  btn.disabled = true;
  const box = $('results');
  box.innerHTML = '';
  const sections = new Map();
  for (const lv of levels) {
    const sec = document.createElement('section');
    sec.className = 'panel result';
    sec.innerHTML = `<div class="lv-head"><h2>${lv} 人口</h2></div><p class="wait">计算中…</p>`;
    box.appendChild(sec);
    sections.set(lv, sec);
  }
  let done = 0;
  await Promise.all(levels.map(async lv => {
    const params = new URLSearchParams({ set: state.set, level: lv, topk: state.topk, mode: state.mode });
    if (state.locked.length) params.set('units', state.locked.join(','));
    const em = Object.entries(state.emblems).filter(([, n]) => n > 0).map(([k, n]) => `${k}:${n}`).join(',');
    if (em) params.set('emblems', em);
    const banList = effectiveBanUnits();
    if (banList.length) params.set('banUnits', banList.join(','));
    if (state.ban5cost) params.set('ban5cost', '1');
    if (state.mode === 'count' && state.noInherent) params.set('noInherent', '1');
    if (state.banTraits.length) params.set('banTraits', state.banTraits.join(','));
    if (state.exalted.length) params.set('exalted', state.exalted.join(','));
    if (state.ensemble.length) params.set('ensemble', state.ensemble.join(','));
    if (state.data.producer && $('guestSelect').value) params.set('guest', $('guestSelect').value);
    const pins = Object.entries(state.pins).map(([k, n]) => `${k}=${n}`).join(',');
    if (pins) params.set('pins', pins);
    const sec = sections.get(lv);
    try {
      const res = await fetch('/api/solve?' + params);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      renderLevel(sec, json);
    } catch (e) {
      sec.innerHTML = `<div class="lv-head"><h2>${lv} 人口</h2></div><p class="err">出错了：${esc(e.message)}</p>`;
    }
    done += 1;
    setStatus(done < levels.length ? `计算中… ${done}/${levels.length}` : '计算完成');
  }));
  btn.disabled = false;
}

function renderLevel(sec, json) {
  sec.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'lv-head';
  const best = json.results[0];
  if (!best) {
    head.innerHTML = `<h2>${json.level} 人口</h2><span class="err">无可行解（约束过强，试试放宽屏蔽/固定）</span>`;
    sec.appendChild(head);
    return;
  }
  const isCount = json.constraints.mode === 'count';
  head.innerHTML = `<h2>${json.level} 人口</h2>` +
    `<span class="best">${isCount ? '最多羁绊' : '最大羁绊'} <b>${best.score}</b> ${isCount ? '种' : '档'}</span>` +
    `<span class="ms">${best.ms}ms</span>`;
  const c = json.constraints;
  const notes = [];
  if (c.emblems.length) notes.push(`纹章: ${c.emblems.map(e => `${e.name}×${e.count}`).join('、')}`);
  if (json.locked.length) notes.push(`必带: ${json.locked.map(u => u.name).join('、')}`);
  if (c.pins.length) notes.push(`固定: ${c.pins.map(p => `${p.name}≥${p.tier}档`).join('、')}`);
  if (c.banTraits.length) notes.push(`屏蔽羁绊: ${c.banTraits.map(t => t.name).join('、')}`);
  if (c.ban5cost) notes.push('已屏蔽5费');
  if (c.noInherent) notes.push('不计固有羁绊');
  if (c.exalted?.length) notes.push(`本局尊者: ${c.exalted.map(u => u.name).join('、')}`);
  if (c.ensemble?.length) notes.push(`本局合奏 ${c.ensemble.map(u => u.name).join('、')}`);
  if (notes.length) {
    const p = document.createElement('p');
    p.className = 'constraint-note';
    p.textContent = notes.join(' · ');
    head.appendChild(p);
  }
  sec.appendChild(head);
  const bestScore = best.score;
  const noInherent = isCount && !!c.noInherent;
  json.results.forEach((r, i) => sec.appendChild(renderComp(r, i, bestScore, isCount, noInherent)));
}

function renderComp(r, i, bestScore, isCount, noInherent) {
  const art = document.createElement('article');
  art.className = 'comp';
  const scoreTxt = isCount ? `${r.score}种` : `${r.score}档`;
  const tag = i === 0 ? `<b>最优方案</b>` : (r.score === bestScore ? `<b>并列最优</b>（${scoreTxt}）` : `<b>次优</b>（${scoreTxt}）`);
  const units = [...r.units].sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name, 'zh'));
  const totalSlots = units.reduce((s, u) => s + (u.slots || 1), 0);
  const unitsHtml = units.map(u =>
    `<span class="unit c${u.cost}">${esc(u.name)}` +
    (u.locked ? '<span class="lock">必带</span>' : '') +
    ((u.slots || 1) > 1 ? `<span class="slots">占${u.slots}格</span>` : '') +
    `<span class="cost">${u.cost}费</span></span>`
  ).join('');
  const active = r.breakdown.filter(t => t.active);
  const inactive = r.breakdown.filter(t => !t.active);
  const jazz = active.find(t => t.trait === 'DA_Jazz19');
  const jazzNote = jazz ? ` · ${jazz.breakpoints[jazz.reached.lastIndexOf(true)]} 爵士乐，计入 ${active.filter(t => !t.inherent).length} 种` : '';
  const guestNote = r.guest ? ` · 娑娜客串 ${esc(r.guest.name)}` : '';
  const traitByKey = new Map((state.data ? state.data.traits : []).map(t => [t.key, t]));
  const traitsHtml = active.map(t => {
    const rules = (traitByKey.get(t.trait).tierRules || [])
      .map(rr => `第${rr.tier}档需计数=${rr.exactCount}`).join('，');
    const pips = t.breakpoints.map((b, idx) =>
      `<span class="pip${t.reached[idx] ? ' hit' : ''}">${b}</span>`).join('');
    const note = [rules, t.waste > 0 ? `浪费 +${t.waste}` : ''].filter(Boolean).join(' · ');
    return `<div class="trait"><span class="name">${esc(t.name)}${noInherent && t.inherent ? '<i class="inh">固有</i>' : ''}</span>` +
      `<span class="cnt">×${t.count}${t.emblem > 0 ? `<i class="emb">纹章+${t.emblem}</i>` : ''}</span>` +
      `<span class="pips">${pips}</span><span class="tier-badge">${t.tier}档</span>` +
      (note ? `<span class="note">${esc(note)}</span>` : '') + `</div>`;
  }).join('');
  const inactiveHtml = inactive.length
    ? `<div class="inactive">（未激活: ${inactive.map(t => `${esc(t.name)}×${t.count}`).join('、')}）</div>` : '';
  art.innerHTML =
    `<div class="tag">${tag} · ${units.length} 个棋子${totalSlots !== units.length ? `（占${totalSlots}格）` : ''} · <b class="cost-tag">${r.cost}费</b>${jazzNote}${guestNote}</div>` +
    `<div class="units">${unitsHtml}</div>` +
    `<div class="traits">${traitsHtml}</div>` + inactiveHtml;
  return art;
}
