// ラン（一夜）の画面：マップ・報酬・お店・休憩・「？」イベント・ビルド（おまもりの枠と しんかのレシピ）。
// ui.js の drawOverlay（透明な 2D キャンバス、間引き描画）から呼ばれる。入力は game.update → ui.runAction → ここ。
// 状態の変更はすべて game のメソッド（chooseNode / takeReward / rerollReward / shopBuy / rerollShop / restHeal / restUpgrade / eventChoose …）。
//
// 片手（縦持ち）のための並べ方：
//  - 上 35% は読むだけ（見出し・階・星明かり・おまもりの枠 1 列・ひつじの数）。上のすみには大事なものを置かない
//  - 押すものは画面の 60〜95%（親指の届くところ）。ボタンは 48dp 以上、いちばん大事なボタンは 56dp
//  - ずっと残るものを取るときは 2 回（カードをえらぶ → 「これにする」）。枠をえらぶときは下からシートが出る
import * as R from './run.js';
import { getUpgrade, RARITY, EVO_OF, EVO_PARTNER_OF, kindOf, KIND_LABEL } from './upgrades.js';
import { ELITES } from './enemies.js';
import { input } from './input.js';
import { hudLayout } from './view.js';
import { C, TAU, font, clamp, easeOutCubic, easeOutBack, rr, sparkle, wrapText, outlined,
  drawUpgradeIcon, hit, drawFaceIcon } from './render/uiart.js';

const NODE_DESC = {
  battle: () => `${R.BATTLE_TIME}秒 生きのびる。ごほうび（おまもり）1つ`,
  elite: (n) => `ぬし『${ELITES[n.elite]?.name ?? '？'}』をはらう。ごほうび 2つ（きらきら多め）と 🐑 +1`,
  shop: () => 'お金のいらないお店。おまもりと なにかを とりかえっこ',
  rest: () => 'ぐっすり眠って回復するか、おまもりをひとつ育てる（どちらでも 🐑 +1）',
  event: () => '何が起きるかは、行ってのおたのしみ',
  boss: () => '夜のおわりの大きな悪夢。たおせば夜明け',
};

export class RunUI {
  constructor(ui) {
    this.ui = ui;
    this.game = ui.game;
    this.hits = [];          // このフレームに描いたボタン {r, fn}
    this.mode = null;        // 'replace' | 'give' | 'upgrade' | null（枠をえらぶ途中＝下のシート）
    this.flow = null;
    this.sel = null;         // マップ：えらんでいるマス
    this.pick = -1;          // 報酬・お店：えらんでいるカード（2 回目で決定）
    this.slotPick = -1;      // 枠のシート：えらんでいる枠（2 回目で決定）
    this.kbSel = 0;
    this.buildOpen = false;  // マップの「ビルド」
    this.confirmTitle = 0;
    this.enterT = 0;
    this.state = null;
    this.hoverSlot = null;
    this.mapScroll = null;   // マップのたてのずらし（null = えらべる段を 70% に）
  }
  get W() { return this.ui.W; }
  get H() { return this.ui.H; }
  get portrait() { return this.ui.portrait; }
  get touch() { return this.ui.touch; }
  get run() { return this.game.run; }
  get t() { return this.ui.t; }
  /** dp → 論理 px */
  get k() { return this.ui.dpk; }
  /** ボタンの高さ（48dp / いちばん大事なもの 56dp） */
  get bh() { return Math.max(44, 48 * this.k); }
  get bhMain() { return Math.max(50, 56 * this.k); }
  /** 押すものを置く下端（セーフエリアの上） */
  get bottomY() { return this.H - hudLayout(this.game).bottom - 10 * this.k; }
  get topY() { return hudLayout(this.game).top; }

  onState(s) {
    this.state = s;
    this.mode = null; this.flow = null; this.sel = null; this.kbSel = 0; this.buildOpen = false; this.enterT = 0; this.confirmTitle = 0;
    this.pick = -1; this.slotPick = -1; this.infoSlot = null; this.mapScroll = null;
  }
  update(dt) { this.enterT += dt; if (this.confirmTitle > 0) this.confirmTitle -= dt; }

  // ---- 入力 ---------------------------------------------------------------------
  btn(r, fn, o = {}) { this.hits.push({ r, fn, pad: o.pad ?? 6 }); return r; }
  action(inp) {
    const s = this.game.state, m = inp.mouse;
    if (this.enterT < 0.25) return;   // 前の画面の連打で誤選択しない
    if (s === 'map') this.mapKeys(inp);
    else if (s === 'reward') this.rewardKeys(inp);
    else if (s === 'shop') this.shopKeys(inp);
    else if (s === 'rest') this.restKeys(inp);
    else if (s === 'event') this.eventKeys(inp);
    if (m.clicked) {
      for (let i = this.hits.length - 1; i >= 0; i--) {
        const h = this.hits[i];
        if (hit(h.r, m.x, m.y, h.pad)) { h.fn(); this.ui.kbNav = false; return; }
      }
      this.onEmptyClick?.();
    }
  }
  numKey(inp) {
    for (let i = 1; i <= 6; i++) if (inp.wasPressed('Digit' + i, 'Numpad' + i)) return i - 1;
    return -1;
  }
  cancel() { this.mode = null; this.flow = null; this.slotPick = -1; }

  // ---- 共通の絵 ------------------------------------------------------------------
  panel(ctx, x, y, w, h, o = {}) {
    ctx.save();
    ctx.fillStyle = o.fill || 'rgba(28,22,64,0.78)'; rr(ctx, x, y, w, h, o.r ?? 18); ctx.fill();
    ctx.strokeStyle = o.line || 'rgba(214,200,255,0.4)'; ctx.lineWidth = o.lw || 1.5; ctx.stroke();
    ctx.restore();
  }
  pill(ctx, r, label, o = {}) { this.ui.drawPill(ctx, r, label, { noIcon: true, ...o }); }
  /** 文字幅にあわせたボタン（右端 / 左端 / 中央に寄せる） */
  pillAt(ctx, label, x, y, o = {}) {
    ctx.save(); ctx.font = font(o.size || 15, 800);
    const w = Math.max(o.minW || 0, ctx.measureText(label).width + (o.padX ?? 40)), h = o.h || this.bh;
    ctx.restore();
    const ax = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
    const r = { x: ax, y, w, h };
    this.pill(ctx, r, label, { focus: o.focus || (!this.touch && hit(r, input.mouse.x, input.mouse.y)), light: o.light, size: o.size, dim: o.dim });
    return r;
  }
  /** いちばん大事なボタン（56dp・明るい） */
  mainButton(ctx, label, x, y, w, fn, o = {}) {
    const h = this.bhMain, r = { x, y, w, h };
    const on = !o.disabled;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3);
    ctx.save();
    // 押せないとき：暗い地に うすい文字（何をすれば押せるかを読ませる）
    ctx.shadowColor = 'rgba(255,233,168,0.8)'; ctx.shadowBlur = on ? 8 + pulse * 10 : 0;
    ctx.fillStyle = on ? '#fff6e0' : 'rgba(40,32,84,0.85)'; rr(ctx, x, y, w, h, h / 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = on ? C.gold : 'rgba(214,200,255,0.35)'; ctx.lineWidth = on ? 2.5 : 1.5; ctx.stroke();
    ctx.fillStyle = on ? C.ink : 'rgba(232,220,255,0.75)'; ctx.font = font(o.size || 18, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1, w - 20);
    ctx.restore();
    if (on) this.btn(r, fn);
    return r;
  }

  /** 画面上部：見出し・階・星明かり・呪い。戻り値＝下端の y */
  topBar(ctx, title, o = {}) {
    const run = this.run, W = this.W, port = this.portrait;
    const y = 12 + (port ? this.topY - 12 : 0);
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const ts = port ? 24 : 26;
    ctx.font = font(ts, 900);
    this.ui.logoText(ctx, title, 20, y + 22, ts);
    ctx.textAlign = 'left';
    const tw = ctx.measureText(title).width;
    const f = Math.max(0, R.floorOf(run) + 1), total = R.FLOORS + 1;
    ctx.font = font(13, 800); ctx.fillStyle = '#cbb8f0';
    const fl = run.cur !== null && this.game.state !== 'map' ? `${(R.nodeById(run, run.cur)?.f ?? 0) + 1} / ${total} 階` : `${f} / ${total} 階`;
    ctx.fillText(fl, 20 + tw + 14, y + 24);
    ctx.restore();
    const max = R.maxLightOf(run), cur = Math.round(run.light);
    const bw = port ? Math.min(220, W * 0.42) : 240, bx = port ? 20 : Math.min(W * 0.5 - bw / 2, W - bw - 300), by = port ? y + 54 : y + 12;
    this.lightBar(ctx, bx, by, bw, cur, max);
    let bottom = port ? by + 40 : y + 52;
    if (run.curses.length) {
      ctx.save();
      ctx.font = font(12, 800); ctx.textBaseline = 'middle';
      let cx = port ? bx + bw + 12 : bx, cy = port ? by + 13 : by + 40;
      if (!port) { cy = bottom + 4; bottom += 26; }
      for (const c of run.curses) {
        const d = R.CURSES[c.id]; if (!d) continue;
        const label = `${d.name} あと${c.n}戦`;
        const w = ctx.measureText(label).width + 22;
        if (port && cx + w > W - 10) { cx = 20; cy += 26; bottom = Math.max(bottom, cy + 16); }
        ctx.fillStyle = 'rgba(120,30,60,0.75)'; rr(ctx, cx, cy - 11, w, 22, 11); ctx.fill();
        ctx.strokeStyle = 'rgba(255,120,150,0.7)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = '#ffd6e0'; ctx.fillText(label, cx + 11, cy + 1);
        cx += w + 8;
      }
      ctx.restore();
    }
    // おまもりの枠（1 列・読むだけ）とひつじ
    if (o.slots !== false) bottom = this.slotRow(ctx, bottom + 6) + 4;
    return bottom + (o.gap ?? 8);
  }
  lightBar(ctx, x, y, w, cur, max) {
    ctx.save();
    ctx.font = font(11.5, 800); ctx.fillStyle = '#d9ccff'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.fillText('星明かり', x, y + 10);
    ctx.textAlign = 'right'; ctx.fillStyle = '#fff6d8'; ctx.font = font(13, 900);
    ctx.fillText(`${cur} / ${max}`, x + w, y + 11);
    const h = 9, yy = y + 16;
    ctx.fillStyle = 'rgba(30,24,64,0.8)'; rr(ctx, x, yy, w, h, h / 2); ctx.fill();
    const k = clamp(cur / max, 0, 1);
    if (k > 0) {
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, '#ffe9a8'); g.addColorStop(1, '#fff6d8');
      ctx.fillStyle = k < 0.3 ? '#ff9fb4' : g; rr(ctx, x, yy, Math.max(h, w * k), h, h / 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,246,216,0.5)'; ctx.lineWidth = 1; rr(ctx, x, yy, w, h, h / 2); ctx.stroke();
    ctx.restore();
  }

  // ---- おまもりの枠 -----------------------------------------------------------------
  /** 枠ひとつの絵 */
  drawSlot(ctx, s, x, y, size, o = {}) {
    ctx.save();
    if (s) {
      const u = getUpgrade(s.id);
      const partner = !!EVO_PARTNER_OF[s.id];
      ctx.fillStyle = 'rgba(52,42,104,0.88)'; rr(ctx, x, y, size, size, 12); ctx.fill();
      ctx.strokeStyle = o.sel ? '#ff9fc0' : o.can ? '#fff6d8' : partner ? 'rgba(255,217,138,0.8)' : 'rgba(214,200,255,0.5)';
      ctx.lineWidth = o.can || o.sel ? 2.5 : 1.5; rr(ctx, x, y, size, size, 12); ctx.stroke();
      drawUpgradeIcon(ctx, u, x + size / 2, y + size / 2 - 3, size * 0.3, this.t);
      const max = s.lv >= u.maxLevel, lt = max ? 'MAX' : `Lv${s.lv}`;
      ctx.font = font(10, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const lw = ctx.measureText(lt).width + 10;
      ctx.fillStyle = max ? 'rgba(150,110,40,0.95)' : 'rgba(70,56,130,0.95)';
      rr(ctx, x + size / 2 - lw / 2, y + size - 13, lw, 13, 6.5); ctx.fill();
      ctx.fillStyle = max ? '#ffe9a8' : '#fbf7ff';
      ctx.fillText(lt, x + size / 2, y + size - 6);
      if (o.dim) { ctx.fillStyle = 'rgba(16,12,40,0.55)'; rr(ctx, x, y, size, size, 12); ctx.fill(); }
    } else {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = o.can ? '#fff6d8' : 'rgba(214,200,255,0.3)'; ctx.lineWidth = o.can ? 2 : 1.2;
      rr(ctx, x + 1, y + 1, size - 2, size - 2, 12); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (o.can || o.sel) {
      ctx.strokeStyle = o.sel ? '#ff9fc0' : `rgba(255,246,216,${0.5 + 0.4 * Math.sin(this.t * 6)})`; ctx.lineWidth = 2;
      rr(ctx, x - 3, y - 3, size + 6, size + 6, 14); ctx.stroke();
    }
    ctx.restore();
  }
  /** 上の帯：おまもり 6 枠を 1 列（読むだけ。タップで説明）＋ ひつじの数。戻り値＝下端 */
  slotRow(ctx, y) {
    const run = this.run, W = this.W;
    const n = R.SLOTS.passive;
    const sheepW = 64;
    const size = Math.min(40, (W - 40 - sheepW - 6 * (n - 1)) / n);
    const x0 = 20;
    ctx.save();
    ctx.font = font(11, 900); ctx.fillStyle = '#bfe3ff'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(`おまもり ${run.slots.passive.length}/${n}`, x0, y + 10);
    ctx.restore();
    const yy = y + 16;
    let hover = null;
    for (let i = 0; i < n; i++) {
      const sx = x0 + i * (size + 6), s = run.slots.passive[i];
      this.drawSlot(ctx, s, sx, yy, size);
      const r = { x: sx, y: yy, w: size, h: size };
      if (s) {
        if (!this.touch && hit(r, input.mouse.x, input.mouse.y)) hover = { kind: 'passive', i, s, r };
        const I = this.infoSlot;
        if (I && I.i === i) { I.r = r; I.s = s; }
        this.btn(r, () => { this.infoSlot = I && I.i === i ? null : { kind: 'passive', i, r, s }; }, { pad: 3 });
      }
    }
    if (hover) this.hoverSlot = hover;
    this.sheepBadge(ctx, x0 + n * (size + 6) + 4, yy + size / 2);
    return yy + size;
  }
  /** 🐑 × n（ひつじの数） */
  sheepBadge(ctx, x, cy) {
    const run = this.run, n = run.sheep ?? 0, cap = R.sheepCap(run);
    const hop = this.ui.reroll ? Math.sin(clamp(this.ui.reroll.t / 0.5, 0, 1) * Math.PI) * 10 : 0;
    drawUpgradeIcon(ctx, { icon: 'sheep', color: '#fbf7ff', rarity: 'common' }, x + 13, cy - hop, 13, this.t);
    ctx.save();
    ctx.font = font(14, 900); ctx.fillStyle = n ? '#fff6d8' : '#a99cc8'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(`×${n}`, x + 29, cy + 1);
    ctx.font = font(9.5, 800); ctx.fillStyle = 'rgba(214,200,255,0.7)';
    ctx.fillText(`/${cap}`, x + 29 + ctx.measureText(`×${n}`).width * 1.4 + 2, cy + 4);
    ctx.restore();
  }
  /** 下から出るシート：おまもりの枠を大きく（入れかえ・手放す・育てる）。2 回目のタップで決定 */
  pickSheet(ctx, title, can, onPick, o = {}) {
    const run = this.run, W = this.W, H = this.H;
    ctx.save(); ctx.fillStyle = 'rgba(10,8,28,0.55)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    this.hits = [];
    this.btn({ x: 0, y: 0, w: W, h: H }, () => {}, { pad: 0 });   // シートの外は押せない
    const n = R.SLOTS.passive, gap = 10;
    const cols = this.portrait ? 3 : 6;
    const sw = Math.min(W - 24, 640);
    const size = Math.min(84, (sw - 40 - gap * (cols - 1)) / cols);
    const rows = Math.ceil(n / cols);
    const descH = 64;
    const sh = 56 + rows * (size + gap) + descH + this.bhMain + this.bh + 40;
    const x = (W - sw) / 2, y = this.bottomY - sh + 10;
    this.panel(ctx, x, y, sw, sh + 30, { fill: 'rgba(28,22,64,0.97)', r: 24 });
    ctx.save();
    ctx.fillStyle = 'rgba(214,200,255,0.5)'; rr(ctx, W / 2 - 24, y + 8, 48, 5, 2.5); ctx.fill();
    ctx.font = font(16, 900); ctx.fillStyle = '#fff6d8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    wrapText(ctx, title, sw - 40).slice(0, 2).forEach((ln, i) => ctx.fillText(ln, W / 2, y + 30 + i * 20));
    ctx.restore();
    const gx = x + (sw - (cols * size + (cols - 1) * gap)) / 2, gy = y + 56;
    for (let i = 0; i < n; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      const sx = gx + c * (size + gap), sy = gy + r * (size + gap), s = run.slots.passive[i];
      const ok = !!s && can(i, s);
      this.drawSlot(ctx, s, sx, sy, size, { can: ok && this.slotPick !== i, sel: this.slotPick === i, dim: s && !ok });
      if (ok) this.btn({ x: sx, y: sy, w: size, h: size }, () => { if (this.slotPick === i) onPick(i); else { this.slotPick = i; this.game.audio.play('select'); } }, { pad: gap / 2 });
    }
    // えらんだ枠の説明
    const dy = gy + rows * (size + gap) + 4;
    const sel = this.slotPick >= 0 ? run.slots.passive[this.slotPick] : null;
    ctx.save();
    ctx.font = font(13, 700); ctx.fillStyle = '#ece4ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const txt = sel ? `『${getUpgrade(sel.id).name}』Lv${sel.lv}：${getUpgrade(sel.id).desc(Math.max(0, sel.lv - 1))}` : (o.hint || '枠をタップしてえらんでね');
    wrapText(ctx, txt, sw - 40).slice(0, 3).forEach((ln, i) => ctx.fillText(ln, W / 2, dy + i * 18));
    ctx.restore();
    const by = y + sh - this.bhMain - this.bh - 14;
    this.mainButton(ctx, sel ? (o.confirm || 'これにする') : '枠を えらんでね', W / 2 - Math.min(150, sw / 2 - 20), by, Math.min(300, sw - 40), () => onPick(this.slotPick), { disabled: !sel });
    const r = this.pillAt(ctx, o.cancel || 'やめる', W / 2, by + this.bhMain + 8, { align: 'center', size: 14, minW: 160 });
    this.btn(r, () => { if (o.onCancel) o.onCancel(); else this.cancel(); });
  }

  /** 進化のレシピ：もっている おまもり が相方になる わざ、よく使う わざ の相方。戻り値＝高さ */
  drawEvoHints(ctx, x, y, w, maxRows = 6, o = {}) {
    const run = this.run;
    const rows = [];
    for (const sl of run.slots.passive) for (const e of EVO_PARTNER_OF[sl.id] || []) rows.push({ e, has: true });
    const use = run.weaponUse || {};
    for (const id of Object.keys(use).sort((a, b) => use[b] - use[a]).slice(0, 2)) {
      const e = EVO_OF[id];
      if (e && !rows.some((r) => r.e === e)) rows.push({ e, has: false });
    }
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = font(12.5, 900); ctx.fillStyle = C.gold;
    ctx.fillText('しんかのレシピ', x, y + 9);
    ctx.font = font(11, 700); ctx.fillStyle = 'rgba(214,200,255,0.8)';
    ctx.fillText('戦闘で わざを Lv4 ＋ 相方の おまもり → レベルアップで しんか', x + 104, y + 9, w - 110);
    let yy = y + 26;
    const lh = o.lh ?? 22;
    if (!rows.length) {
      ctx.font = font(12.5, 700); ctx.fillStyle = 'rgba(236,228,255,0.7)';
      ctx.fillText('おまもりを手に入れると、ここに しんかの条件が出るよ', x, yy + 6, w);
      yy += lh;
    }
    for (const r of rows.slice(0, maxRows)) {
      ctx.font = font(o.fs ?? 12.5, 800);
      let cx = x;
      const put = (text, col) => { ctx.fillStyle = col; ctx.fillText(text, cx, yy + 6); cx += ctx.measureText(text).width; };
      const b = getUpgrade(r.e.base), pr = getUpgrade(r.e.partner);
      put(`『${b.name}』Lv${b.maxLevel}`, '#ffd9e6');
      put(' ＋ ', '#ece4ff');
      put(`『${pr.name}』`, '#bfe3ff');
      put(r.has ? ' ✓' : ' ×', r.has ? '#a8f0c8' : '#ff9fb4');
      put(' → ', '#ece4ff');
      put(`『${r.e.name}』`, r.has ? C.gold : '#e8dcff');
      yy += lh;
    }
    ctx.restore();
    return yy - y;
  }

  // ---- おまもりのカード（報酬・お店） ------------------------------------------------------------
  /** u のカード。o: {status, cost, sold, hover, dim, sel} */
  drawPermCard(ctx, u, x, y, w, h, o = {}) {
    const run = this.run;
    const evo = u.rarity === 'evolution';
    const rar = RARITY[u.rarity] || RARITY.common;
    const s = R.slotOf(run, u.id);
    const lv = evo ? 0 : s?.lv || 0;
    ctx.save();
    if (o.dim) ctx.globalAlpha = 0.45;
    const sc = o.hover ? 1.02 : 1;
    ctx.translate(x + w / 2, y + h / 2); ctx.scale(sc, sc); ctx.translate(-(x + w / 2), -(y + h / 2));
    ctx.shadowColor = evo ? 'rgba(255,217,138,0.9)' : o.hover || o.sel ? 'rgba(220,200,255,0.9)' : 'rgba(10,6,30,0.5)';
    ctx.shadowBlur = evo ? 24 + Math.sin(this.t * 4) * 8 : o.hover || o.sel ? 22 : 12;
    const bg = ctx.createLinearGradient(0, y, 0, y + h);
    if (evo) { bg.addColorStop(0, '#fffaf0'); bg.addColorStop(1, '#ffe6b0'); }
    else if (u.rarity === 'rare') { bg.addColorStop(0, '#f6fbff'); bg.addColorStop(1, '#dcd8fb'); }
    else { bg.addColorStop(0, '#fbf8ff'); bg.addColorStop(1, '#e6ddfb'); }
    ctx.fillStyle = bg; rr(ctx, x, y, w, h, 20); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = evo || o.sel ? 4 : 3; ctx.strokeStyle = evo ? '#f2c26b' : o.sel ? '#ff9fc0' : rar.color; rr(ctx, x, y, w, h, 20); ctx.stroke();
    if (evo) for (let j = 0; j < 6; j++) sparkle(ctx, x + 16 + ((j * 97) % (w - 32)), y + 14 + ((j * 61) % (h - 28)), 4 + (j % 3) * 2, '#ffd98a', 0.4 + 0.6 * Math.abs(Math.sin(this.t * 2.5 + j)));

    const pad = 14;
    const R0 = clamp(Math.min(h * 0.13, w * 0.11), 16, 26);
    drawUpgradeIcon(ctx, u, x + pad + R0, y + pad + R0 + 2, R0, this.t);
    const tx = x + pad * 2 + R0 * 2, tw = x + w - pad - tx;
    // 種類・レア度の札
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const kind = kindOf(u);
    const tags = [[KIND_LABEL[kind], kind === 'weapon' ? '#e27aa5' : '#6aa8de'], [evo ? '★ しんか' : rar.label, evo ? '#d9a040' : u.rarity === 'rare' ? '#8ec6f5' : '#b9a2ee']];
    if (o.pin) tags.push(['📌 しんかへの道', '#e27aa5']);
    let txx = tx;
    ctx.font = font(10.5, 900);
    for (const [label, col] of tags) {
      const lw = ctx.measureText(label).width + 14;
      ctx.fillStyle = col; rr(ctx, txx, y + pad - 1, lw, 18, 9); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(label, txx + 7, y + pad + 8.5);
      txx += lw + 6;
    }
    // 名前
    let ns = Math.min(19, w * 0.075 + 4);
    ctx.font = font(ns, 900);
    while (ctx.measureText(u.name).width > tw && ns > 12) ctx.font = font(--ns, 900);
    ctx.fillStyle = evo ? '#8a5a12' : C.ink;
    ctx.fillText(u.name, tx, y + pad + 32);
    // Lv
    ctx.font = font(12.5, 800);
    let lvText, lvCol;
    if (evo) { lvText = `『${getUpgrade(u.base).name}』が しんかする！`; lvCol = '#c08a2a'; }
    else if (o.status === 'full') { lvText = 'あたらしい（枠がいっぱい：入れかえ）'; lvCol = '#d0506e'; }
    else if (o.status === 'max') { lvText = 'もう いっぱいまで そだってる'; lvCol = '#a99cc8'; }
    else if (lv === 0) { lvText = '✦ あたらしい ✦'; lvCol = '#e27aa5'; }
    else { lvText = `Lv ${lv} → ${lv + 1}${lv + 1 >= u.maxLevel ? '（MAX）' : ''}`; lvCol = C.inkSoft; }
    ctx.fillStyle = lvCol;
    ctx.fillText(lvText, tx, y + pad + 54, tw);
    // 説明
    const top = y + pad + Math.max(R0 * 2 + 12, 66);
    ctx.font = font(13.5, 700); ctx.fillStyle = evo ? '#7a5418' : '#4f407c'; ctx.textBaseline = 'top';
    const lines = wrapText(ctx, typeof u.desc === 'function' ? u.desc(lv) : String(u.desc ?? ''), w - pad * 2);
    const hint = this.evoHintFor(u);
    const costH = o.cost ? 30 : 0, hintLines = hint ? wrapText(ctx, hint.text, w - pad * 2 - 10).length : 0;
    ctx.font = font(13.5, 700);
    const lh = 19;
    const avail = y + h - pad - costH - (hint ? hintLines * 16 + 10 : 0) - top;
    lines.slice(0, Math.max(1, Math.floor(avail / lh))).forEach((ln, j) => ctx.fillText(ln, x + pad, top + j * lh));
    // 進化のヒント
    if (hint) {
      ctx.font = font(11.5, 800);
      const hl = wrapText(ctx, hint.text, w - pad * 2 - 10);
      const hy = y + h - pad - costH - hl.length * 16 - 4;
      ctx.fillStyle = hint.ready ? 'rgba(255,217,138,0.45)' : 'rgba(185,162,238,0.22)';
      rr(ctx, x + pad - 4, hy - 4, w - pad * 2 + 8, hl.length * 16 + 8, 8); ctx.fill();
      ctx.fillStyle = hint.ready ? '#8a5a12' : '#5d4b96';
      hl.forEach((ln, j) => ctx.fillText(ln, x + pad + 2, hy + j * 16));
    }
    // 代価（お店）
    if (o.cost) {
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(90,50,110,0.9)'; rr(ctx, x + 6, y + h - 32, w - 12, 26, 13); ctx.fill();
      ctx.font = font(12, 900); ctx.fillStyle = '#ffe0ea'; ctx.textAlign = 'center';
      ctx.fillText(o.cost, x + w / 2, y + h - 19, w - 24);
    }
    if (o.sold) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(40,30,80,0.6)'; rr(ctx, x, y, w, h, 20); ctx.fill();
      ctx.font = font(22, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      outlined(ctx, 'とりかえた', x + w / 2, y + h / 2, '#fff6d8', 'rgba(60,40,110,0.9)', 5);
    }
    ctx.restore();
  }

  /** カードに出す進化の手がかり（おまもり → 相方になる わざ） */
  evoHintFor(u) {
    const run = this.run;
    const list = EVO_PARTNER_OF[u.id];
    if (!list?.length) return null;
    const use = run.weaponUse || {};
    const e = list.slice().sort((a, b) => (use[b.base] || 0) - (use[a.base] || 0))[0];
    const liked = (use[e.base] || 0) > 0;
    return { text: `この おまもり があると『${getUpgrade(e.base).name}』が『${e.name}』に しんか できる${liked ? '（よく使う わざ）' : ''}`, ready: liked };
  }

  /** カードをならべる位置（縦長：縦に / 横長：横に） */
  cardRects(n, top, bottom) {
    const W = this.W;
    if (this.portrait) {
      const gap = 12, cw = Math.min(W - 28, 560), x = (W - cw) / 2;
      const ch = Math.min(190, (bottom - top - gap * (n - 1)) / n);
      const total = ch * n + gap * (n - 1), y0 = bottom - total;   // 下に寄せる（親指の近く）
      return Array.from({ length: n }, (_, i) => ({ x, y: y0 + i * (ch + gap), w: cw, h: ch }));
    }
    const gap = 18, cw = Math.min(300, (W - 48 - gap * (n - 1)) / n), ch = Math.min(260, bottom - top);
    const total = cw * n + gap * (n - 1), x0 = (W - total) / 2, y0 = top + Math.max(0, (bottom - top - ch) * 0.35);
    return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (cw + gap), y: y0, w: cw, h: ch }));
  }

  /** 枠の上にカーソルがあるとき / タップしたとき：そのおまもりの説明 */
  drawSlotTooltip(ctx) {
    let h = this.hoverSlot;
    this.hoverSlot = null;
    if (!h && this.infoSlot?.r) {
      const I = this.infoSlot, cur = this.run?.slots.passive?.[I.i];
      if (cur === I.s) h = I; else this.infoSlot = null;
    }
    if (!h) return;
    const s = h.s, u = getUpgrade(s.id);
    ctx.save();
    ctx.font = font(13, 700);
    const text = typeof u.desc === 'function' ? u.desc(Math.max(0, s.lv - 1)) : '';
    const hint = this.evoHintFor(u)?.text;
    const w = Math.min(360, this.W - 20);
    const lines = wrapText(ctx, text + (hint ? `\n${hint}` : ''), w - 24);
    const hh = 34 + lines.length * 18;
    const x = clamp(h.r.x + h.r.w / 2 - w / 2, 10, this.W - w - 10);
    const y = h.r.y + h.r.h + 10 + hh < this.H ? h.r.y + h.r.h + 10 : h.r.y - hh - 10;
    this.panel(ctx, x, y, w, hh, { fill: 'rgba(252,249,255,0.96)', line: 'rgba(185,162,238,0.9)', r: 12 });
    ctx.fillStyle = C.ink; ctx.font = font(14, 900); ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    ctx.fillText(`${u.name}  Lv${s.lv}`, x + 12, y + 9);
    ctx.font = font(13, 700); ctx.fillStyle = '#5a4a88';
    lines.forEach((ln, i) => ctx.fillText(ln, x + 12, y + 30 + i * 18));
    ctx.restore();
  }

  // ---- マップ -------------------------------------------------------------------------
  /** 縦長：1 段ずつの間隔を決めて上下にずらす（えらべる段を画面の 70% に）。横長：全体を横に */
  mapLayout(top, bottom) {
    const W = this.W, horiz = W > this.H * 1.05;
    if (horiz) {
      const x0 = 70, x1 = W - 70, y0 = top + 26, y1 = bottom - 30;
      return { horiz, pos: (f, c) => ({ x: x0 + (x1 - x0) * (f / R.FLOORS), y: y0 + (y1 - y0) * (c / (R.LANES - 1)) }) };
    }
    const step = Math.max(84, 64 * this.k);
    const x0 = 64, x1 = W - 64;
    const run = this.run;
    const cf = Math.min(R.FLOORS, R.floorOf(run) + 1);
    const want = this.H * 0.7;
    const auto = want + cf * step;   // 階 cf を want の高さに
    const minY = top + 50 + R.FLOORS * step, maxY = bottom - 30;   // ずらせる範囲（いちばん下の段が bottom より上、ボスが top より下）
    let base = this.mapScroll ?? auto;
    // えらべる段は ~70% に置く（地図ぜんぶが入らなくても）。なぞれば ボスまで見られる
    base = clamp(base, Math.min(maxY, minY, auto), Math.max(maxY, minY, auto));
    this.mapBase = base;
    return { horiz, step, top, bottom, pos: (f, c) => ({ x: x0 + (x1 - x0) * (c / (R.LANES - 1)), y: base - f * step }) };
  }
  nodePos(L, n) {
    if (n.type === 'boss') { const p = L.pos(R.FLOORS, (R.LANES - 1) / 2); return L.horiz ? { x: p.x + 8, y: p.y } : { x: p.x, y: p.y - 8 }; }
    const p = L.pos(n.f, n.c);
    const j = ((n.id * 7919) % 100) / 100 - 0.5, k = ((n.id * 104729) % 100) / 100 - 0.5;
    return { x: p.x + j * 14, y: p.y + k * 14 };
  }

  drawMap(ctx) {
    const run = this.run, W = this.W, H = this.H;
    this.ui.drawNightSky(ctx, 1, false);
    ctx.save(); ctx.fillStyle = 'rgba(11,10,31,0.35)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    this.hits = [];
    // 縦長：指でなぞると上下にずれる（スティックの動きを借りる）
    const st = input.stick;
    if (!this.portrait) this.mapScroll = null;
    else if (st.active) {
      if (this._drag == null) this._drag = { y: st.y, base: this.mapBase ?? H * 0.7 };
      this.mapScroll = this._drag.base + (st.y - this._drag.y);
    } else this._drag = null;
    const bottomBar = this.bottomY - this.bhMain - 8;
    const mapTop = this.portrait ? H * 0.2 : 140;
    const L = this.mapLayout(mapTop, bottomBar);
    const ch = R.choices(run);
    const chIds = new Set(ch.map((n) => n.id));
    const visited = new Set(run.path);
    const byId = new Map(run.map.map((n) => [n.id, n]));
    const P = new Map(run.map.map((n) => [n.id, this.nodePos(L, n)]));
    ctx.save();
    if (this.portrait) { ctx.beginPath(); ctx.rect(0, mapTop - 30, W, bottomBar - mapTop + 40); ctx.clip(); }
    ctx.lineCap = 'round';
    for (const n of run.map) {
      for (const id of n.next) {
        const a = P.get(n.id), b = P.get(id);
        const walked = visited.has(n.id) && (visited.has(id) || id === run.cur);
        const open = (run.at === n.id && chIds.has(id));
        ctx.setLineDash(walked ? [] : [3, 7]);
        ctx.strokeStyle = walked ? 'rgba(255,233,168,0.85)' : open ? `rgba(255,246,216,${0.55 + 0.35 * Math.sin(this.t * 4)})` : 'rgba(203,184,240,0.32)';
        ctx.lineWidth = walked ? 4 : open ? 3 : 2;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    const hov = !this.touch ? run.map.find((n) => chIds.has(n.id) && Math.hypot(P.get(n.id).x - input.mouse.x, P.get(n.id).y - input.mouse.y) < 32) : null;
    if (this.sel === null && ch.length === 1) this.sel = ch[0].id;
    const focusN = (this.sel !== null ? byId.get(this.sel) : null) || hov || (this.ui.kbNav ? ch[this.kbSel % Math.max(1, ch.length)] : null);
    for (const n of run.map) {
      const p = P.get(n.id), can = chIds.has(n.id), done = visited.has(n.id);
      if (this.portrait && (p.y < mapTop - 40 || p.y > bottomBar + 20)) continue;
      this.drawNode(ctx, n, p.x, p.y, { can, done, focus: focusN === n, past: !can && !done && n.f <= R.floorOf(run) });
      if (can) this.btn({ x: p.x - 32, y: p.y - 32, w: 64, h: 64 }, () => this.tapNode(n));
    }
    const here = run.at !== null ? P.get(run.at) : null;
    const fp = here || (L.horiz ? { x: L.pos(0, 0).x - 46, y: (L.pos(0, 0).y + L.pos(0, R.LANES - 1).y) / 2 } : { x: W / 2, y: L.pos(0, 0).y + 50 });
    const bob = Math.sin(this.t * 2) * 3;
    drawFaceIcon(ctx, fp.x + (here ? 22 : 0), fp.y - (here ? 26 : 0) + bob, 17, 'smile', this.t);
    ctx.restore();

    // 上：見出し（読むだけ）
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, mapTop);
    g.addColorStop(0, 'rgba(11,10,31,0.95)'); g.addColorStop(1, 'rgba(11,10,31,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, mapTop);
    ctx.restore();
    this.topBar(ctx, 'ゆめの地図');
    // 選んでいるマスの説明（マスのそば）
    const info = focusN;
    if (info) {
      const p = P.get(info.id);
      const T = R.NODE_TYPES[info.type];
      const text = NODE_DESC[info.type](info);
      ctx.save();
      ctx.font = font(13.5, 700);
      const w = Math.min(Math.max(ctx.measureText(text).width + 32, 200), W - 24);
      const lines = wrapText(ctx, text, w - 28);
      const hh = 38 + lines.length * 19;
      const x = clamp(p.x - w / 2, 12, W - w - 12);
      let y = p.y - 40 - hh;
      if (y < mapTop - 20) y = p.y + 40;
      this.panel(ctx, x, y, w, hh, { fill: 'rgba(252,249,255,0.96)', line: T.color, lw: 2.5, r: 14 });
      ctx.fillStyle = C.ink; ctx.font = font(16, 900); ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      ctx.fillText(T.label === '？' ? '「？」' : T.label, x + 14, y + 10);
      ctx.font = font(13.5, 700); ctx.fillStyle = '#5a4a88';
      lines.forEach((ln, i) => ctx.fillText(ln, x + 14, y + 34 + i * 19));
      ctx.restore();
    }
    // 下：ビルド ／ ここへ すすむ
    const by = this.bottomY - this.bhMain;
    const bR = this.pillAt(ctx, 'ビルド', 16, by + (this.bhMain - this.bh) / 2, { size: 15, minW: 96 });
    this.btn(bR, () => { this.buildOpen = true; this.game.audio.play('select'); });
    const sel = this.sel !== null && chIds.has(this.sel) ? this.sel : null;
    const mx = bR.x + bR.w + 12;
    this.mainButton(ctx, sel !== null ? 'ここへ すすむ' : 'つぎのマスを えらんでね', mx, by, W - mx - 16, () => this.game.chooseNode(sel), { disabled: sel === null, size: sel !== null ? 18 : 15 });
    if (!this.touch) {
      ctx.save();
      ctx.font = font(12, 700); ctx.fillStyle = 'rgba(214,200,255,0.75)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('マスを クリック → すすむ（←→ と Enter でも）　B：ビルド', W / 2, by - 14);
      ctx.restore();
    }
    this.drawSlotTooltip(ctx);
    if (this.buildOpen) this.drawBuildOverlay(ctx, () => { this.buildOpen = false; });
  }

  tapNode(n) {
    if (this.sel === n.id && !this.touch) { this.game.chooseNode(n.id); return; }
    this.sel = n.id; this.game.audio.play('select');
  }
  onEmptyClick() { this.infoSlot = null; }

  mapKeys(inp) {
    if (this.buildOpen) { if (inp.wasPressed('Escape', 'KeyB', 'Enter')) this.buildOpen = false; return; }
    if (inp.wasPressed('KeyB')) { this.buildOpen = true; return; }
    const ch = R.choices(this.run);
    if (!ch.length) return;
    if (inp.wasPressed('ArrowRight', 'ArrowDown', 'KeyD', 'KeyS')) { this.kbSel = (this.kbSel + 1) % ch.length; this.ui.kbNav = true; this.sel = ch[this.kbSel].id; }
    if (inp.wasPressed('ArrowLeft', 'ArrowUp', 'KeyA', 'KeyW')) { this.kbSel = (this.kbSel + ch.length - 1) % ch.length; this.ui.kbNav = true; this.sel = ch[this.kbSel].id; }
    if (inp.wasPressed('Enter', 'Space')) this.game.chooseNode((this.sel !== null && ch.some((n) => n.id === this.sel)) ? this.sel : ch[this.kbSel % ch.length].id);
  }

  drawNode(ctx, n, x, y, o) {
    const T = R.NODE_TYPES[n.type];
    const boss = n.type === 'boss';
    const r = boss ? 34 : 21;
    ctx.save();
    const a = o.done ? 0.75 : o.can ? 1 : o.past ? 0.25 : 0.6;
    ctx.globalAlpha = a;
    if (o.can) {
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 4 + n.c);
      ctx.shadowColor = T.color; ctx.shadowBlur = 12 + pulse * 10;
    }
    ctx.fillStyle = o.done ? 'rgba(70,60,120,0.95)' : 'rgba(28,22,64,0.95)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = o.focus ? 4 : o.can ? 3 : 2;
    ctx.strokeStyle = o.focus ? C.gold : T.color;
    ctx.stroke();
    if (o.can) {
      ctx.strokeStyle = `rgba(255,246,216,${0.35 + 0.3 * Math.sin(this.t * 4)})`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, r + 6 + Math.sin(this.t * 4) * 1.5, 0, TAU); ctx.stroke();
    }
    // しるし
    if (boss) {
      ctx.fillStyle = '#5b4a85'; ctx.beginPath(); ctx.arc(x, y, r * 0.78, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1a1229'; ctx.beginPath(); ctx.arc(x - 2, y - 1, r * 0.74, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff6b8a';
      ctx.beginPath(); ctx.ellipse(x - 9, y - 3, 4.5, 2.6, 0, 0, TAU); ctx.ellipse(x + 9, y - 3, 4.5, 2.6, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(191,227,255,0.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x - 9, y + 1); ctx.lineTo(x - 10, y + 14); ctx.moveTo(x + 9, y + 1); ctx.lineTo(x + 10, y + 14); ctx.stroke();
    } else if (n.type === 'event') {
      ctx.font = font(22, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#efe6ff'; ctx.fillText('？', x, y + 1);
    } else if (n.type === 'shop') {
      // とりかえっこ：⇄ の矢印
      const rr = r * 0.72;
      ctx.fillStyle = T.color; ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#fff6d8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.stroke();
      ctx.strokeStyle = C.ink; ctx.fillStyle = C.ink; ctx.lineWidth = 3; ctx.lineCap = 'round';
      const a = rr * 0.5, dy = rr * 0.26, hd = rr * 0.24;
      ctx.beginPath(); ctx.moveTo(x - a, y - dy); ctx.lineTo(x + a, y - dy); ctx.moveTo(x + a, y + dy); ctx.lineTo(x - a, y + dy); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + a + 3, y - dy); ctx.lineTo(x + a - hd, y - dy - hd); ctx.lineTo(x + a - hd, y - dy + hd); ctx.closePath();
      ctx.moveTo(x - a - 3, y + dy); ctx.lineTo(x - a + hd, y + dy - hd); ctx.lineTo(x - a + hd, y + dy + hd); ctx.closePath();
      ctx.fill();
    } else {
      const icon = { battle: 'pillow', elite: 'eye', rest: 'moon' }[n.type];
      drawUpgradeIcon(ctx, { icon, color: T.color, rarity: 'common' }, x, y, r * 0.72, this.t);
      if (n.type === 'elite') {
        ctx.strokeStyle = '#ff3355'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, r * 0.72, 0, TAU); ctx.stroke();
      }
    }
    if (o.done) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(x + r * 0.7, y + r * 0.7, 7, 0, TAU); ctx.fill();
      ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + r * 0.7 - 3.5, y + r * 0.7); ctx.lineTo(x + r * 0.7 - 1, y + r * 0.7 + 3); ctx.lineTo(x + r * 0.7 + 4, y + r * 0.7 - 3); ctx.stroke();
    }
    // 名前（えらべるマスとボスだけ）
    if (o.can || boss) {
      ctx.globalAlpha = 1;
      ctx.font = font(12.5, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      outlined(ctx, T.label, x, y + r + 5, '#fbf7ff', 'rgba(20,14,48,0.95)', 4);
    }
    ctx.restore();
  }

  // ---- ビルドの全体（マップの「ビルド」） ------------------------------------------------
  drawBuildOverlay(ctx, onClose) {
    const W = this.W, H = this.H;
    ctx.save(); ctx.fillStyle = 'rgba(12,9,32,0.82)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    this.hits = [];
    this.btn({ x: 0, y: 0, w: W, h: H }, onClose, { pad: 0 });
    const w = Math.min(W - 24, 680);
    const x = (W - w) / 2;
    const ph = this.buildPanelHeight(w);
    const by = this.bottomY - this.bhMain - this.bh - 12;
    const y = Math.max(this.topY + 20, by - ph - 16);
    this.btn({ x, y, w, h: ph }, () => {}, { pad: 0 });
    this.drawBuildPanel(ctx, x, y, w);
    this.mainButton(ctx, 'とじる', W / 2 - 140, by, 280, onClose);
    const ql = this.confirmTitle > 0 ? 'ほんとうに タイトルへ？（もう一度）' : 'タイトルへ（あとで つづきから）';
    const qR = this.pillAt(ctx, ql, W / 2, by + this.bhMain + 8, { align: 'center', size: 13, minW: 200, dim: this.confirmTitle <= 0 });
    this.btn(qR, () => {
      if (this.confirmTitle > 0) { this.game.suspendToTitle(); return; }
      this.confirmTitle = 2.5;
    });
    this.drawSlotTooltip(ctx);
  }
  buildPanelHeight(w) {
    const size = Math.min(56, (w - 40 - 5 * 8) / 6);
    const evoRows = Math.max(1, this.evoRowCount());
    return 50 + size + 22 + 26 + evoRows * 22 + 16;
  }
  evoRowCount() {
    const run = this.run;
    let n = 0;
    for (const sl of run.slots.passive) n += (EVO_PARTNER_OF[sl.id] || []).length;
    return Math.min(6, n + Math.min(2, Object.keys(run.weaponUse || {}).length));
  }
  /** おまもりの枠＋しんかのレシピ。戻り値＝高さ */
  drawBuildPanel(ctx, x, y, w, o = {}) {
    const size = Math.min(56, (w - 40 - 5 * 8) / 6);
    const ph = this.buildPanelHeight(w) + (o.extraH || 0);
    this.panel(ctx, x, y, w, ph, { fill: 'rgba(28,22,64,0.94)' });
    ctx.save();
    ctx.font = font(19, 900); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff6d8'; ctx.fillText(o.title || 'おまもり（一夜のあいだ ずっと残る）', x + 20, y + 26, w - 120);
    ctx.restore();
    this.sheepBadge(ctx, x + w - 84, y + 26);
    const gx = x + (w - (6 * size + 5 * 8)) / 2;
    const run = this.run;
    for (let i = 0; i < R.SLOTS.passive; i++) {
      const sx = gx + i * (size + 8), s = run.slots.passive[i], r = { x: sx, y: y + 50, w: size, h: size };
      this.drawSlot(ctx, s, sx, y + 50, size);
      if (s) {
        if (!this.touch && hit(r, input.mouse.x, input.mouse.y)) this.hoverSlot = { kind: 'passive', i, s, r };
        const I = this.infoSlot;
        if (I && I.i === i) { I.r = r; I.s = s; }
        this.btn(r, () => { this.infoSlot = I && I.i === i ? null : { kind: 'passive', i, r, s }; }, { pad: 4 });
      }
    }
    this.drawEvoHints(ctx, x + 20, y + 50 + size + 18, w - 40, 6, { fs: this.portrait ? 11.5 : 12.5, lh: 22 });
    return ph;
  }

  // ---- 報酬 ----------------------------------------------------------------------------
  drawReward(ctx) {
    const run = this.run, P = run.pending, W = this.W, H = this.H, t = this.enterT;
    this.hits = [];
    if (!P || P.kind !== 'reward') return;
    const a = clamp(t / 0.3, 0, 1);
    ctx.save();
    ctx.fillStyle = `rgba(16,12,40,${0.82 * a})`; ctx.fillRect(0, 0, W, H);
    ctx.restore();
    const yb = this.topBar(ctx, P.title || 'ゆめのおくりもの');
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(14, 700); ctx.fillStyle = '#ece4ff';
    const sub = `ずっと残る おまもりを ひとつ えらんでね${P.total > 1 ? `（${P.round} / ${P.total}）` : ''}`;
    wrapText(ctx, sub, W - 40).forEach((ln, i) => ctx.fillText(ln, W / 2, yb + 10 + i * 18));
    ctx.restore();
    const offers = P.offers.map((id) => getUpgrade(id));
    // 下：これにする ／ なにも とらない ／ ひつじで ひきなおす
    const mainY = this.bottomY - this.bhMain;
    const rowY = mainY - this.bh - 10;
    const rects = this.cardRects(offers.length, yb + 34, rowY - 14);
    const m = input.mouse;
    const flip = this.ui.reroll?.where === 'reward' ? clamp(this.ui.reroll.t / 0.35, 0, 1) : 1;
    offers.forEach((u, i) => {
      const r = rects[i];
      const kk = easeOutBack((t - 0.1 - i * 0.07) / 0.4);
      if (kk <= 0) return;
      const status = R.canTake(run, u);
      const hover = !this.touch && !this.mode && hit(r, m.x, m.y);
      ctx.save();
      if (flip < 1 && u.id !== P.pin) { const f = Math.abs(Math.cos(flip * Math.PI)); ctx.translate(0, r.y + r.h / 2); ctx.scale(1, Math.max(0.05, f)); ctx.translate(0, -(r.y + r.h / 2)); }
      this.drawPermCard(ctx, u, r.x, r.y + (1 - clamp(kk, 0, 1)) * 40, r.w, r.h, { status, hover, sel: this.pick === i, dim: status === 'max', pin: u.id === P.pin });
      ctx.restore();
      if (!this.mode && status !== 'max') this.btn(r, () => this.tapReward(i));
    });
    const sel = this.pick >= 0 ? offers[this.pick] : null;
    this.mainButton(ctx, sel ? `『${sel.name}』に する` : 'カードを えらんでね', 16, mainY, W - 32, () => this.confirmReward(), { disabled: !sel, size: sel ? 17 : 15 });
    const full = (run.sheep ?? 0) >= R.sheepCap(run);
    const skipR = this.pillAt(ctx, full ? 'なにも とらない（ひつじは いっぱい）' : 'なにも とらない（🐑 +1）', 16, rowY, { size: 13, dim: true, padX: 24 });
    this.btn(skipR, () => this.game.takeReward(-1));
    const canRe = (run.sheep ?? 0) > 0;
    const reR = this.pillAt(ctx, canRe ? `🐑 ひきなおす（のこり ${run.sheep}）` : '🐑 ひつじが いない', W - 16, rowY, { align: 'right', size: 13, dim: !canRe, padX: 24 });
    if (canRe) this.btn(reR, () => { this.pick = -1; this.game.rerollReward(); });
    if (this.mode === 'replace') {
      const u = offers[this.flow.i];
      this.pickSheet(ctx, `『${u.name}』と 入れかえる おまもりを えらんでね（手放したものは もどらない）`, () => true,
        (idx) => { const i = this.flow.i; this.cancel(); this.pick = -1; this.game.takeReward(i, idx); }, { confirm: 'これと 入れかえる' });
    }
    this.drawSlotTooltip(ctx);
  }
  tapReward(i) {
    if (this.pick !== i) { this.pick = i; this.game.audio.play('select'); return; }
    this.confirmReward();
  }
  confirmReward() {
    const i = this.pick;
    if (i < 0) return;
    const run = this.run, u = getUpgrade(run.pending.offers[i]);
    if (R.canTake(run, u) === 'full') { this.mode = 'replace'; this.flow = { i }; this.slotPick = -1; this.game.audio.play('select'); return; }
    this.pick = -1;
    this.game.takeReward(i);
  }
  rewardKeys(inp) {
    if (this.mode) { if (inp.wasPressed('Escape')) this.cancel(); const k = this.numKey(inp); if (k >= 0 && k < this.run.slots.passive.length) { this.slotPick = k; } if (inp.wasPressed('Enter') && this.slotPick >= 0) { const i = this.flow.i, idx = this.slotPick; this.cancel(); this.pick = -1; this.game.takeReward(i, idx); } return; }
    const k = this.numKey(inp);
    if (k >= 0 && k < 3) this.tapReward(k);
    else if (inp.wasPressed('Enter')) this.confirmReward();
    else if (inp.wasPressed('KeyS')) this.game.takeReward(-1);
    else if (inp.wasPressed('KeyR')) { this.pick = -1; this.game.rerollReward(); }
  }

  // ---- お店 ----------------------------------------------------------------------------
  costText(o) {
    if (o.cost === 'give') return '代価：もっている おまもりを 1つ 手放す';
    if (o.cost === 'light') return `代価：星明かりの最大 -${R.SHOP_LIGHT_COST}`;
    const c = R.CURSES[o.curse];
    return `代価：つぎの2戦「${c?.name}」（${c?.desc}）`;
  }
  drawShop(ctx) {
    const run = this.run, node = R.nodeById(run, run.cur), W = this.W;
    this.ui.drawNightSky(ctx, 1, false);
    ctx.save(); ctx.fillStyle = 'rgba(11,10,31,0.5)'; ctx.fillRect(0, 0, W, this.H); ctx.restore();
    this.hits = [];
    const yb = this.topBar(ctx, 'ゆめのおみせ');
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = font(14, 700); ctx.fillStyle = '#ece4ff';
    ctx.fillText('お金はいらないよ。かわりに、なにかと とりかえっこ。', W / 2, yb + 10, W - 30);
    ctx.restore();
    const offers = node?.shop || [];
    const mainY = this.bottomY - this.bhMain, rowY = mainY - this.bh - 10;
    const rects = this.cardRects(offers.length, yb + 30, rowY - 14);
    const m = input.mouse;
    const flip = this.ui.reroll?.where === 'shop' ? clamp(this.ui.reroll.t / 0.35, 0, 1) : 1;
    offers.forEach((o, i) => {
      const u = getUpgrade(o.id), r = rects[i];
      const status = R.canTake(run, u);
      const hover = !this.touch && !this.mode && !o.sold && hit(r, m.x, m.y);
      ctx.save();
      if (flip < 1 && !o.pin && !o.sold) { const f = Math.abs(Math.cos(flip * Math.PI)); ctx.translate(0, r.y + r.h / 2); ctx.scale(1, Math.max(0.05, f)); ctx.translate(0, -(r.y + r.h / 2)); }
      this.drawPermCard(ctx, u, r.x, r.y, r.w, r.h, { status, hover, sel: this.pick === i, cost: this.costText(o), sold: o.sold, dim: status === 'max', pin: o.pin });
      ctx.restore();
      if (!this.mode && !o.sold && status !== 'max') this.btn(r, () => this.tapShop(i));
    });
    const sel = this.pick >= 0 ? offers[this.pick] : null;
    if (sel) this.mainButton(ctx, 'とりかえっこ する', 16, mainY, W - 32, () => this.confirmShop());
    else this.mainButton(ctx, 'お店をでる', 16, mainY, W - 32, () => this.game.shopLeave(), { size: 16 });
    if (sel) { const r = this.pillAt(ctx, 'お店をでる', 16, rowY, { size: 13, dim: true, padX: 24 }); this.btn(r, () => this.game.shopLeave()); }
    const canRe = (run.sheep ?? 0) > 0 && !node?.shopRerolled;
    const reR = this.pillAt(ctx, node?.shopRerolled ? '🐑 入れかえは 1回だけ' : canRe ? `🐑 品物を 入れかえる（のこり ${run.sheep}）` : '🐑 ひつじが いない', W - 16, rowY, { align: 'right', size: 13, dim: !canRe, padX: 24 });
    if (canRe) this.btn(reR, () => { this.pick = -1; this.game.rerollShop(); });
    if (this.mode === 'give') {
      const u = getUpgrade(offers[this.flow.i].id);
      this.pickSheet(ctx, `『${u.name}』の かわりに 手放す おまもりを えらんでね`, (i, s) => s.id !== u.id, (idx) => this.shopGive(idx), { confirm: 'これを 手放す' });
    } else if (this.mode === 'replace') {
      const u = getUpgrade(offers[this.flow.i].id);
      this.pickSheet(ctx, `『${u.name}』と 入れかえる おまもりを えらんでね`, () => true, (idx) => this.shopFinish(idx), { confirm: 'これと 入れかえる' });
    }
    this.drawSlotTooltip(ctx);
  }
  tapShop(i) {
    if (this.pick !== i) { this.pick = i; this.game.audio.play('select'); return; }
    this.confirmShop();
  }
  confirmShop() {
    const i = this.pick;
    if (i < 0) return;
    const run = this.run, node = R.nodeById(run, run.cur), o = node.shop[i], u = getUpgrade(o.id);
    this.flow = { i, give: null };
    this.slotPick = -1;
    this.game.audio.play('select');
    if (o.cost === 'give') { this.mode = 'give'; return; }
    if (R.canTake(run, u) === 'full') { this.mode = 'replace'; return; }
    this.shopFinish(-1);
  }
  shopGive(idx) {
    const run = this.run, node = R.nodeById(run, run.cur), o = node.shop[this.flow.i], u = getUpgrade(o.id);
    const giving = run.slots.passive[idx];
    if (!giving || giving.id === u.id) { this.game.audio.play('noCharge'); return; }
    this.flow.give = { kind: 'passive', index: idx };
    // 手放したあとでも枠がいっぱいなら入れかえへ
    const full = !R.slotOf(run, u.id) && run.slots.passive.length - 1 >= R.SLOTS.passive;
    if (full) { this.mode = 'replace'; this.slotPick = -1; return; }
    this.shopFinish(-1);
  }
  shopFinish(replaceIdx) {
    const f = this.flow;
    this.cancel(); this.pick = -1;
    this.game.shopBuy(f.i, f.give, replaceIdx);
  }
  shopKeys(inp) {
    if (this.mode) { if (inp.wasPressed('Escape')) this.cancel(); return; }
    const k = this.numKey(inp);
    const node = R.nodeById(this.run, this.run.cur);
    if (k >= 0 && k < (node?.shop?.length || 0) && !node.shop[k].sold) this.tapShop(k);
    else if (inp.wasPressed('Enter') && this.pick >= 0) this.confirmShop();
    else if (inp.wasPressed('KeyR')) { this.pick = -1; this.game.rerollShop(); }
    else if (inp.wasPressed('Escape', 'KeyQ')) this.game.shopLeave();
  }

  // ---- 休憩 ----------------------------------------------------------------------------
  drawRest(ctx) {
    const run = this.run, W = this.W, H = this.H, port = this.portrait;
    const pickOnly = run.pending?.kind === 'pickOwned';
    this.ui.drawNightSky(ctx, 1, false);
    ctx.save(); ctx.fillStyle = 'rgba(11,10,31,0.4)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    this.hits = [];
    const yb = this.topBar(ctx, pickOnly ? 'かがみの扉' : 'ひとやすみ');
    const ph = port ? H * 0.26 : H * 0.62;
    ctx.save();
    ctx.globalAlpha = 0.9;
    try { this.ui.drawPortraitAt(ctx, port ? W * 0.5 : W * 0.84, port ? yb + ph + 10 : H * 0.98, ph, pickOnly ? 'smile' : 'sleepy'); } catch { /* noop */ }
    ctx.restore();
    const upgradable = (i, s) => s && s.lv < getUpgrade(s.id).maxLevel;
    const any = run.slots.passive.some((s, i) => upgradable(i, s));
    if (this.mode === 'upgrade' || pickOnly) {
      if (!any) {
        ctx.save(); ctx.textAlign = 'center'; ctx.font = font(15, 800); ctx.fillStyle = '#fff6d8';
        ctx.fillText('育てられる おまもりが まだないみたい', W / 2, this.bottomY - this.bhMain - 30); ctx.restore();
        this.mainButton(ctx, 'つづける', 16, this.bottomY - this.bhMain, W - 32, () => this.game.completeNode());
        return;
      }
      this.pickSheet(ctx, pickOnly ? (run.pending.title || 'おまもりを 1つ えらんでね（+1）') : '育てる おまもりを えらんでね（+1）', upgradable,
        (i) => { this.cancel(); this.game.restUpgrade('passive', i); },
        { confirm: 'これを 育てる', cancel: pickOnly ? 'やめておく' : 'もどる', onCancel: () => { if (pickOnly) this.game.completeNode(); else this.cancel(); } });
      this.drawSlotTooltip(ctx);
      return;
    }
    const full = (run.sheep ?? 0) >= R.sheepCap(run);
    const sheepTxt = full ? '' : '　🐑 +1';
    const opts = [
      { title: 'ぐっすり ねむる', desc: `星明かりを ${Math.round(R.maxLightOf(run) * 0.4)} 回復（最大の40%）${sheepTxt}`, icon: 'moon', color: '#bfe3ff', fn: () => this.game.restHeal() },
      { title: 'おまもりを あたためる', desc: any ? `もっている おまもりを 1つ +1${sheepTxt}` : '（育てられる おまもりが まだない）', icon: 'sparkle', color: '#ffd98a', fn: () => { if (any) { this.mode = 'upgrade'; this.slotPick = -1; this.game.audio.play('select'); } }, dim: !any },
    ];
    const bw = port ? W - 32 : Math.min(360, W * 0.3), bh = port ? Math.max(96, 84 * this.k) : 150, gap = 14;
    const total = port ? bh * 2 + gap : bh;
    const y0 = port ? this.bottomY - total : yb + 30;
    const x0 = port ? 16 : Math.max(20, W * 0.36 - bw - gap / 2);
    opts.forEach((o, i) => {
      const x = port ? x0 : x0 + i * (bw + gap), y = port ? y0 + i * (bh + gap) : y0;
      const r = { x, y, w: bw, h: bh };
      const hov = !this.touch && hit(r, input.mouse.x, input.mouse.y);
      ctx.save();
      if (o.dim) ctx.globalAlpha = 0.55;
      this.panel(ctx, x, y, bw, bh, { fill: hov ? 'rgba(70,56,140,0.95)' : 'rgba(40,32,90,0.94)', line: o.color, lw: hov ? 3 : 2, r: 20 });
      drawUpgradeIcon(ctx, { icon: o.icon, color: o.color, rarity: 'common' }, x + 40, y + bh / 2, 24, this.t);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.font = font(19, 900); ctx.fillStyle = '#fff6d8'; ctx.fillText(o.title, x + 78, y + 16);
      ctx.font = font(13.5, 700); ctx.fillStyle = '#ece4ff';
      wrapText(ctx, o.desc, bw - 96).slice(0, 3).forEach((ln, j) => ctx.fillText(ln, x + 78, y + 46 + j * 19));
      if (!this.touch) { ctx.font = font(12, 900); ctx.fillStyle = 'rgba(214,200,255,0.7)'; ctx.fillText(String(i + 1), x + bw - 22, y + 12); }
      ctx.restore();
      this.btn(r, o.fn);
    });
    this.drawSlotTooltip(ctx);
  }
  restKeys(inp) {
    const pickOnly = this.run.pending?.kind === 'pickOwned';
    if (this.mode === 'upgrade' || pickOnly) { if (inp.wasPressed('Escape') && !pickOnly) this.cancel(); return; }
    if (inp.wasPressed('Digit1', 'Numpad1')) this.game.restHeal();
    else if (inp.wasPressed('Digit2', 'Numpad2')) { this.mode = 'upgrade'; this.slotPick = -1; }
  }

  // ---- 「？」イベント ----------------------------------------------------------------------
  drawEvent(ctx) {
    const run = this.run, node = R.nodeById(run, run.cur), W = this.W, port = this.portrait;
    const ev = R.eventById(node?.ev);
    this.ui.drawNightSky(ctx, 1, false);
    ctx.save(); ctx.fillStyle = 'rgba(11,10,31,0.45)'; ctx.fillRect(0, 0, W, this.H); ctx.restore();
    this.hits = [];
    const yb = this.topBar(ctx, '「？」');
    const w = Math.min(W - 32, 620), x = (W - w) / 2;
    const k = easeOutCubic(this.enterT / 0.4);
    let y = yb + (port ? 20 : 12) + (1 - k) * 20;
    ctx.save();
    ctx.globalAlpha = k;
    const R0 = port ? 36 : 30;
    drawUpgradeIcon(ctx, { icon: ev.icon, color: '#e2d4ff', rarity: 'common' }, W / 2, y + R0, R0, this.t);
    for (let i = 0; i < 5; i++) sparkle(ctx, W / 2 + Math.cos(this.t * 0.7 + i * 1.3) * (R0 + 26), y + R0 + Math.sin(this.t * 0.9 + i * 1.7) * (R0 * 0.6), 4 + (i % 2) * 2, '#fff6d8', 0.4 + 0.5 * Math.sin(this.t * 3 + i));
    y += R0 * 2 + 14;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(port ? 26 : 28, 900);
    this.ui.logoText(ctx, ev.title, W / 2, y + 10, port ? 26 : 28);
    y += 40;
    ctx.font = font(16, 700); ctx.fillStyle = '#ece4ff';
    const lines = wrapText(ctx, ev.text, w - 40);
    lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + i * 26));
    y += lines.length * 26 + 14;
    ctx.restore();
    const res = this.ui.eventResult;
    if (res) {
      ctx.save();
      ctx.font = font(15, 800);
      const rl = wrapText(ctx, res, w - 48);
      const hh = rl.length * 24 + 28;
      const ry = Math.max(y, this.bottomY - this.bhMain - 24 - hh);
      this.panel(ctx, x, ry, w, hh, { fill: 'rgba(252,249,255,0.95)', line: C.gold, lw: 2.5 });
      ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      rl.forEach((ln, i) => ctx.fillText(ln, W / 2, ry + 26 + i * 24));
      ctx.restore();
      this.mainButton(ctx, 'つづける', 16, this.bottomY - this.bhMain, W - 32, () => this.game.eventContinue());
    } else {
      // えらぶものは下から（親指の近く）
      const bh = Math.max(66, 60 * this.k), gap = 12, n = ev.choices.length;
      const top = this.bottomY - n * bh - (n - 1) * gap;
      ev.choices.forEach((c, i) => {
        const r = { x, y: top + i * (bh + gap), w, h: bh };
        const hov = !this.touch && hit(r, input.mouse.x, input.mouse.y);
        this.panel(ctx, r.x, r.y, r.w, r.h, { fill: hov ? 'rgba(70,56,140,0.96)' : 'rgba(40,32,90,0.94)', line: hov ? C.gold : 'rgba(214,200,255,0.55)', lw: hov ? 2.5 : 1.5, r: 16 });
        ctx.save();
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        const lx = r.x + (this.touch ? 18 : 44);
        if (!this.touch) { ctx.font = font(14, 900); ctx.fillStyle = '#b9a2ee'; ctx.fillText(String(i + 1), r.x + 18, r.y + bh / 2); }
        ctx.font = font(17, 900); ctx.fillStyle = '#fff6d8'; ctx.fillText(c.label, lx, r.y + bh * 0.34);
        ctx.font = font(13, 700); ctx.fillStyle = '#d9ccff'; ctx.fillText(c.desc, lx, r.y + bh * 0.7, r.w - (lx - r.x) - 14);
        ctx.restore();
        this.btn(r, () => this.game.eventChoose(i));
      });
    }
    this.drawSlotTooltip(ctx);
  }
  eventKeys(inp) {
    if (this.ui.eventResult) { if (inp.wasPressed('Enter', 'Space')) this.game.eventContinue(); return; }
    const k = this.numKey(inp);
    if (k >= 0) this.game.eventChoose(k);
  }

  // ---- 描画の入口 ------------------------------------------------------------------------
  draw(ctx) {
    switch (this.game.state) {
      case 'map': this.drawMap(ctx); break;
      case 'reward': this.drawReward(ctx); break;
      case 'shop': this.drawShop(ctx); break;
      case 'rest': this.drawRest(ctx); break;
      case 'event': this.drawEvent(ctx); break;
    }
    this.ui.drawToasts(ctx);
  }
}
export { NODE_DESC };
