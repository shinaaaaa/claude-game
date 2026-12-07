// ラン（一夜）の画面：マップ・報酬・お店・休憩・「？」イベント・ビルド（所持枠と進化のレシピ）。
// ui.js の drawOverlay（透明な 2D キャンバス、間引き描画）から呼ばれる。入力は game.update → ui.runAction → ここ。
// 状態の変更はすべて game のメソッド（chooseNode / takeReward / shopBuy / restHeal / restUpgrade / eventChoose …）。
import * as R from './run.js';
import { getUpgrade, RARITY, EVO_OF, EVO_PARTNER_OF, kindOf, KIND_LABEL } from './upgrades.js';
import { ELITES } from './enemies.js';
import { input } from './input.js';
import { C, TAU, font, clamp, easeOutCubic, easeOutBack, rr, sparkle, wrapText, outlined,
  drawUpgradeIcon, hit, drawFaceIcon } from './render/uiart.js';

const KINDS = ['weapon', 'passive'];
const NODE_DESC = {
  battle: () => `${R.BATTLE_TIME}秒 生きのびる。ごほうび 1つ`,
  elite: (n) => `ぬし『${ELITES[n.elite]?.name ?? '？'}』をはらう。ごほうび 2つ（きらきら多め）`,
  shop: () => 'お金のいらないお店。なにかと とりかえっこ',
  rest: () => 'ぐっすり眠って回復するか、強化をひとつ育てる',
  event: () => '何が起きるかは、行ってのおたのしみ',
  boss: () => '夜のおわりの大きな悪夢。たおせば夜明け',
};

export class RunUI {
  constructor(ui) {
    this.ui = ui;
    this.game = ui.game;
    this.hits = [];          // このフレームに描いたボタン {r, fn, key?}
    this.mode = null;        // 'replace' | 'give' | 'upgrade' | null（枠をえらぶ途中）
    this.flow = null;
    this.sel = null;         // マップ：えらんでいるマス（タッチは 2 回目のタップで決定）
    this.kbSel = 0;
    this.buildOpen = false;  // マップの「ビルド」
    this.confirmTitle = 0;
    this.enterT = 0;
    this.state = null;
    this.hoverSlot = null;
  }
  get W() { return this.ui.W; }
  get H() { return this.ui.H; }
  get portrait() { return this.ui.portrait; }
  get touch() { return this.ui.touch; }
  get run() { return this.game.run; }
  get t() { return this.ui.t; }

  onState(s) {
    this.state = s;
    this.mode = null; this.flow = null; this.sel = null; this.kbSel = 0; this.buildOpen = false; this.enterT = 0; this.confirmTitle = 0;
    this.infoSlot = null;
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
    const w = ctx.measureText(label).width + (o.padX ?? 40), h = o.h || 40;
    ctx.restore();
    const ax = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
    const r = { x: ax, y, w, h };
    this.pill(ctx, r, label, { focus: o.focus || (!this.touch && hit(r, input.mouse.x, input.mouse.y)), light: o.light, size: o.size, dim: o.dim });
    return r;
  }

  /** 画面上部：見出し・階・星明かり・呪い。戻り値＝下端の y */
  topBar(ctx, title, o = {}) {
    const run = this.run, W = this.W, port = this.portrait;
    const y = 12;
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const ts = port ? 24 : 26;
    ctx.font = font(ts, 900);
    this.ui.logoText(ctx, title, 20, y + 22, ts);
    ctx.textAlign = 'left';
    const tw = ctx.measureText(title).width;
    // 階
    const f = Math.max(0, R.floorOf(run) + 1), total = R.FLOORS + 1;
    ctx.font = font(13, 800); ctx.fillStyle = '#cbb8f0';
    const fl = run.cur !== null && this.game.state !== 'map' ? `${(R.nodeById(run, run.cur)?.f ?? 0) + 1} / ${total} 階` : `${f} / ${total} 階`;
    ctx.fillText(fl, 20 + tw + 14, y + 24);
    ctx.restore();
    // 星明かり
    const max = R.maxLightOf(run), cur = Math.round(run.light);
    const bw = port ? Math.min(220, W * 0.42) : 240, bx = port ? 20 : Math.min(W * 0.5 - bw / 2, W - bw - 300), by = port ? y + 54 : y + 12;
    this.lightBar(ctx, bx, by, bw, cur, max);
    let bottom = port ? by + 40 : y + 52;
    // 呪い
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

  // ---- 所持枠 -----------------------------------------------------------------------
  /**
   * わざ 6＋おまもり 6 の枠。o.select(kind, i, slot) → true ならえらべる（光る・押せる）、o.onPick(kind, i)。
   * o.kinds：描く種類（既定 両方）。o.size：枠の大きさ。戻り値＝高さ
   */
  drawSlots(ctx, x, y, w, o = {}) {
    const run = this.run, kinds = o.kinds || KINDS;
    const ready = new Set(R.readyEvolutions(run).map((e) => e.base));
    const labelW = o.labelW ?? 62;
    const gap = o.gap ?? 8;
    const size = o.size ?? Math.min(54, (w - labelW - gap * 5) / 6);
    const rowH = size + (o.rowGap ?? 14);
    const mx = input.mouse.x, my = input.mouse.y;
    let hover = null;
    kinds.forEach((kind, row) => {
      const yy = y + row * rowH;
      ctx.save();
      ctx.font = font(12.5, 900); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillStyle = kind === 'weapon' ? '#ffd9e6' : '#bfe3ff';
      ctx.fillText(KIND_LABEL[kind], x, yy + size / 2 - 7);
      ctx.font = font(10.5, 700); ctx.fillStyle = 'rgba(214,200,255,0.75)';
      ctx.fillText(`${run.slots[kind].length}/${R.SLOT_MAX}`, x, yy + size / 2 + 9);
      ctx.restore();
      for (let i = 0; i < R.SLOT_MAX; i++) {
        const sx = x + labelW + i * (size + gap), r = { x: sx, y: yy, w: size, h: size };
        const s = run.slots[kind][i];
        const can = !!(o.select && s !== undefined ? o.select(kind, i, s) : o.select && o.selectEmpty?.(kind, i));
        const hov = !this.touch && hit(r, mx, my);
        if (hov && s) hover = { kind, i, s, r };
        ctx.save();
        if (s) {
          const u = getUpgrade(s.evo || s.id);
          const evo = !!s.evo, rdy = ready.has(s.id);
          ctx.fillStyle = evo ? 'rgba(110,84,40,0.85)' : 'rgba(52,42,104,0.88)';
          rr(ctx, sx, yy, size, size, 12); ctx.fill();
          if (rdy) { ctx.shadowColor = C.gold; ctx.shadowBlur = 10 + 6 * Math.sin(this.t * 5); }
          ctx.strokeStyle = rdy ? C.gold : evo ? '#f2c26b' : can ? '#fff6d8' : 'rgba(214,200,255,0.5)';
          ctx.lineWidth = rdy || can ? 2.5 : 1.5; rr(ctx, sx, yy, size, size, 12); ctx.stroke();
          ctx.shadowBlur = 0;
          drawUpgradeIcon(ctx, u, sx + size / 2, yy + size / 2 - 3, size * 0.3, this.t);
          // Lv
          const base = getUpgrade(s.id), max = s.lv >= base.maxLevel;
          const lt = evo ? '★' : max ? 'MAX' : `Lv${s.lv}`;
          ctx.font = font(10, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const lw = ctx.measureText(lt).width + 10;
          ctx.fillStyle = evo || max ? 'rgba(150,110,40,0.95)' : 'rgba(70,56,130,0.95)';
          rr(ctx, sx + size / 2 - lw / 2, yy + size - 13, lw, 13, 6.5); ctx.fill();
          ctx.fillStyle = evo || max ? '#ffe9a8' : '#fbf7ff';
          ctx.fillText(lt, sx + size / 2, yy + size - 6);
          if (rdy) {
            ctx.font = font(10, 900);
            const tw = ctx.measureText('しんか').width + 10;
            ctx.fillStyle = C.gold; rr(ctx, sx + size / 2 - tw / 2, yy - 8, tw, 14, 7); ctx.fill();
            ctx.fillStyle = C.ink; ctx.fillText('しんか', sx + size / 2, yy - 1);
          }
          if (o.select && !can) { ctx.fillStyle = 'rgba(16,12,40,0.55)'; rr(ctx, sx, yy, size, size, 12); ctx.fill(); }
        } else {
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = can ? '#fff6d8' : 'rgba(214,200,255,0.3)'; ctx.lineWidth = can ? 2 : 1.2;
          rr(ctx, sx + 1, yy + 1, size - 2, size - 2, 12); ctx.stroke();
          ctx.setLineDash([]);
        }
        if (can) {
          ctx.strokeStyle = `rgba(255,246,216,${0.5 + 0.4 * Math.sin(this.t * 6)})`; ctx.lineWidth = 2;
          rr(ctx, sx - 3, yy - 3, size + 6, size + 6, 14); ctx.stroke();
          if (o.onPick) this.btn(r, () => o.onPick(kind, i), { pad: gap / 2 });
        } else if (!o.select && s) {
          // タップで説明（タッチでも中身が読めるように）
          const I = this.infoSlot;
          if (I && I.kind === kind && I.i === i) { I.r = r; I.s = s; }
          this.btn(r, () => { this.infoSlot = I && I.kind === kind && I.i === i ? null : { kind, i, r, s }; }, { pad: gap / 2 });
        }
        ctx.restore();
      }
    });
    this.hoverSlot = hover;
    return rowH * kinds.length - (o.rowGap ?? 14);
  }

  /** 進化のレシピ（持っているわざごと）。戻り値＝高さ */
  drawEvoHints(ctx, x, y, w, maxRows = 6, o = {}) {
    const run = this.run;
    const rows = [];
    for (const s of run.slots.weapon) {
      const evo = EVO_OF[s.id];
      if (!evo) continue;
      const base = getUpgrade(s.id), partner = getUpgrade(evo.partner);
      const hasP = !!R.slotOf(run, evo.partner);
      rows.push({ s, evo, base, partner, hasP, done: !!s.evo, ready: !s.evo && s.lv >= base.maxLevel && hasP });
    }
    ctx.save();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = font(12.5, 900); ctx.fillStyle = C.gold;
    ctx.fillText('しんかのレシピ', x, y + 9);
    ctx.font = font(11, 700); ctx.fillStyle = 'rgba(214,200,255,0.8)';
    ctx.fillText('わざを最大 ＋ 相方のおまもりを所持 → 報酬か休憩で しんか', x + 104, y + 9, w - 110);
    let yy = y + 26;
    const lh = o.lh ?? 22;
    if (!rows.length) {
      ctx.font = font(12.5, 700); ctx.fillStyle = 'rgba(236,228,255,0.7)';
      ctx.fillText('わざを手に入れると、ここに進化の条件が出るよ', x, yy + 6);
      yy += lh;
    }
    for (const r of rows.slice(0, maxRows)) {
      const fs = (o.fs ?? 12.5);
      ctx.font = font(fs, 800);
      let cx = x;
      const put = (text, col) => { ctx.fillStyle = col; ctx.fillText(text, cx, yy + 6); cx += ctx.measureText(text).width; };
      if (r.done) { put('★ ', C.gold); put(`『${r.evo.name}』`, '#ffe9a8'); put(' しんかずみ', 'rgba(255,233,168,0.7)'); }
      else {
        const lvOk = r.s.lv >= r.base.maxLevel;
        put(`『${r.base.name}』`, '#ffd9e6');
        put(` Lv${r.s.lv}/${r.base.maxLevel}`, lvOk ? '#a8f0c8' : '#ece4ff');
        put(' ＋ ', '#ece4ff');
        put(`『${r.partner.name}』`, '#bfe3ff');
        put(r.hasP ? ' ✓' : ' ×', r.hasP ? '#a8f0c8' : '#ff9fb4');
        put(' → ', '#ece4ff');
        put(`『${r.evo.name}』`, r.ready ? C.gold : '#e8dcff');
        if (r.ready) put('  しんかできる！', C.gold);
      }
      void w;
      yy += lh;
    }
    ctx.restore();
    return yy - y;
  }

  // ---- 強化のカード（報酬・お店） ------------------------------------------------------------
  /** u のカード。o: {status, cost, sold, hover, dim, sel} */
  drawPermCard(ctx, u, x, y, w, h, o = {}) {
    const run = this.run;
    const evo = u.rarity === 'evolution';
    const rar = RARITY[u.rarity] || RARITY.common;
    const s = R.slotOf(run, evo ? u.base : u.id);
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
    else if (o.status === 'full') { lvText = `あたらしい（${KIND_LABEL[kind]}の枠がいっぱい：入れかえ）`; lvCol = '#d0506e'; }
    else if (lv === 0) { lvText = '✦ あたらしい ✦'; lvCol = '#e27aa5'; }
    else { lvText = `Lv ${lv} → ${lv + 1}${lv + 1 >= u.maxLevel ? '（MAX）' : ''}`; lvCol = C.inkSoft; }
    ctx.fillStyle = lvCol;
    ctx.fillText(lvText, tx, y + pad + 54, tw);
    // 説明
    const top = y + pad + Math.max(R0 * 2 + 12, 70);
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

  /** カードに出す進化の手がかり */
  evoHintFor(u) {
    const run = this.run;
    if (u.rarity === 'evolution') return { text: `${getUpgrade(u.base).name} Lv${getUpgrade(u.base).maxLevel} ＋ ${getUpgrade(u.partner).name} がそろった`, ready: true };
    const evo = EVO_OF[u.id];
    if (evo) {
      const has = !!R.slotOf(run, evo.partner);
      return { text: `しんか：Lv${u.maxLevel} ＋『${getUpgrade(evo.partner).name}』${has ? '（所持 ✓）' : ''} →『${evo.name}』`, ready: has };
    }
    const list = EVO_PARTNER_OF[u.id];
    if (list?.length) {
      const e = list[0], owned = R.slotOf(run, e.base);
      return { text: `『${getUpgrade(e.base).name}』の しんかの相方${owned ? `（わざ Lv${owned.lv}/${getUpgrade(e.base).maxLevel}）` : ''} →『${e.name}』`, ready: !!owned };
    }
    return null;
  }

  /** カードを 3 枚ならべる位置（横長：横に / 縦長：縦に） */
  cardRects(n, top, bottom) {
    const W = this.W;
    if (this.portrait) {
      const gap = 12, cw = Math.min(W - 32, 560), x = (W - cw) / 2;
      const ch = Math.min(200, (bottom - top - gap * (n - 1)) / n);
      const total = ch * n + gap * (n - 1), y0 = top + Math.max(0, (bottom - top - total) / 2);
      return Array.from({ length: n }, (_, i) => ({ x, y: y0 + i * (ch + gap), w: cw, h: ch }));
    }
    const gap = 18, cw = Math.min(300, (W - 48 - gap * (n - 1)) / n), ch = Math.min(260, bottom - top);
    const total = cw * n + gap * (n - 1), x0 = (W - total) / 2, y0 = top + Math.max(0, (bottom - top - ch) * 0.35);
    return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (cw + gap), y: y0, w: cw, h: ch }));
  }

  /** 画面の下に所持枠のパネル。戻り値＝パネルの上端 */
  slotsPanelHeight() { return this.portrait ? 150 : 128; }
  drawSlotsPanel(ctx, o = {}) {
    const W = this.W, H = this.H, ph = this.slotsPanelHeight();
    const w = Math.min(W - 24, 640), x = (W - w) / 2, y = H - ph - 10;
    this.panel(ctx, x, y, w, ph, { fill: 'rgba(24,18,56,0.86)' });
    const size = this.portrait ? Math.min(50, (w - 24 - 62 - 40) / 6) : 44;
    const used = 62 + size * 6 + 8 * 5;
    this.drawSlots(ctx, x + (w - used) / 2, y + (ph - size * 2 - 14) / 2 + 4, w, { ...o, size });
    return y;
  }

  /** 枠の上にカーソルがあるとき：その強化の説明（PC のみ） */
  drawSlotTooltip(ctx) {
    let h = this.hoverSlot;
    if (!h && this.infoSlot?.r) {
      const I = this.infoSlot, cur = this.run?.slots[I.kind]?.[I.i];
      if (cur === I.s) h = I; else this.infoSlot = null;
    }
    if (!h) return;
    const s = h.s, u = getUpgrade(s.evo || s.id);
    ctx.save();
    ctx.font = font(13, 700);
    const text = typeof u.desc === 'function' ? u.desc(s.evo ? 0 : Math.max(0, s.lv - 1)) : '';
    const w = Math.min(360, this.W - 20);
    const lines = wrapText(ctx, text, w - 24);
    const hh = 34 + lines.length * 18;
    const x = clamp(h.r.x + h.r.w / 2 - w / 2, 10, this.W - w - 10), y = h.r.y - hh - 10;
    this.panel(ctx, x, y, w, hh, { fill: 'rgba(252,249,255,0.96)', line: 'rgba(185,162,238,0.9)', r: 12 });
    ctx.fillStyle = C.ink; ctx.font = font(14, 900); ctx.textBaseline = 'top';
    ctx.fillText(`${u.name}${s.evo ? '' : `  Lv${s.lv}`}`, x + 12, y + 9);
    ctx.font = font(13, 700); ctx.fillStyle = '#5a4a88';
    lines.forEach((ln, i) => ctx.fillText(ln, x + 12, y + 30 + i * 18));
    ctx.restore();
  }

  // ---- マップ -------------------------------------------------------------------------
  mapLayout() {
    const W = this.W, H = this.H, horiz = W > H * 1.05;
    const top = this.portrait ? 128 : 96, bottom = H - this.slotsPanelHeight() - 22;
    if (horiz) {
      const x0 = 70, x1 = W - 70, y0 = top + 26, y1 = bottom - 30;
      return { horiz, pos: (f, c) => ({ x: x0 + (x1 - x0) * (f / R.FLOORS), y: y0 + (y1 - y0) * (c / (R.LANES - 1)) }) };
    }
    const x0 = 64, x1 = W - 64, y0 = top + 40, y1 = bottom - 34;
    return { horiz, pos: (f, c) => ({ x: x0 + (x1 - x0) * (c / (R.LANES - 1)), y: y1 - (y1 - y0) * (f / R.FLOORS) }) };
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
    const L = this.mapLayout();
    const ch = R.choices(run);
    const chIds = new Set(ch.map((n) => n.id));
    const visited = new Set(run.path);
    const byId = new Map(run.map.map((n) => [n.id, n]));
    const P = new Map(run.map.map((n) => [n.id, this.nodePos(L, n)]));
    // 道
    ctx.save();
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
    ctx.restore();
    // マス
    const hov = !this.touch ? run.map.find((n) => chIds.has(n.id) && Math.hypot(P.get(n.id).x - input.mouse.x, P.get(n.id).y - input.mouse.y) < 32) : null;
    const focusN = hov || (this.sel !== null ? byId.get(this.sel) : null) || (this.ui.kbNav ? ch[this.kbSel % Math.max(1, ch.length)] : null);
    for (const n of run.map) {
      const p = P.get(n.id), can = chIds.has(n.id), done = visited.has(n.id);
      this.drawNode(ctx, n, p.x, p.y, { can, done, focus: focusN === n, past: !can && !done && n.f <= R.floorOf(run) });
      if (can) this.btn({ x: p.x - 30, y: p.y - 30, w: 60, h: 60 }, () => this.tapNode(n));
    }
    // ネムの居場所
    const here = run.at !== null ? P.get(run.at) : null;
    const fp = here || (L.horiz ? { x: L.pos(0, 0).x - 46, y: (L.pos(0, 0).y + L.pos(0, R.LANES - 1).y) / 2 } : { x: W / 2, y: L.pos(0, 0).y + 50 });
    const bob = Math.sin(this.t * 2) * 3;
    drawFaceIcon(ctx, fp.x + (here ? 22 : 0), fp.y - (here ? 26 : 0) + bob, 17, 'smile', this.t);

    // 見出し・ボタン
    const yTop = this.topBar(ctx, 'ゆめの地図');
    void yTop;
    const bR = this.pillAt(ctx, 'ビルド', W - 16, 14, { align: 'right', size: 15 });
    this.btn(bR, () => { this.buildOpen = !this.buildOpen; this.game.audio.play('select'); });
    const qLabel = this.confirmTitle > 0 ? 'ほんとうに？' : 'タイトルへ';
    const qR = this.pillAt(ctx, qLabel, bR.x - 10, 14, { align: 'right', size: 13, h: 40, padX: 28 });
    this.btn(qR, () => {
      if (this.confirmTitle > 0) { this.game.suspendToTitle(); return; }
      this.confirmTitle = 2.5;
    });
    // 選んでいるマスの説明
    const info = focusN;
    if (info) {
      const p = P.get(info.id);
      const T = R.NODE_TYPES[info.type];
      const text = NODE_DESC[info.type](info);
      ctx.save();
      ctx.font = font(13.5, 700);
      const w = Math.min(Math.max(ctx.measureText(text).width + 32, 200), W - 24);
      const lines = wrapText(ctx, text, w - 28);
      const goBtn = this.touch && this.sel === info.id;
      const hh = 38 + lines.length * 19 + (goBtn ? 52 : 0);
      let x = clamp(p.x - w / 2, 12, W - w - 12), y = p.y + 38;
      if (y + hh > H - this.slotsPanelHeight() - 16) y = p.y - 38 - hh;
      this.panel(ctx, x, y, w, hh, { fill: 'rgba(252,249,255,0.96)', line: T.color, lw: 2.5, r: 14 });
      ctx.fillStyle = C.ink; ctx.font = font(16, 900); ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      ctx.fillText(T.label === '？' ? '「？」' : T.label, x + 14, y + 10);
      ctx.font = font(13.5, 700); ctx.fillStyle = '#5a4a88';
      lines.forEach((ln, i) => ctx.fillText(ln, x + 14, y + 34 + i * 19));
      if (goBtn) {
        const r = { x: x + w / 2 - 80, y: y + hh - 48, w: 160, h: 40 };
        ctx.restore();
        this.pill(ctx, r, 'ここへ すすむ', { light: false, focus: true });
        this.btn(r, () => this.game.chooseNode(info.id), { pad: 8 });
      } else ctx.restore();
    }
    // 所持枠
    this.drawSlotsPanel(ctx);
    // ヒント
    ctx.save();
    ctx.font = font(12, 700); ctx.fillStyle = 'rgba(214,200,255,0.75)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const hint = this.touch ? 'つぎのマスを タップでえらんで、もう一度タップで すすむ' : 'つぎのマスを クリック（←→ と Enter でも）　B：ビルド';
    ctx.fillText(hint, W / 2, H - this.slotsPanelHeight() - 18);
    ctx.restore();
    this.drawSlotTooltip(ctx);
    if (this.buildOpen) this.drawBuildOverlay(ctx, () => { this.buildOpen = false; });
  }

  tapNode(n) {
    if (this.touch && this.sel !== n.id) { this.sel = n.id; this.game.audio.play('select'); return; }
    this.game.chooseNode(n.id);
  }
  onEmptyClick() { this.infoSlot = null; if (this.game.state === 'map' && !this.buildOpen) this.sel = null; }

  mapKeys(inp) {
    if (this.buildOpen) { if (inp.wasPressed('Escape', 'KeyB', 'Enter')) this.buildOpen = false; return; }
    if (inp.wasPressed('KeyB')) { this.buildOpen = true; return; }
    const ch = R.choices(this.run);
    if (!ch.length) return;
    if (inp.wasPressed('ArrowRight', 'ArrowDown', 'KeyD', 'KeyS')) { this.kbSel = (this.kbSel + 1) % ch.length; this.ui.kbNav = true; }
    if (inp.wasPressed('ArrowLeft', 'ArrowUp', 'KeyA', 'KeyW')) { this.kbSel = (this.kbSel + ch.length - 1) % ch.length; this.ui.kbNav = true; }
    if (inp.wasPressed('Enter', 'Space')) this.game.chooseNode(ch[this.kbSel % ch.length].id);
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

  // ---- ビルドの全体（マップの「ビルド」・ポーズ） ------------------------------------------------
  drawBuildOverlay(ctx, onClose) {
    const W = this.W, H = this.H;
    ctx.save(); ctx.fillStyle = 'rgba(12,9,32,0.82)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    this.hits = [];
    this.btn({ x: 0, y: 0, w: W, h: H }, onClose, { pad: 0 });
    const w = Math.min(W - 24, 680);
    const x = (W - w) / 2;
    const y = this.portrait ? 90 : Math.max(20, H * 0.08);
    this.drawBuildPanel(ctx, x, y, w);
    const r = this.pillAt(ctx, 'とじる', W / 2, H - 64, { align: 'center', size: 16 });
    this.btn(r, onClose);
  }
  /** 所持枠＋進化のレシピ。戻り値＝高さ */
  drawBuildPanel(ctx, x, y, w, o = {}) {
    const port = this.portrait;
    const size = port ? Math.min(50, (w - 40 - 62 - 40) / 6) : 50;
    const slotsH = size * 2 + 14;
    const evoRows = Math.max(1, this.run.slots.weapon.filter((s) => EVO_OF[s.id]).length);
    const lh = 22;
    const ph = 50 + slotsH + 22 + 26 + evoRows * lh + 16 + (o.extraH || 0);
    this.panel(ctx, x, y, w, ph, { fill: 'rgba(28,22,64,0.92)' });
    ctx.save();
    ctx.font = font(20, 900); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff6d8'; ctx.fillText(o.title || 'ネムのゆめ（ビルド）', x + 20, y + 26);
    ctx.font = font(12, 700); ctx.fillStyle = 'rgba(214,200,255,0.8)'; ctx.textAlign = 'right';
    ctx.fillText('一夜のあいだ ずっと残る強化', x + w - 20, y + 27);
    ctx.restore();
    const used = 62 + size * 6 + 8 * 5;
    this.drawSlots(ctx, x + (w - used) / 2, y + 52, w, { size });
    // 進化のレシピは長くなるので、縦長では字を少し小さく
    this.drawEvoHints(ctx, x + 20, y + 52 + slotsH + 18, w - 40, 6, { fs: port ? 11.5 : 12.5, lh });
    return ph;
  }

  // ---- 報酬 ----------------------------------------------------------------------------
  drawReward(ctx) {
    const g = this.game, run = this.run, P = run.pending, W = this.W, H = this.H, t = this.enterT;
    this.hits = [];
    if (!P || P.kind !== 'reward') return;
    const a = clamp(t / 0.3, 0, 1);
    ctx.save();
    ctx.fillStyle = `rgba(16,12,40,${0.78 * a})`; ctx.fillRect(0, 0, W, H);
    ctx.restore();
    // 見出し
    const port = this.portrait;
    const hy = port ? 40 : 34;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const hs = port ? 30 : 32;
    const hk = easeOutBack(t / 0.4);
    ctx.translate(W / 2, hy); ctx.scale(hk, hk);
    ctx.font = font(hs, 900);
    this.ui.logoText(ctx, P.title || 'ゆめのおくりもの', 0, 0, hs);
    ctx.restore();
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(14, 700); ctx.fillStyle = '#ece4ff';
    const sub = this.mode === 'replace' ? `入れかえる ${KIND_LABEL[this.flow.kind]}の枠を えらんでね（手放したものは もどらない）`
      : `一夜のあいだ ずっと残る強化を ひとつ えらんでね${P.total > 1 ? `（${P.round} / ${P.total}）` : ''}`;
    wrapText(ctx, sub, W - 40).forEach((ln, i) => ctx.fillText(ln, W / 2, hy + 34 + i * 18));
    ctx.restore();
    const offers = P.offers.map((id) => getUpgrade(id));
    const top = hy + (port ? 66 : 60), panelTop = H - this.slotsPanelHeight() - 10;
    const bottom = panelTop - 58;
    const rects = this.cardRects(offers.length, top, bottom);
    const m = input.mouse;
    offers.forEach((u, i) => {
      const r = rects[i];
      const k = easeOutBack((t - 0.1 - i * 0.07) / 0.4);
      if (k <= 0) return;
      const status = R.canTake(run, u);
      const hover = !this.touch && !this.mode && hit(r, m.x, m.y);
      const sel = this.mode && this.flow?.i === i;
      this.drawPermCard(ctx, u, r.x, r.y + (1 - clamp(k, 0, 1)) * 40, r.w, r.h, { status, hover, sel, dim: this.mode && !sel });
      if (!this.mode) this.btn(r, () => this.pickReward(i));
    });
    // スキップ / やめる
    const by = panelTop - 50;
    if (this.mode) {
      const r = this.pillAt(ctx, 'やめる', W / 2, by, { align: 'center', size: 15 });
      this.btn(r, () => { this.mode = null; this.flow = null; });
    } else {
      const r = this.pillAt(ctx, 'なにも とらない', W / 2, by, { align: 'center', size: 14, dim: true });
      this.btn(r, () => this.game.takeReward(-1));
    }
    if (this.mode === 'replace') {
      this.drawSlotsPanel(ctx, { select: (kind) => kind === this.flow.kind, onPick: (kind, idx) => { this.game.takeReward(this.flow.i, idx); this.mode = null; this.flow = null; } });
    } else this.drawSlotsPanel(ctx);
    this.drawSlotTooltip(ctx);
  }
  pickReward(i) {
    const run = this.run, u = getUpgrade(run.pending.offers[i]);
    if (R.canTake(run, u) === 'full') { this.mode = 'replace'; this.flow = { i, kind: kindOf(u) }; this.game.audio.play('select'); return; }
    this.game.takeReward(i);
  }
  rewardKeys(inp) {
    if (this.mode) { if (inp.wasPressed('Escape')) { this.mode = null; this.flow = null; } const k = this.numKey(inp); if (k >= 0 && k < this.run.slots[this.flow.kind].length) { this.game.takeReward(this.flow.i, k); this.mode = null; this.flow = null; } return; }
    const k = this.numKey(inp);
    if (k >= 0 && k < 3) this.pickReward(k);
    else if (inp.wasPressed('KeyS')) this.game.takeReward(-1);
  }

  // ---- お店 ----------------------------------------------------------------------------
  costText(o) {
    if (o.cost === 'give') return '代価：もっている強化を 1つ 手放す';
    if (o.cost === 'light') return `代価：星明かりの最大 -${R.SHOP_LIGHT_COST}`;
    const c = R.CURSES[o.curse];
    return `代価：つぎの2戦「${c?.name}」（${c?.desc}）`;
  }
  drawShop(ctx) {
    const run = this.run, node = R.nodeById(run, run.cur), W = this.W, H = this.H;
    this.ui.drawNightSky(ctx, 1, false);
    ctx.save(); ctx.fillStyle = 'rgba(11,10,31,0.45)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    this.hits = [];
    const yb = this.topBar(ctx, 'ゆめのおみせ');
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = font(14, 700); ctx.fillStyle = '#ece4ff';
    const sub = this.mode === 'give' ? '手放す強化を えらんでね' : this.mode === 'replace' ? `入れかえる ${KIND_LABEL[this.flow.kind]}の枠を えらんでね`
      : 'お金はいらないよ。かわりに、なにかと とりかえっこ。';
    ctx.fillText(sub, W / 2, yb + 10);
    ctx.restore();
    const offers = node?.shop || [];
    const panelTop = H - this.slotsPanelHeight() - 10;
    const rects = this.cardRects(offers.length, yb + 30, panelTop - 58);
    const m = input.mouse;
    offers.forEach((o, i) => {
      const u = getUpgrade(o.id), r = rects[i];
      const status = R.canTake(run, u);
      const hover = !this.touch && !this.mode && !o.sold && hit(r, m.x, m.y);
      const sel = this.mode && this.flow?.i === i;
      this.drawPermCard(ctx, u, r.x, r.y, r.w, r.h, { status, hover, sel, cost: this.costText(o), sold: o.sold, dim: this.mode && !sel });
      if (!this.mode && !o.sold && status !== 'max') this.btn(r, () => this.pickShop(i));
    });
    const by = panelTop - 50;
    if (this.mode) {
      const r = this.pillAt(ctx, 'やめる', W / 2, by, { align: 'center', size: 15 });
      this.btn(r, () => { this.mode = null; this.flow = null; });
    } else {
      const r = this.pillAt(ctx, 'お店をでる', W / 2, by, { align: 'center', size: 15 });
      this.btn(r, () => this.game.shopLeave());
    }
    const sel = this.mode === 'give' ? { select: () => true, onPick: (kind, idx) => this.shopGive(kind, idx) }
      : this.mode === 'replace' ? { select: (kind) => kind === this.flow.kind, onPick: (kind, idx) => this.shopFinish(idx) } : {};
    this.drawSlotsPanel(ctx, sel);
    this.drawSlotTooltip(ctx);
  }
  pickShop(i) {
    const run = this.run, node = R.nodeById(run, run.cur), o = node.shop[i], u = getUpgrade(o.id);
    this.flow = { i, kind: kindOf(u), give: null };
    this.game.audio.play('select');
    if (o.cost === 'give') { this.mode = 'give'; return; }
    if (R.canTake(run, u) === 'full') { this.mode = 'replace'; return; }
    this.shopFinish(-1);
  }
  shopGive(kind, idx) {
    const run = this.run, node = R.nodeById(run, run.cur), o = node.shop[this.flow.i], u = getUpgrade(o.id);
    this.flow.give = { kind, index: idx };
    // 手放したあとでも枠がいっぱい（ちがう種類を手放した）なら入れかえへ
    const full = !R.slotOf(run, u.id) && run.slots[kindOf(u)].length - (kind === kindOf(u) ? 1 : 0) >= R.SLOT_MAX;
    const giving = run.slots[kind][idx];
    if (giving && giving.id === u.id) { this.game.audio.play('noCharge'); return; }   // 買うものを手放すのはなし
    if (full) { this.mode = 'replace'; return; }
    this.shopFinish(-1);
  }
  shopFinish(replaceIdx) {
    const f = this.flow;
    this.mode = null; this.flow = null;
    // 手放す枠と入れかえ枠の番号のずれ：同じ種類を先に手放したら、後ろの番号は 1 つ詰まる
    this.game.shopBuy(f.i, f.give, replaceIdx);
  }
  shopKeys(inp) {
    if (this.mode) { if (inp.wasPressed('Escape')) { this.mode = null; this.flow = null; } return; }
    const k = this.numKey(inp);
    const node = R.nodeById(this.run, this.run.cur);
    if (k >= 0 && k < (node?.shop?.length || 0) && !node.shop[k].sold) this.pickShop(k);
    else if (inp.wasPressed('Escape', 'KeyQ')) this.game.shopLeave();
  }

  // ---- 休憩 ----------------------------------------------------------------------------
  drawRest(ctx) {
    const run = this.run, W = this.W, H = this.H, port = this.portrait;
    const pickOnly = run.pending?.kind === 'pickOwned';
    this.ui.drawNightSky(ctx, 1, false);
    ctx.save(); ctx.fillStyle = 'rgba(11,10,31,0.4)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    this.hits = [];
    // ネム（ねむそう）
    const ph = port ? H * 0.34 : H * 0.62;
    ctx.save();
    ctx.globalAlpha = 0.9;
    try { this.ui.drawPortraitAt(ctx, port ? W * 0.5 : W * 0.84, port ? H * 0.47 : H * 0.98, ph, pickOnly ? 'smile' : 'sleepy'); } catch { /* noop */ }
    ctx.restore();
    const yb = this.topBar(ctx, pickOnly ? 'かがみの扉' : 'ひとやすみ');
    const upgradable = (kind, i, s) => s && (s.lv < getUpgrade(s.id).maxLevel || R.readyEvolutions(run).some((e) => e.base === s.id));
    const any = KINDS.some((k) => run.slots[k].some((s, i) => upgradable(k, i, s)));
    if (this.mode === 'upgrade' || pickOnly) {
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = font(15, 800); ctx.fillStyle = '#fff6d8';
      const msg = !any ? '育てられる強化が まだないみたい' : pickOnly ? (run.pending.title || '強化を 1つ えらんでね') : '育てる強化を えらんでね（しんかの準備ができていれば しんか）';
      wrapText(ctx, msg, W - 40).forEach((ln, i) => ctx.fillText(ln, W / 2, H - this.slotsPanelHeight() - 70 + i * 20));
      ctx.restore();
      const r = this.pillAt(ctx, !any ? 'つづける' : pickOnly ? 'やめておく' : 'もどる', W / 2, H - this.slotsPanelHeight() - 52 + 20, { align: 'center', size: 14 });
      this.btn(r, () => { if (pickOnly || !any) { this.game.completeNode(); } else this.mode = null; });
      this.drawSlotsPanel(ctx, { select: upgradable, onPick: (kind, i) => { this.game.restUpgrade(kind, i); this.mode = null; } });
      this.drawSlotTooltip(ctx);
      return;
    }
    // 2 つの選択
    const opts = [
      { title: 'ぐっすり ねむる', desc: `星明かりを ${Math.round(R.maxLightOf(run) * 0.4)} 回復（最大の40%）`, icon: 'moon', color: '#bfe3ff', fn: () => this.game.restHeal() },
      { title: 'ゆめを あたためる', desc: any ? 'もっている強化を 1つ +1。しんかの準備ができていれば しんか！' : '（育てられる強化が まだない）', icon: 'sparkle', color: '#ffd98a', fn: () => { if (any) { this.mode = 'upgrade'; this.game.audio.play('select'); } }, dim: !any },
    ];
    const bw = port ? W - 40 : Math.min(360, W * 0.3), bh = port ? 110 : 150, gap = 18;
    const x0 = port ? 20 : Math.max(20, W * 0.36 - bw - gap / 2), y0 = port ? H * 0.5 : yb + 30;
    opts.forEach((o, i) => {
      const x = port ? x0 : x0 + i * (bw + gap), y = port ? y0 + i * (bh + gap) : y0;
      const r = { x, y, w: bw, h: bh };
      const hov = !this.touch && hit(r, input.mouse.x, input.mouse.y);
      ctx.save();
      if (o.dim) ctx.globalAlpha = 0.55;
      this.panel(ctx, x, y, bw, bh, { fill: hov ? 'rgba(70,56,140,0.95)' : 'rgba(40,32,90,0.92)', line: o.color, lw: hov ? 3 : 2, r: 20 });
      drawUpgradeIcon(ctx, { icon: o.icon, color: o.color, rarity: 'common' }, x + 40, y + bh / 2, 24, this.t);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.font = font(19, 900); ctx.fillStyle = '#fff6d8'; ctx.fillText(o.title, x + 78, y + 18);
      ctx.font = font(13.5, 700); ctx.fillStyle = '#ece4ff';
      wrapText(ctx, o.desc, bw - 96).slice(0, 4).forEach((ln, j) => ctx.fillText(ln, x + 78, y + 48 + j * 19));
      if (!this.touch) { ctx.font = font(12, 900); ctx.fillStyle = 'rgba(214,200,255,0.7)'; ctx.fillText(String(i + 1), x + bw - 22, y + 12); }
      ctx.restore();
      this.btn(r, o.fn);
    });
    this.drawSlotsPanel(ctx);
    this.drawSlotTooltip(ctx);
  }
  restKeys(inp) {
    const pickOnly = this.run.pending?.kind === 'pickOwned';
    if (this.mode === 'upgrade' || pickOnly) { if (inp.wasPressed('Escape') && !pickOnly) this.mode = null; return; }
    if (inp.wasPressed('Digit1', 'Numpad1')) this.game.restHeal();
    else if (inp.wasPressed('Digit2', 'Numpad2')) this.mode = 'upgrade';
  }

  // ---- 「？」イベント ----------------------------------------------------------------------
  drawEvent(ctx) {
    const run = this.run, node = R.nodeById(run, run.cur), W = this.W, H = this.H, port = this.portrait;
    const ev = R.eventById(node?.ev);
    this.ui.drawNightSky(ctx, 1, false);
    ctx.save(); ctx.fillStyle = 'rgba(11,10,31,0.45)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    this.hits = [];
    const yb = this.topBar(ctx, '「？」');
    const w = Math.min(W - 32, 620), x = (W - w) / 2;
    const k = easeOutCubic(this.enterT / 0.4);
    let y = yb + (port ? 40 : 16) + (1 - k) * 20;
    ctx.save();
    ctx.globalAlpha = k;
    // 場面のしるし
    const R0 = port ? 42 : 34;
    drawUpgradeIcon(ctx, { icon: ev.icon, color: '#e2d4ff', rarity: 'common' }, W / 2, y + R0, R0, this.t);
    for (let i = 0; i < 5; i++) sparkle(ctx, W / 2 + Math.cos(this.t * 0.7 + i * 1.3) * (R0 + 26), y + R0 + Math.sin(this.t * 0.9 + i * 1.7) * (R0 * 0.6), 4 + (i % 2) * 2, '#fff6d8', 0.4 + 0.5 * Math.sin(this.t * 3 + i));
    y += R0 * 2 + 16;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(port ? 26 : 28, 900);
    this.ui.logoText(ctx, ev.title, W / 2, y + 10, port ? 26 : 28);
    y += 40;
    ctx.font = font(16, 700); ctx.fillStyle = '#ece4ff';
    const lines = wrapText(ctx, ev.text, w - 40);
    lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + i * 26));
    y += lines.length * 26 + 18;
    ctx.restore();
    const res = this.ui.eventResult;
    if (res) {
      ctx.save();
      ctx.font = font(15, 800);
      const rl = wrapText(ctx, res, w - 48);
      const hh = rl.length * 24 + 28;
      this.panel(ctx, x, y, w, hh, { fill: 'rgba(252,249,255,0.95)', line: C.gold, lw: 2.5 });
      ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      rl.forEach((ln, i) => ctx.fillText(ln, W / 2, y + 26 + i * 24));
      ctx.restore();
      const r = this.pillAt(ctx, 'つづける', W / 2, y + hh + 18, { align: 'center', size: 16, h: 44 });
      this.btn(r, () => this.game.eventContinue());
    } else {
      ev.choices.forEach((c, i) => {
        const bh = 66, r = { x, y: y + i * (bh + 12), w, h: bh };
        const hov = !this.touch && hit(r, input.mouse.x, input.mouse.y);
        this.panel(ctx, r.x, r.y, r.w, r.h, { fill: hov ? 'rgba(70,56,140,0.96)' : 'rgba(40,32,90,0.92)', line: hov ? C.gold : 'rgba(214,200,255,0.55)', lw: hov ? 2.5 : 1.5, r: 16 });
        ctx.save();
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        const lx = r.x + (this.touch ? 18 : 44);
        if (!this.touch) { ctx.font = font(14, 900); ctx.fillStyle = '#b9a2ee'; ctx.fillText(String(i + 1), r.x + 18, r.y + bh / 2); }
        ctx.font = font(17, 900); ctx.fillStyle = '#fff6d8'; ctx.fillText(c.label, lx, r.y + 22);
        ctx.font = font(13, 700); ctx.fillStyle = '#d9ccff'; ctx.fillText(c.desc, lx, r.y + 46, r.w - (lx - r.x) - 14);
        ctx.restore();
        this.btn(r, () => this.game.eventChoose(i));
      });
    }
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
