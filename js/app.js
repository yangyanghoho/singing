/* ============================================================
   开嗓 · 界面与交互
   ============================================================ */
const APP_VERSION = "1.1.0";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const main = $("#main");
const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ICON = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>',
};
const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/* ============ 本地数据 ============ */
const KEY = "kaisang.v1";
const DEFAULTS = () => ({
  settings: { theme: "system", voice: "m", refVol: 0.7, metro: false },
  read: [],
  fav: [],
  log: {},
  range: null,
  ranges: [],
  breath: 0,
  songs: [],
  exLast: {},
});
const store = (() => {
  const d = DEFAULTS();
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && typeof s === "object") {
      Object.keys(d).forEach((k) => {
        if (s[k] !== undefined && s[k] !== null) d[k] = k === "settings" ? { ...d.settings, ...s[k] } : s[k];
      });
    }
  } catch {}
  return d;
})();
const writeStore = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {}
};
// 多设备同步：声明每个字段怎么合并
const SYNC = createDocAdapter({
  store,
  metaKey: "kaisang.syncmeta",
  deviceKey: "kaisang.device",
  fields: {
    read: "set",
    fav: "set",
    log: "counter",                                // 每日练习秒数：按设备分开记，显示时相加
    range: "value",                                // 当前音域：最新一次为准
    ranges: { type: "list", sortBy: "d", max: 20 },
    breath: "max",                                 // 气息最好成绩：取最大
    songs: { type: "list", max: 200 },
    exLast: "map",                                 // 每条练声上次用的起音和速度
  },
  settings: ["voice"],                             // 主题、参考音音量、节拍器跟着设备走
  write: writeStore,
});
const save = () => {
  const changed = SYNC.track();
  writeStore();
  if (changed) dispatchEvent(new Event("kaisang:changed"));
};
const Sync = createSync({
  app: "kaisang",
  file: "kaisang.json",
  accountKey: "kaisang.sync",
  changeEvent: "kaisang:changed",
  ...SYNC.adapter,
});
Synth.vol = store.settings.refVol;

function logSeconds(sec) {
  if (sec < 3) return;
  const k = todayKey();
  store.log[k] = (store.log[k] || 0) + Math.round(sec);
  save();
}
function streakDays() {
  let n = 0;
  const d = new Date();
  for (;;) {
    const k = todayKey(d);
    if ((store.log[k] || 0) >= 60) n++;
    else if (n > 0 || k !== todayKey()) break;
    else break;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
const minutesOf = (sec) => Math.round((sec || 0) / 60);

/* ============ 主题 ============ */
const mq = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const t = store.settings.theme === "system" ? (mq.matches ? "dark" : "light") : store.settings.theme;
  document.documentElement.dataset.theme = t;
  $('meta[name="theme-color"]').content = t === "dark" ? "#0e0c18" : "#f6f4ff";
}
mq.addEventListener?.("change", () => store.settings.theme === "system" && applyTheme());
$("#themeBtn").addEventListener("click", () => {
  store.settings.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  save();
  applyTheme();
  if (route.name === "me") renderMe();
});
applyTheme();

let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}

/* ============ 路由 ============ */
const route = { name: "home", arg: "", arg2: "" };
let cleanup = null;
const go = (hash) => (location.hash = hash);
function onRoute() {
  cleanup?.();
  cleanup = null;
  const [name, arg = "", arg2 = ""] = location.hash.slice(1).split("/");
  const prev = { ...route };
  route.name = name || "home";
  route.arg = decodeURIComponent(arg);
  route.arg2 = decodeURIComponent(arg2);
  const tabOf = { home: "home", routine: "home", learn: "learn", topic: "learn", card: "learn", train: "train", ex: "train", tools: "tools", tool: "tools", me: "me" };
  $$(".tab").forEach((t) => (t.dataset.view === (tabOf[route.name] || "home") ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
  const R = { home: renderHome, routine: renderRoutine, learn: renderLearn, topic: renderTopic, card: renderCard, train: renderTrain, ex: renderEx, tools: renderTools, tool: renderTool, me: renderMe };
  (R[route.name] || renderHome)(prev);
  if (!(route.name === "card" && prev.name === "card")) window.scrollTo({ top: 0 });
}
$$(".tab").forEach((t) => t.addEventListener("click", () => go(t.dataset.view)));
addEventListener("hashchange", onRoute);

/* ============ 通用片段 ============ */
const backBtn = (hash, text) => `<a class="back" href="#${hash}">${ICON.back}${h(text)}</a>`;
const rootFor = (ex) => {
  const saved = store.exLast[ex.id]?.root;
  if (saved) return saved;
  return ex.root ? (store.settings.voice === "f" ? ex.root.f : ex.root.m) : 60;
};
const bpmFor = (ex) => store.exLast[ex.id]?.bpm || ex.bpm || 90;

/* ============ 首页 ============ */
function dailyCard() {
  const d = new Date();
  const n = d.getFullYear() * 400 + d.getMonth() * 31 + d.getDate();
  return CARDS[(n * 7919) % CARDS.length];
}
function renderHome() {
  const d = new Date(),
    hr = d.getHours();
  const hi = hr < 5 ? "夜深了，今天就别练了" : hr < 11 ? "早上好，先开个嗓" : hr < 14 ? "中午好，来练十五分钟" : hr < 18 ? "下午好，嗓子正是好用的时候" : hr < 22 ? "晚上好，轻轻练一会儿" : "太晚了，小声点练";
  const c = dailyCard(),
    tp = TOPIC_MAP.get(c.g);
  const todaySec = store.log[todayKey()] || 0;
  const st = streakDays();
  const rg = store.range;
  main.innerHTML = `
  <section class="view">
    <div class="hello">
      <div class="date">${d.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" })}</div>
      <h1>${hi}</h1>
    </div>

    <a class="hero" href="#routine">
      <div class="hero-bg"></div>
      <div class="hero-tx">
        <span class="lbl">每日训练 · 约 15 分钟</span>
        <b>气泡音 → 唇颤 → 哼鸣 → 五度 → 长音 → 唱一段</b>
        <span class="go">开始今天的练习 →</span>
      </div>
      <div class="hero-ring"><span>${minutesOf(todaySec)}</span><small>今日分钟</small></div>
    </a>

    <div class="stat3">
      <div class="st"><b>${minutesOf(todaySec)}</b><span>今日分钟</span></div>
      <div class="st"><b>${st}</b><span>连续天数</span></div>
      <div class="st"><b>${rg ? `${noteName(rg.low)}–${noteName(rg.high)}` : "--"}</b><span>我的音域</span></div>
    </div>

    <h2 class="sec-title">马上开练</h2>
    <div class="quick">
      ${[
        ["tool/tuner", "🎯", "调音器", "实时看音准"],
        ["tool/range", "📏", "音域测试", "测最低最高音"],
        ["tool/metro", "🥁", "节拍器", "带击拍测速"],
        ["train", "🎼", "练声", "14 条练习"],
        ["tool/key", "🔑", "选调助手", "该升降几度"],
        ["tool/breath", "⏱️", "气息计时", "能撑多少秒"],
      ]
        .map(([hash, e, n, s]) => `<a class="qtile" href="#${hash}"><span class="e">${e}</span><b>${n}</b><span>${s}</span></a>`)
        .join("")}
    </div>

    <h2 class="sec-title">今日一课 <small>${h(tp.name)}</small></h2>
    <a class="panel daily" href="#card/${c.id}" style="--c:${tp.color}">
      <span class="emo">${tp.emoji}</span>
      <div class="info"><b>${h(c.t)}</b><span>${h(c.s)}</span><em>${h(c.key)}</em></div>
    </a>

    <p class="foot-note">所有记录只存在这台设备的浏览器里，不上传、不需要登录。</p>
  </section>`;
}

/* ============ 每日训练 ============ */
function renderRoutine() {
  const total = ROUTINE.reduce((a, b) => a + b.secs, 0);
  main.innerHTML = `
  <section class="view">
    ${backBtn("home", "首页")}
    <div class="page-head">
      <h1>每日训练</h1>
      <p>共 ${Math.round(total / 60)} 分钟，按顺序走一遍。每一步点「开始」会跳到对应练习，练完回来继续。</p>
    </div>
    <ol class="routine">
      ${ROUTINE.map((s, i) => {
        const ex = EX_MAP.get(s.ex);
        const done = (store.log[todayKey()] || 0) > 0;
        return `<li>
          <span class="n">${i + 1}</span>
          <div class="tx"><b>${ex ? ex.emoji + " " + h(ex.name) : "🎤 唱一段歌"}</b><span>${h(s.note)} · ${Math.round(s.secs / 60 * 10) / 10} 分钟</span></div>
          ${ex ? `<a class="btn primary sm" href="#ex/${ex.id}/r${i}">开始</a>` : `<span class="btn ghost sm" aria-disabled="true">自己来</span>`}
        </li>`;
      }).join("")}
    </ol>
    <div class="panel tipbox">
      <b>为什么是这个顺序</b>
      <p>先用气泡音和唇颤让声带在不受力的状态下活动开，再用哼鸣找共鸣位置，然后才用音阶去碰音域的边缘，最后练控制。顺序颠倒（比如一上来就唱高音）是最容易伤嗓的练法。</p>
      <p>最后三分钟一定要唱真正的歌。只练声不唱歌，等于只举铁不打球。</p>
    </div>
  </section>`;
}

/* ============ 知识 ============ */
function renderLearn() {
  main.innerHTML = `
  <section class="view">
    <div class="page-head"><h1>声乐知识</h1><p>${CARDS.length} 张卡片，10 个专题。按顺序看，或者挑感兴趣的。</p></div>
    <div class="topics">
      ${TOPICS.map((t) => {
        const cs = CARDS.filter((c) => c.g === t.id);
        const done = cs.filter((c) => store.read.includes(c.id)).length;
        return `<a class="topic" href="#topic/${t.id}" style="--c:${t.color}">
          <span class="emo">${t.emoji}</span>
          <b>${h(t.name)}</b><span>${h(t.desc)}</span>
          <div class="prog"><i style="width:${(done / cs.length) * 100}%"></i></div>
          <small>${done}/${cs.length}</small>
        </a>`;
      }).join("")}
    </div>
    ${store.fav.length ? `<h2 class="sec-title">我收藏的</h2><div class="clist">${store.fav.map((id) => CARDS.find((c) => c.id === id)).filter(Boolean).map(cardItem).join("")}</div>` : ""}
  </section>`;
}
function cardItem(c) {
  const tp = TOPIC_MAP.get(c.g);
  return `<a class="citem" href="#card/${c.id}" style="--c:${tp.color}">
    <span class="emo">${tp.emoji}</span>
    <div class="tx"><b>${h(c.t)}</b><span>${h(c.s)}</span>${store.read.includes(c.id) ? '<i class="read">已读</i>' : ""}</div>
  </a>`;
}
function renderTopic() {
  const tp = TOPIC_MAP.get(route.arg);
  if (!tp) return go("learn");
  const cs = CARDS.filter((c) => c.g === tp.id);
  main.innerHTML = `
  <section class="view" style="--c:${tp.color}">
    ${backBtn("learn", "知识")}
    <div class="topic-head"><span class="emo">${tp.emoji}</span><div><h1>${h(tp.name)}</h1><p>${h(tp.desc)} · ${cs.length} 张</p></div></div>
    <div class="clist">${cs.map(cardItem).join("")}</div>
  </section>`;
}
function bodyHtml(items) {
  return items
    .map((it) => {
      if (typeof it === "string") return `<p>${h(it)}</p>`;
      if (it.h) return `<h3>${h(it.h)}</h3>`;
      if (it.ul) return `<ul>${it.ul.map((x) => `<li>${h(x)}</li>`).join("")}</ul>`;
      if (it.ol) return `<ol>${it.ol.map((x) => `<li>${h(x)}</li>`).join("")}</ol>`;
      return "";
    })
    .join("");
}
function renderCard(prev) {
  const i = CARDS.findIndex((c) => c.id === route.arg);
  if (i < 0) return go("learn");
  const c = CARDS[i],
    tp = TOPIC_MAP.get(c.g);
  if (!store.read.includes(c.id)) {
    store.read.push(c.id);
    save();
  }
  const fav = store.fav.includes(c.id);
  const dir = prev.name === "card" ? (CARDS.findIndex((x) => x.id === prev.arg) < i ? "slide-l" : "slide-r") : "";
  main.innerHTML = `
  <section class="view card-view ${dir}" style="--c:${tp.color}">
    ${backBtn("topic/" + tp.id, tp.name)}
    <article class="panel card">
      <div class="chead"><span class="tag">${tp.emoji} ${h(tp.name)}</span>
        <button class="fav" id="favBtn" aria-pressed="${fav}" aria-label="收藏">${ICON.heart}</button></div>
      <h1>${h(c.t)}</h1><p class="sub">${h(c.s)}</p>
      <div class="body">${bodyHtml(c.body)}</div>
      ${c.try ? `<div class="try"><b>试一试</b><p>${h(c.try)}</p></div>` : ""}
      ${c.key ? `<p class="key">${h(c.key)}</p>` : ""}
    </article>
    <div class="pager">
      <a class="btn ghost sm ${i === 0 ? "off" : ""}" href="#card/${CARDS[Math.max(0, i - 1)].id}">上一张</a>
      <span class="n">${i + 1} / ${CARDS.length}</span>
      <a class="btn ghost sm ${i === CARDS.length - 1 ? "off" : ""}" href="#card/${CARDS[Math.min(CARDS.length - 1, i + 1)].id}">下一张</a>
    </div>
    <p class="swipe-hint">左右滑动可以翻页</p>
  </section>`;
  $("#favBtn").addEventListener("click", (e) => {
    const b = e.currentTarget;
    const on = !store.fav.includes(c.id);
    if (on) store.fav.unshift(c.id);
    else store.fav = store.fav.filter((x) => x !== c.id);
    save();
    b.setAttribute("aria-pressed", on);
    toast(on ? "已收藏" : "已取消收藏");
  });
  // 滑动翻页
  const v = $(".card-view");
  let sx = 0,
    sy = 0;
  v.addEventListener("touchstart", (e) => ((sx = e.touches[0].clientX), (sy = e.touches[0].clientY)), { passive: true });
  v.addEventListener("touchend", (e) => {
    const dx = e.changedTouches[0].clientX - sx,
      dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      if (dx < 0 && i < CARDS.length - 1) go("card/" + CARDS[i + 1].id);
      if (dx > 0 && i > 0) go("card/" + CARDS[i - 1].id);
    }
  });
  const onKey = (e) => {
    if (e.key === "ArrowRight" && i < CARDS.length - 1) go("card/" + CARDS[i + 1].id);
    if (e.key === "ArrowLeft" && i > 0) go("card/" + CARDS[i - 1].id);
  };
  addEventListener("keydown", onKey);
  cleanup = () => removeEventListener("keydown", onKey);
}

/* ============ 练声列表 ============ */
function renderTrain() {
  main.innerHTML = `
  <section class="view">
    <div class="page-head"><h1>练声</h1><p>每条都有钢琴参考音和音准轨迹。打开麦克风就能看到自己唱的音准不准。</p></div>
    <div class="seg voicesel" role="group" aria-label="声部">
      <button data-v="m" aria-pressed="${store.settings.voice === "m"}">男声起音</button>
      <button data-v="f" aria-pressed="${store.settings.voice === "f"}">女声起音</button>
    </div>
    ${EX_CATS.map((cat) => {
      const list = EXERCISES.filter((e) => e.cat === cat);
      if (!list.length) return "";
      return `<h2 class="sec-title">${cat}</h2><div class="exlist">
        ${list
          .map(
            (e) => `<a class="extile" href="#ex/${e.id}">
          <span class="emo">${e.emoji}</span>
          <div class="tx"><b>${h(e.name)}</b><span>${h(e.desc)}</span><i>${h(e.goal)}</i></div>
        </a>`
          )
          .join("")}
      </div>`;
    }).join("")}
  </section>`;
  $$(".voicesel button").forEach((b) =>
    b.addEventListener("click", () => {
      store.settings.voice = b.dataset.v;
      store.exLast = {};
      save();
      renderTrain();
      toast(b.dataset.v === "m" ? "已切换到男声起音" : "已切换到女声起音");
    })
  );
}

/* ============ 练声播放器 ============ */
function buildSchedule(ex, root, bpm) {
  const spb = 60 / bpm;
  const segs = [],
    audio = [];
  let t = 0;
  if (ex.type === "scale") {
    const roots = [];
    for (let i = 0; i <= ex.steps; i++) roots.push(root + i);
    for (let i = ex.steps - 1; i >= 0; i--) roots.push(root + i);
    roots.forEach((r) => {
      ex.pattern.forEach((off) => {
        const m = r + off;
        segs.push({ t0: t, t1: t + spb * (ex.staccato ? 0.45 : 0.95), m0: m, m1: m });
        audio.push({ kind: "note", t, dur: spb * (ex.staccato ? 0.35 : 0.9), m });
        t += spb;
      });
      t += spb * (ex.rest || 2);
    });
  } else if (ex.type === "sustain") {
    const rounds = 4;
    const beats = ex.beats || 8;
    for (let i = 0; i < rounds; i++) {
      segs.push({ t0: t, t1: t + spb * beats, m0: root, m1: root, hold: true });
      audio.push({ kind: "drone", t, dur: spb * beats, m: root });
      t += spb * (beats + 4);
    }
  } else if (ex.type === "glide") {
    const span = ex.span || 12,
      half = (ex.secs || 4) / 2;
    for (let i = 0; i < (ex.rounds || 8); i++) {
      segs.push({ t0: t, t1: t + half, m0: root, m1: root + span });
      audio.push({ kind: "glide", t, dur: half, m: root, m2: root + span });
      segs.push({ t0: t + half, t1: t + half * 2, m0: root + span, m1: root });
      audio.push({ kind: "glide", t: t + half, dur: half, m: root + span, m2: root });
      t += half * 2 + 1.2;
    }
  } else {
    t = ex.dur || 120;
  }
  return { segs, audio, total: t, spb, bpm };
}

const Player = {
  running: false,
  ex: null,
  sched: null,
  t0: 0,
  idx: 0,
  raf: 0,
  sch: 0,
  sec: 0,
  secTimer: 0,
  hist: [],
  stops: [],
  ui: null,
  frame: 0,

  start(ex, sched, ui) {
    this.stop(true);
    const ctx = Synth.ensure();
    if (!ctx) return toast("浏览器不支持 Web Audio");
    this.ex = ex;
    this.sched = sched;
    this.ui = ui;
    this.idx = 0;
    this.hist = [];
    this.sec = 0;
    this.running = true;
    this.t0 = ctx.currentTime + 0.35;
    if (store.settings.metro) Metro.start(sched.bpm || ex.bpm || 90, ex.type === "free" ? 4 : (ex.pattern ? ex.pattern.length : 4));
    this.sch = setInterval(() => this.schedule(), 40);
    this.secTimer = setInterval(() => (this.sec += 1), 1000);
    const draw = () => {
      if (!this.running) return;
      this.frame++;
      this.tickUI();
      this.raf = requestAnimationFrame(draw);
    };
    this.raf = requestAnimationFrame(draw);
    ui.onState?.(true);
  },
  schedule() {
    if (!this.running) return;
    const ctx = Synth.ctx;
    const look = ctx.currentTime + 0.3;
    const a = this.sched.audio;
    while (this.idx < a.length && this.t0 + a[this.idx].t < look) {
      const ev = a[this.idx++];
      const at = this.t0 + ev.t;
      if (ev.kind === "note") Synth.note(ev.m, at, ev.dur, 0.3);
      else if (ev.kind === "drone") {
        const stop = Synth.drone(ev.m, 0.14);
        this.stops.push(stop);
        setTimeout(stop, Math.max(0, (at - ctx.currentTime + ev.dur) * 1000));
      } else if (ev.kind === "glide") {
        const delay = Math.max(0, (at - ctx.currentTime) * 1000);
        setTimeout(() => {
          if (this.running) this.stops.push(Synth.glide(ev.m, ev.m2, ev.dur, 0.16));
        }, delay);
      }
    }
    const el = Synth.ctx.currentTime - this.t0;
    if (el > this.sched.total + 0.6) this.finish();
  },
  targetAt(t) {
    const s = this.sched.segs.find((x) => t >= x.t0 && t <= x.t1);
    if (!s) return null;
    const k = s.t1 === s.t0 ? 0 : (t - s.t0) / (s.t1 - s.t0);
    return s.m0 + (s.m1 - s.m0) * k;
  },
  tickUI() {
    const el = Synth.ctx.currentTime - this.t0;
    const tgt = el >= 0 ? this.targetAt(el) : null;
    let det = null;
    if (Mic.on && this.frame % 2 === 0) {
      const r = Mic.read();
      if (r.midi) {
        det = r.midi;
        if (el >= 0) this.hist.push({ t: el, m: r.midi });
        if (this.hist.length > 900) this.hist.shift();
      }
      this.ui.onPitch?.(r, tgt);
    }
    this.ui.onTick?.(el, tgt, this.hist);
  },
  finish() {
    const ex = this.ex;
    this.stop();
    toast("这组练完了，休息一下");
    this.ui?.onDone?.();
    void ex;
  },
  stop(silent) {
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.sch) clearInterval(this.sch);
    if (this.secTimer) clearInterval(this.secTimer);
    this.raf = this.sch = this.secTimer = 0;
    this.stops.forEach((f) => {
      try {
        f();
      } catch {}
    });
    this.stops = [];
    Metro.stop();
    if (this.running) logSeconds(this.sec);
    this.running = false;
    if (!silent) this.ui?.onState?.(false);
  },
};

function renderEx() {
  const ex = EX_MAP.get(route.arg);
  if (!ex) return go("train");
  const rIdx = route.arg2.startsWith("r") ? parseInt(route.arg2.slice(1), 10) : -1;
  let root = rootFor(ex),
    bpm = bpmFor(ex);
  const pitched = ex.type !== "free";

  main.innerHTML = `
  <section class="view ex-view">
    ${backBtn(rIdx >= 0 ? "routine" : "train", rIdx >= 0 ? "每日训练" : "练声")}
    ${rIdx >= 0 ? `<div class="rbar">每日训练 第 ${rIdx + 1} / ${ROUTINE.length} 步 · 建议 ${Math.round(ROUTINE[rIdx].secs / 60 * 10) / 10} 分钟</div>` : ""}
    <div class="ex-head"><span class="emo">${ex.emoji}</span><div><h1>${h(ex.name)}</h1><p>${h(ex.desc)}</p></div></div>
    <div class="panel goal"><b>练什么</b><p>${h(ex.goal)}</p></div>

    <div class="panel stage">
      ${pitched ? `<canvas id="trace" class="trace" aria-label="音准轨迹"></canvas>` : `<div class="freebox"><div class="bigtime" id="bigTime">${Math.floor((ex.dur || 120) / 60)}:${String((ex.dur || 120) % 60).padStart(2, "0")}</div><div class="hint" id="freeHint">按下面的开始，跟着提示做</div></div>`}
      <div class="readout">
        <div class="ro tgt"><small>目标音</small><b id="roTgt">--</b><i id="roSyl">${h(ex.syllable || "")}</i></div>
        <div class="ro det"><small>你唱的</small><b id="roDet">--</b><i id="roHz">等待麦克风</i></div>
      </div>
      <div class="centsbar" id="centsWrap"><div class="scale"><span>-50</span><span>准</span><span>+50</span></div>
        <div class="bar"><i class="zone"></i><i class="needle" id="needle"></i></div>
        <div class="cmsg" id="cmsg">打开麦克风后这里会显示你偏高还是偏低</div>
      </div>
    </div>

    <div class="ctrl">
      <button class="btn primary big" id="playBtn">${ICON.play}<span>开始</span></button>
      <button class="btn ghost big" id="micBtn">${ICON.mic}<span>${Mic.on ? "关闭麦克风" : "打开麦克风"}</span></button>
    </div>

    <div class="panel opts">
      ${ex.root ? `<div class="opt"><span class="lbl">起始音<small>${ex.type === "scale" ? "音型最低音" : "练习音高"}</small></span>
        <div class="stepper"><button data-act="root-">${ICON.minus}</button><b id="rootVal">${noteName(root)}</b><button data-act="root+">${ICON.plus}</button></div>
        <button class="btn ghost sm" id="hearBtn">听一下</button></div>` : ""}
      ${ex.type === "scale" || ex.type === "free" ? `<div class="opt"><span class="lbl">速度<small>BPM</small></span>
        <div class="stepper"><button data-act="bpm-">${ICON.minus}</button><b id="bpmVal">${bpm}</b><button data-act="bpm+">${ICON.plus}</button></div></div>` : ""}
      <div class="opt"><span class="lbl">参考音音量</span>
        <div class="range"><input type="range" id="volR" min="0" max="100" value="${Math.round(store.settings.refVol * 100)}" /><b id="volV">${Math.round(store.settings.refVol * 100)}</b></div></div>
      <div class="opt"><span class="lbl">节拍器<small>跟练习一起响</small></span>
        <button class="switch" id="metroBtn" role="switch" aria-checked="${store.settings.metro}"><i></i></button></div>
    </div>

    <h2 class="sec-title">要点</h2>
    <div class="panel"><ul class="tips">${ex.tips.map((t) => `<li>${h(t)}</li>`).join("")}</ul></div>
    ${ex.how ? `<h2 class="sec-title">怎么做</h2><div class="panel"><ol class="tips num">${ex.how.map((t) => `<li>${h(t)}</li>`).join("")}</ol></div>` : ""}
    ${ex.twisters ? `<h2 class="sec-title">绕口令</h2><div class="panel"><ul class="tips">${ex.twisters.map((t) => `<li>${h(t)}</li>`).join("")}</ul></div>` : ""}
    ${rIdx >= 0 && rIdx < ROUTINE.length - 1 ? `<div class="nextstep"><a class="btn primary" href="#ex/${ROUTINE[rIdx + 1].ex}/r${rIdx + 1}">下一步：${h(EX_MAP.get(ROUTINE[rIdx + 1].ex)?.name || "唱一段")} →</a></div>` : ""}
  </section>`;

  const cv = $("#trace"),
    playBtn = $("#playBtn"),
    micBtn = $("#micBtn");
  const roTgt = $("#roTgt"),
    roDet = $("#roDet"),
    roHz = $("#roHz"),
    needle = $("#needle"),
    cmsg = $("#cmsg"),
    bigTime = $("#bigTime"),
    freeHint = $("#freeHint");

  const persist = () => {
    store.exLast[ex.id] = { root, bpm };
    save();
  };
  const ui = {
    onState(on) {
      playBtn.classList.toggle("on", on);
      playBtn.innerHTML = (on ? ICON.stop : ICON.play) + `<span>${on ? "停止" : "开始"}</span>`;
    },
    onTick(el, tgt) {
      if (bigTime) {
        const left = Math.max(0, Math.ceil((ex.dur || 120) - Math.max(0, el)));
        bigTime.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
        if (freeHint && ex.how) freeHint.textContent = ex.how[Math.min(ex.how.length - 1, Math.floor(Math.max(0, el) / ((ex.dur || 120) / ex.how.length)))];
      }
      if (roTgt) roTgt.textContent = tgt == null ? "--" : noteName(tgt);
      if ($("#roSyl") && ex.shape === "vowel" && tgt != null) {
        const seg = Player.sched.segs.find((x) => el >= x.t0 && el <= x.t1);
        if (seg) {
          const vs = ["啊", "诶", "咦", "哦", "呜"];
          const k = clamp(Math.floor(((el - seg.t0) / (seg.t1 - seg.t0)) * 5), 0, 4);
          $("#roSyl").textContent = vs[k];
        }
      }
      if (cv) drawTrace(cv, Player.sched, el, Player.hist, tgt);
    },
    onPitch(r, tgt) {
      if (!roDet) return;
      if (!r.midi) {
        roDet.textContent = "--";
        roHz.textContent = Mic.on ? "没听到声音" : "等待麦克风";
        needle.style.left = "50%";
        needle.classList.remove("ok");
        return;
      }
      roDet.textContent = noteName(r.midi);
      roHz.textContent = Math.round(r.freq) + " Hz";
      const ref = tgt == null ? Math.round(r.midi) : tgt;
      const cents = clamp((r.midi - ref) * 100, -60, 60);
      needle.style.left = `${50 + (cents / 60) * 50}%`;
      const ok = Math.abs(cents) < 20;
      needle.classList.toggle("ok", ok);
      cmsg.textContent = ok ? (tgt == null ? "音很准" : "对上了") : `${cents > 0 ? "偏高" : "偏低"} ${Math.abs(Math.round(cents))} 音分`;
      cmsg.classList.toggle("ok", ok);
    },
    onDone() {
      ui.onState(false);
    },
  };

  playBtn.addEventListener("click", async () => {
    if (Player.running) return Player.stop();
    persist();
    await Synth.resume(); // iOS 上麦克风打开后 AudioContext 可能被挂起，开始前先恢复
    Player.start(ex, buildSchedule(ex, root, bpm), ui);
  });
  micBtn.addEventListener("click", async (e) => {
    const btn = e.currentTarget; // 必须在 await 之前取，之后 currentTarget 会变成 null
    await toggleMic(btn);
  });
  $$("[data-act]").forEach((b) =>
    b.addEventListener("click", () => {
      const a = b.dataset.act;
      if (a === "root-") root = clamp(root - 1, 33, 84);
      if (a === "root+") root = clamp(root + 1, 33, 84);
      if (a === "bpm-") bpm = clamp(bpm - 4, 40, 200);
      if (a === "bpm+") bpm = clamp(bpm + 4, 40, 200);
      if ($("#rootVal")) $("#rootVal").textContent = noteName(root);
      if ($("#bpmVal")) $("#bpmVal").textContent = bpm;
      persist();
      if (Player.running) {
        Player.stop(true);
        Player.start(ex, buildSchedule(ex, root, bpm), ui);
      }
    })
  );
  $("#hearBtn")?.addEventListener("click", () => {
    Synth.note(root, 0, 1.1, 0.32);
  });
  $("#volR").addEventListener("input", (e) => {
    const v = +e.target.value / 100;
    store.settings.refVol = v;
    Synth.setVol(v);
    $("#volV").textContent = e.target.value;
    save();
  });
  $("#metroBtn").addEventListener("click", (e) => {
    const on = e.currentTarget.getAttribute("aria-checked") !== "true";
    e.currentTarget.setAttribute("aria-checked", on);
    store.settings.metro = on;
    save();
    if (Player.running) on ? Metro.start(bpm, ex.pattern ? ex.pattern.length : 4) : Metro.stop();
  });
  if (cv) drawTrace(cv, buildSchedule(ex, root, bpm), -1, [], null);
  cleanup = () => {
    Player.stop(true);
    Mic.stop();
  };
}

const micErr = (e) =>
  e && e.name === "NotAllowedError"
    ? "麦克风被拒绝了。iPhone 请到「设置 → Safari（或本应用）→ 麦克风」里允许；电脑请点地址栏的权限图标。"
    : e && e.name === "NotFoundError"
    ? "没有找到麦克风设备。"
    : e && e.name === "NotReadableError"
    ? "麦克风被别的程序占用了，关掉其他录音或通话应用再试。"
    : e?.message || "麦克风打不开。页面需要用 https 或 localhost 打开；iPhone 上要先「添加到主屏幕」再从图标进入。";

/* 统一的麦克风开关：注意不能在 await 之后用 e.currentTarget（那时它已经是 null） */
async function toggleMic(btn, labelOn = "关闭麦克风", labelOff = "打开麦克风") {
  if (Mic.on) {
    Mic.stop();
    if (btn) btn.innerHTML = ICON.mic + `<span>${labelOff}</span>`;
    return false;
  }
  if (btn) btn.innerHTML = ICON.mic + "<span>正在打开…</span>";
  try {
    await Mic.start();
  } catch (e) {
    if (btn) btn.innerHTML = ICON.mic + `<span>${labelOff}</span>`;
    toast(micErr(e));
    return false;
  }
  if (btn) btn.innerHTML = ICON.mic + `<span>${labelOn}</span>`;
  if (Mic.silent) toast("麦克风开了但收不到声音：检查系统权限，或拔掉耳机 / 关掉其他录音应用再试");
  else toast("麦克风已打开");
  return true;
}

/* ============ 音准轨迹画布 ============ */
function drawTrace(cv, sched, elapsed, hist, tgt) {
  const dpr = devicePixelRatio || 1;
  const W = cv.clientWidth,
    H = cv.clientHeight || 190;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const cs = getComputedStyle(document.documentElement);
  const cLine = cs.getPropertyValue("--trace-grid").trim() || "rgba(130,130,160,.18)";
  const cTgt = cs.getPropertyValue("--accent").trim() || "#7a5af8";
  const cUser = cs.getPropertyValue("--accent-2").trim() || "#ff6f91";
  const cTxt = cs.getPropertyValue("--muted").trim() || "#888";

  const segs = sched.segs || [];
  if (!segs.length) return;
  let lo = Infinity,
    hi = -Infinity;
  segs.forEach((s) => {
    lo = Math.min(lo, s.m0, s.m1);
    hi = Math.max(hi, s.m0, s.m1);
  });
  hist.forEach((p) => {
    lo = Math.min(lo, p.m);
    hi = Math.max(hi, p.m);
  });
  lo = Math.floor(lo) - 2;
  hi = Math.ceil(hi) + 2;
  const PAD_L = 34;
  const y = (m) => H - 10 - ((m - lo) / (hi - lo)) * (H - 22);
  const WIN_BACK = 2.2,
    WIN_FWD = 4.3,
    WIN = WIN_BACK + WIN_FWD;
  const t0 = (elapsed < 0 ? 0 : elapsed) - WIN_BACK;
  const x = (t) => PAD_L + ((t - t0) / WIN) * (W - PAD_L - 6);

  // 网格：每个 C 一条线
  g.font = "10px system-ui, sans-serif";
  g.textBaseline = "middle";
  for (let m = Math.ceil(lo); m <= hi; m++) {
    const isC = m % 12 === 0;
    if (!isC && (hi - lo > 16 || m % 2)) continue;
    g.strokeStyle = cLine;
    g.lineWidth = isC ? 1 : 0.5;
    g.beginPath();
    g.moveTo(PAD_L, y(m));
    g.lineTo(W - 4, y(m));
    g.stroke();
    if (isC || hi - lo <= 14) {
      g.fillStyle = cTxt;
      g.fillText(noteName(m), 4, y(m));
    }
  }
  // 目标音
  segs.forEach((s) => {
    if (s.t1 < t0 || s.t0 > t0 + WIN) return;
    g.strokeStyle = cTgt;
    g.lineWidth = s.m0 === s.m1 ? 7 : 3.5;
    g.lineCap = "round";
    g.globalAlpha = elapsed >= s.t0 && elapsed <= s.t1 ? 1 : 0.42;
    g.beginPath();
    g.moveTo(x(s.t0), y(s.m0));
    g.lineTo(x(s.t1), y(s.m1));
    g.stroke();
  });
  g.globalAlpha = 1;
  // 我唱的
  if (hist.length > 1) {
    g.strokeStyle = cUser;
    g.lineWidth = 2.4;
    g.beginPath();
    let started = false;
    for (let i = 0; i < hist.length; i++) {
      const p = hist[i];
      if (p.t < t0 - 0.2) continue;
      const px = x(p.t),
        py = y(p.m);
      const gap = i > 0 && p.t - hist[i - 1].t > 0.14;
      if (!started || gap) {
        g.moveTo(px, py);
        started = true;
      } else g.lineTo(px, py);
    }
    g.stroke();
  }
  // 当前时间线
  if (elapsed >= 0) {
    const px = x(elapsed);
    g.strokeStyle = cUser;
    g.globalAlpha = 0.55;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(px, 4);
    g.lineTo(px, H - 4);
    g.stroke();
    g.globalAlpha = 1;
    if (tgt != null) {
      g.fillStyle = cTgt;
      g.beginPath();
      g.arc(px, y(tgt), 4.5, 0, 7);
      g.fill();
    }
  }
}

/* ============ 工具 ============ */
const TOOLS = [
  { id: "tuner", name: "调音器 / 音准反馈", emoji: "🎯", desc: "实时显示你唱的是哪个音、偏高还是偏低，带参考音键盘" },
  { id: "range", name: "音域测试", emoji: "📏", desc: "测出你的最低音和最高音，自动推测声部" },
  { id: "metro", name: "节拍器", emoji: "🥁", desc: "带击拍测速，练律动和咬字必备" },
  { id: "key", name: "选调助手", emoji: "🔑", desc: "按你的音域算出这首歌该升降几个半音" },
  { id: "breath", name: "气息计时", emoji: "⏱️", desc: "测长音能撑多少秒，记录最好成绩" },
];
function renderTools() {
  main.innerHTML = `
  <section class="view">
    <div class="page-head"><h1>工具</h1><p>调音器、音域测试和气息计时需要麦克风权限；页面要用 https 或 localhost 打开才能用麦克风。</p></div>
    <div class="exlist">
      ${TOOLS.map((t) => `<a class="extile" href="#tool/${t.id}"><span class="emo">${t.emoji}</span><div class="tx"><b>${h(t.name)}</b><span>${h(t.desc)}</span></div></a>`).join("")}
    </div>
  </section>`;
}
function renderTool() {
  const t = TOOLS.find((x) => x.id === route.arg);
  if (!t) return go("tools");
  ({ tuner: toolTuner, range: toolRange, metro: toolMetro, key: toolKey, breath: toolBreath }[t.id])(t);
}
const toolShell = (t, inner) => `
  <section class="view">
    ${backBtn("tools", "工具")}
    <div class="ex-head"><span class="emo">${t.emoji}</span><div><h1>${h(t.name)}</h1><p>${h(t.desc)}</p></div></div>
    ${inner}
  </section>`;

/* ---- 调音器 ---- */
function toolTuner(t) {
  main.innerHTML = toolShell(
    t,
    `<div class="panel tuner">
      <div class="tnote"><b id="tN">--</b><small id="tS">对着麦克风唱一个音</small></div>
      <div class="centsbar big"><div class="scale"><span>-50</span><span>准</span><span>+50</span></div>
        <div class="bar"><i class="zone"></i><i class="needle" id="needle"></i></div>
        <div class="cmsg" id="cmsg">打开麦克风后开始检测</div></div>
      <div class="meter"><i id="lvl"></i></div>
    </div>
    <div class="ctrl"><button class="btn primary big" id="micBtn">${ICON.mic}<span>打开麦克风</span></button></div>
    <h2 class="sec-title">参考音键盘 <small>点一下会一直响，再点停</small></h2>
    <div class="panel">
      <div class="opt"><span class="lbl">八度</span><div class="stepper"><button id="octDn">${ICON.minus}</button><b id="octV">4</b><button id="octUp">${ICON.plus}</button></div></div>
      <div class="keys" id="keys"></div>
    </div>
    <div class="panel tipbox"><b>怎么用</b>
      <p>唱一个长音，看指针。指针在绿区中间就是准的；偏左是偏低，偏右是偏高。</p>
      <p>先用参考音键盘听一个音，再唱它，看自己能不能对上——这是最直接的音准训练。</p>
      <p>唱的时候离麦克风 10 厘米以上，环境太吵会测不准。</p>
    </div>`
  );
  let oct = 4,
    droneStop = null,
    droneM = null;
  const drawKeys = () => {
    $("#octV").textContent = oct;
    $("#keys").innerHTML = NOTE_LETTER.map((n, i) => {
      const m = (oct + 1) * 12 + i;
      return `<button class="k ${n.includes("♯") ? "b" : ""} ${droneM === m ? "on" : ""}" data-m="${m}">${n}<small>${noteName(m)}</small></button>`;
    }).join("");
    $$("#keys .k").forEach((b) =>
      b.addEventListener("click", () => {
        const m = +b.dataset.m;
        droneStop?.();
        if (droneM === m) {
          droneM = droneStop = null;
        } else {
          droneM = m;
          droneStop = Synth.drone(m, 0.18);
        }
        drawKeys();
      })
    );
  };
  drawKeys();
  $("#octDn").addEventListener("click", () => ((oct = clamp(oct - 1, 1, 6)), drawKeys()));
  $("#octUp").addEventListener("click", () => ((oct = clamp(oct + 1, 1, 6)), drawKeys()));

  let raf = 0,
    f = 0;
  const loop = () => {
    f++;
    if (f % 2 === 0) {
      const r = Mic.read();
      const N = $("#tN"),
        S = $("#tS"),
        needle = $("#needle"),
        cmsg = $("#cmsg"),
        lvl = $("#lvl");
      lvl.style.width = clamp(Math.sqrt(r.rms) * 180, 0, 100) + "%";
      if (r.midi) {
        N.textContent = noteName(r.midi);
        S.textContent = `${solfege(r.midi)} · ${Math.round(r.freq)} Hz`;
        const c = clamp(r.cents, -50, 50);
        needle.style.left = `${50 + (c / 50) * 50}%`;
        const ok = Math.abs(c) < 15;
        needle.classList.toggle("ok", ok);
        cmsg.textContent = ok ? "准" : `${c > 0 ? "偏高" : "偏低"} ${Math.abs(c)} 音分`;
        cmsg.classList.toggle("ok", ok);
      } else {
        N.textContent = "--";
        S.textContent = "没听到声音";
        needle.classList.remove("ok");
      }
    }
    raf = requestAnimationFrame(loop);
  };
  $("#micBtn").addEventListener("click", async (e) => {
    const btn = e.currentTarget; // await 之后 currentTarget 会被置空，所以先存下来
    if (Mic.on) {
      cancelAnimationFrame(raf);
      raf = 0;
      await toggleMic(btn);
      return;
    }
    if (await toggleMic(btn)) loop();
  });
  cleanup = () => {
    cancelAnimationFrame(raf);
    droneStop?.();
    Mic.stop();
  };
}

/* ---- 音域测试 ---- */
function guessVoice(low, high) {
  let best = null,
    bestD = 1e9;
  VOICE_TYPES.forEach((v) => {
    const d = Math.abs(v.low - low) + Math.abs(v.high - high);
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  });
  return best;
}
function toolRange(t) {
  let low = null,
    high = null;
  const render = () => {
    const semis = low != null && high != null ? high - low : 0;
    const gv = low != null && high != null ? guessVoice(low, high) : null;
    main.innerHTML = toolShell(
      t,
      `<div class="panel rangebox">
        <div class="rr"><div><small>最低音</small><b id="rLow">${low == null ? "--" : noteName(low)}</b></div>
          <div class="cur"><small>现在唱的</small><b id="rCur">--</b></div>
          <div><small>最高音</small><b id="rHigh">${high == null ? "--" : noteName(high)}</b></div></div>
        <div class="meter"><i id="lvl"></i></div>
        <p class="rinfo">${semis ? `共 ${semis} 个半音，约 ${(semis / 12).toFixed(1)} 个八度 · 接近 ${h(gv.name)}` : "打开麦克风，先从舒服的音往下唱到最低，再往上唱到最高"}</p>
      </div>
      <div class="ctrl">
        <button class="btn primary big" id="micBtn">${ICON.mic}<span>${Mic.on ? "停止检测" : "开始检测"}</span></button>
        <button class="btn ghost big" id="resetBtn">重新测</button>
      </div>
      <div class="ctrl"><button class="btn ghost" id="saveBtn" ${low == null || high == null ? "disabled" : ""}>保存这次结果</button></div>
      <div class="panel tipbox"><b>怎么测准</b>
        <p>用「呜」或者「啊」，每个音稳稳地唱 1 秒以上才会被记录，避免杂音干扰。</p>
        <p>往低走到声音变成气泡音、往高走到只能用假声为止。假声音域也算在里面。</p>
        <p>注意区分两个概念：生理音域（极限）和舒适音域（能稳定唱好的）。选歌看后者，一般比极限低 2–3 个半音。</p>
      </div>
      ${store.ranges.length ? `<h2 class="sec-title">历史记录</h2><div class="panel"><ul class="hist">${store.ranges.slice(0, 8).map((r) => `<li><span>${h(r.d)}</span><b>${noteName(r.low)} – ${noteName(r.high)}</b><small>${r.high - r.low} 个半音</small></li>`).join("")}</ul></div>` : ""}`
    );
    bind();
  };
  let raf = 0,
    f = 0,
    holdM = null,
    holdT = 0;
  const loop = () => {
    f++;
    if (f % 2 === 0) {
      const r = Mic.read();
      $("#lvl").style.width = clamp(Math.sqrt(r.rms) * 180, 0, 100) + "%";
      const cur = $("#rCur");
      if (r.midi && r.voiced) {
        const m = Math.round(r.midi);
        cur.textContent = noteName(m);
        if (m === holdM) {
          if (performance.now() - holdT > 900) {
            let changed = false;
            if (low == null || m < low) {
              low = m;
              changed = true;
            }
            if (high == null || m > high) {
              high = m;
              changed = true;
            }
            if (changed) {
              $("#rLow").textContent = low == null ? "--" : noteName(low);
              $("#rHigh").textContent = high == null ? "--" : noteName(high);
              const gv = guessVoice(low, high);
              $(".rinfo").textContent = `共 ${high - low} 个半音，约 ${((high - low) / 12).toFixed(1)} 个八度 · 接近 ${gv.name}`;
              $("#saveBtn").disabled = false;
            }
          }
        } else {
          holdM = m;
          holdT = performance.now();
        }
      } else {
        cur.textContent = "--";
        holdM = null;
      }
    }
    raf = requestAnimationFrame(loop);
  };
  function bind() {
    $("#micBtn").addEventListener("click", async (e) => {
      const btn = e.currentTarget; // await 之后 currentTarget 会被置空，所以先存下来
      if (Mic.on) {
        cancelAnimationFrame(raf);
        raf = 0;
        await toggleMic(btn, "停止检测", "开始检测");
        return;
      }
      if (await toggleMic(btn, "停止检测", "开始检测")) loop();
    });
    $("#resetBtn").addEventListener("click", () => {
      low = high = null;
      holdM = null;
      render();
      if (Mic.on) loop();
    });
    $("#saveBtn").addEventListener("click", () => {
      if (low == null || high == null) return;
      store.range = { low, high, d: todayKey() };
      store.ranges.unshift({ low, high, d: todayKey() });
      store.ranges = store.ranges.slice(0, 20);
      save();
      toast("已保存，选调助手会用到它");
      render();
      if (Mic.on) loop();
    });
  }
  render();
  cleanup = () => {
    cancelAnimationFrame(raf);
    Mic.stop();
  };
}

/* ---- 节拍器 ---- */
function toolMetro(t) {
  let bpm = Metro.bpm || 90,
    per = 4;
  main.innerHTML = toolShell(
    t,
    `<div class="panel metro">
      <div class="bpmbig"><button id="bpmDn">${ICON.minus}</button><div><b id="bpmV">${bpm}</b><small>BPM</small></div><button id="bpmUp">${ICON.plus}</button></div>
      <div class="dots" id="dots"></div>
      <div class="opt"><span class="lbl">每小节拍数</span><div class="seg" id="perSeg">${[1, 2, 3, 4, 6].map((n) => `<button data-p="${n}" aria-pressed="${n === per}">${n}</button>`).join("")}</div></div>
      <div class="opt"><span class="lbl">音量</span><div class="range"><input type="range" id="mv" min="0" max="100" value="50"><b id="mvV">50</b></div></div>
    </div>
    <div class="ctrl"><button class="btn primary big" id="playBtn">${ICON.play}<span>开始</span></button>
      <button class="btn ghost big" id="tapBtn">击拍测速</button></div>
    <div class="panel tipbox"><b>常用速度</b>
      <p>抒情慢歌 60–76 · 中速流行 85–105 · 快歌 / 舞曲 110–130。练新歌先降到原速的 70% 练稳，再提速。</p>
      <p>唱歌一定要用节拍器。节奏问题比音准问题更常见，而且自己基本听不出来。</p>
    </div>`
  );
  const dots = $("#dots");
  const drawDots = (b = -1) => {
    dots.innerHTML = Array.from({ length: per }, (_, i) => `<i class="${i === b ? "on" : ""} ${i === 0 ? "ac" : ""}"></i>`).join("");
  };
  drawDots();
  Metro.onBeat = (beat, at) => {
    const d = Math.max(0, (at - Synth.ctx.currentTime) * 1000);
    setTimeout(() => drawDots(beat % per), d);
  };
  const setB = (v) => {
    bpm = clamp(v, 30, 240);
    $("#bpmV").textContent = bpm;
    if (Metro.running) Metro.bpm = bpm;
  };
  $("#bpmDn").addEventListener("click", () => setB(bpm - 1));
  $("#bpmUp").addEventListener("click", () => setB(bpm + 1));
  $$("#perSeg button").forEach((b) =>
    b.addEventListener("click", () => {
      per = +b.dataset.p;
      $$("#perSeg button").forEach((x) => x.setAttribute("aria-pressed", x === b));
      Metro.per = per;
      drawDots();
    })
  );
  $("#mv").addEventListener("input", (e) => {
    Metro.vol = +e.target.value / 100;
    $("#mvV").textContent = e.target.value;
  });
  $("#playBtn").addEventListener("click", (e) => {
    if (Metro.running) {
      Metro.stop();
      drawDots();
      e.currentTarget.innerHTML = ICON.play + "<span>开始</span>";
    } else {
      Metro.start(bpm, per);
      e.currentTarget.innerHTML = ICON.stop + "<span>停止</span>";
    }
  });
  let taps = [];
  $("#tapBtn").addEventListener("click", () => {
    const n = performance.now();
    taps = taps.filter((x) => n - x < 2500);
    taps.push(n);
    if (taps.length >= 2) {
      const gaps = taps.slice(1).map((x, i) => x - taps[i]);
      setB(Math.round(60000 / (gaps.reduce((a, b) => a + b) / gaps.length)));
    }
    Synth.click(0, false, 0.4);
  });
  cleanup = () => {
    Metro.stop();
    Metro.onBeat = null;
  };
}

/* ---- 选调助手 ---- */
function toolKey(t) {
  const myHigh = store.range ? store.range.high : null;
  let origKey = 0,
    shift = 0;
  let songHigh = myHigh ? myHigh + 2 : 69,
    comfort = myHigh ? myHigh - 2 : 67;
  const noteOpts = (sel) => {
    let s = "";
    for (let m = 40; m <= 84; m++) s += `<option value="${m}" ${m === sel ? "selected" : ""}>${noteName(m)}（${solfege(m)}）</option>`;
    return s;
  };
  const render = () => {
    const sug = comfort - songHigh;
    main.innerHTML = toolShell(
      t,
      `<div class="panel keybox">
        <h3>一、按音域算该升降几度</h3>
        <div class="field"><span>这首歌副歌的最高音 <small>用调音器听原唱测，或者凭感觉选</small></span>
          <select class="input" id="sh">${noteOpts(songHigh)}</select></div>
        <div class="field"><span>我能稳定唱好的最高音 <small>${myHigh ? "来自你的音域记录：" + noteName(myHigh) + "，建议比极限低 2–3 个半音" : "还没测过音域，可以先去音域测试"}</small></span>
          <select class="input" id="cf">${noteOpts(comfort)}</select></div>
        <div class="result ${sug === 0 ? "" : sug > 0 ? "up" : "down"}">
          <b>${sug === 0 ? "原调正合适" : sug > 0 ? `建议升 ${sug} 个半音` : `建议降 ${-sug} 个半音`}</b>
          <span>${sug === 0 ? "这首歌的最高音刚好在你的舒适范围内。" : sug > 0 ? "原调对你偏低，升上去会更有张力；但别忘了检查最低音会不会跟着太高。" : "原调对你偏高，降下来能唱得更稳。降太多会让歌显得没劲，一般不超过 4 个半音。"}</span>
        </div>
      </div>
      <div class="panel keybox">
        <h3>二、升降之后是什么调</h3>
        <div class="field"><span>原调</span><select class="input" id="ok">${KEY_NAMES.map((n, i) => `<option value="${i}" ${i === origKey ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        <div class="field"><span>升降半音 <small>伴奏软件和 KTV 上的「升调/降调」就是这个数</small></span>
          <div class="range"><input type="range" id="sf" min="-6" max="6" value="${shift}"><b id="sfV">${shift > 0 ? "+" + shift : shift}</b></div></div>
        <div class="result"><b>${KEY_NAMES[origKey]} → ${KEY_NAMES[((origKey + shift) % 12 + 12) % 12]}</b>
          <span>每 1 个半音等于 KTV 遥控器上的一格。12 个半音正好是一个八度，等于回到原调。</span></div>
      </div>
      <div class="panel tipbox"><b>经验值</b>
        <p>副歌最高音落在换声点上方 2–3 个半音以内比较稳。男声换声点大约 E4–G4，女声大约 A4–C5。</p>
        <p>只顾着降高音，低音可能会掉到你唱不响的区域。两头都要看。</p>
        <p>吉他弹唱可以用变调夹代替改调：夹第 N 品就等于升 N 个半音。</p>
      </div>`
    );
    $("#sh").addEventListener("change", (e) => ((songHigh = +e.target.value), render()));
    $("#cf").addEventListener("change", (e) => ((comfort = +e.target.value), render()));
    $("#ok").addEventListener("change", (e) => ((origKey = +e.target.value), render()));
    $("#sf").addEventListener("input", (e) => ((shift = +e.target.value), render()));
  };
  render();
}

/* ---- 气息计时 ---- */
function toolBreath(t) {
  let mode = "manual",
    running = false,
    t0 = 0,
    raf = 0,
    lastVoiced = 0,
    voiceStart = 0,
    f = 0;
  const render = () => {
    main.innerHTML = toolShell(
      t,
      `<div class="panel breath">
        <div class="bigtime" id="bt">0.0<small>秒</small></div>
        <div class="meter"><i id="lvl"></i></div>
        <p class="rinfo" id="bmsg">${mode === "auto" ? "麦克风已就绪，出声自动开始计时，停声 0.7 秒自动结束" : "按开始，唱一个长音或发「ss」，唱不下去了按停止"}</p>
        <div class="best">最好成绩 <b>${(store.breath || 0).toFixed(1)} 秒</b></div>
      </div>
      <div class="seg" id="modeSeg"><button data-m="manual" aria-pressed="${mode === "manual"}">手动计时</button><button data-m="auto" aria-pressed="${mode === "auto"}">麦克风自动</button></div>
      <div class="ctrl"><button class="btn primary big" id="goBtn">${running ? ICON.stop + "<span>停止</span>" : ICON.play + "<span>开始</span>"}</button></div>
      <div class="panel tipbox"><b>参考值</b>
        <p>发「ss」的嘶气练习：10 秒以下说明支撑不足，15–20 秒算合格，25 秒以上不错。</p>
        <p>唱一个舒适音高的长音：能稳定 15 秒以上，一般的流行歌乐句就不会不够气了。</p>
        <p>重点不是撑得久，而是全程音量和音准都稳定。为了拖时间把声音越唱越小，没有意义。</p>
        <p>自动模式靠音量判断有没有在发声。如果手机离嘴太远、或者在很吵的环境里，建议改用手动计时。</p>
      </div>`
    );
    $$("#modeSeg button").forEach((b) =>
      b.addEventListener("click", async () => {
        const want = b.dataset.m;
        stopAll();
        if (want === "auto") {
          b.textContent = "正在打开…";
          try {
            await Mic.start();
            mode = "auto";
            render();
            if (Mic.silent) toast("麦克风开了但收不到声音，建议改用手动计时");
            autoLoop();
            return;
          } catch (e) {
            toast(micErr(e));
            mode = "manual";
          }
        } else {
          Mic.stop();
          mode = "manual";
        }
        render();
      })
    );
    $("#goBtn").addEventListener("click", () => {
      if (mode === "auto") return toast("自动模式下出声就会开始计时");
      if (running) stopTimer();
      else startTimer();
    });
  };
  const show = (s) => ($("#bt").innerHTML = s.toFixed(1) + "<small>秒</small>");
  const record = (s) => {
    logSeconds(s);
    if (s > (store.breath || 0)) {
      store.breath = s;
      save();
      $(".best").innerHTML = `最好成绩 <b>${s.toFixed(1)} 秒</b>`;
      toast(`新纪录 ${s.toFixed(1)} 秒`);
    }
  };
  const startTimer = () => {
    running = true;
    t0 = performance.now();
    $("#goBtn").innerHTML = ICON.stop + "<span>停止</span>";
    const l = () => {
      if (!running) return;
      show((performance.now() - t0) / 1000);
      raf = requestAnimationFrame(l);
    };
    l();
  };
  const stopTimer = () => {
    if (!running) return;
    running = false;
    cancelAnimationFrame(raf);
    const s = (performance.now() - t0) / 1000;
    show(s);
    record(s);
    $("#goBtn").innerHTML = ICON.play + "<span>开始</span>";
  };
  /* 自动模式：要连续发声 150 毫秒才算开始，停声 700 毫秒才算结束，
     判断用 Mic.read() 的 voiced（检测到音高，或音量明显高于动态噪声底），
     比单纯卡一个固定音量阈值稳得多——iPhone 的输入电平比电脑低不少 */
  const autoLoop = () => {
    const l = () => {
      if (mode !== "auto") return;
      f++;
      if (f % 2 === 0) {
        const r = Mic.read();
        const lvl = $("#lvl");
        if (lvl) lvl.style.width = clamp(Math.sqrt(r.rms) * 180, 0, 100) + "%";
        const now = performance.now();
        if (r.voiced) {
          lastVoiced = now;
          if (!voiceStart) voiceStart = now;
        } else if (!running) voiceStart = 0;

        if (!running && voiceStart && now - voiceStart >= 150) {
          running = true;
          t0 = voiceStart;
          $("#bmsg").textContent = "正在计时……";
        }
        if (running) {
          const held = (Math.max(lastVoiced, t0) - t0) / 1000;
          show(r.voiced ? (now - t0) / 1000 : held);
          if (!r.voiced && now - lastVoiced > 700) {
            running = false;
            voiceStart = 0;
            show(held);
            $("#bmsg").textContent = `这次 ${held.toFixed(1)} 秒，再出声就重新开始计时`;
            record(held);
          }
        }
      }
      raf = requestAnimationFrame(l);
    };
    l();
  };
  const stopAll = () => {
    running = false;
    voiceStart = 0;
    cancelAnimationFrame(raf);
  };
  render();
  cleanup = () => {
    stopAll();
    Mic.stop();
  };
}

/* ============ 我的 ============ */
function renderMe() {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push({ k: todayKey(d), lbl: "日一二三四五六"[d.getDay()], sec: store.log[todayKey(d)] || 0 });
  }
  const maxSec = Math.max(600, ...days.map((d) => d.sec));
  const totalMin = minutesOf(Object.values(store.log).reduce((a, b) => a + b, 0));
  const rg = store.range;
  main.innerHTML = `
  <section class="view">
    <div class="page-head"><h1>我的</h1><p>练习记录、音域、歌单和设置，存在本机${Sync.account() ? "，并在多台设备间同步" : ""}。</p></div>

    <div class="stat3">
      <div class="st"><b>${streakDays()}</b><span>连续天数</span></div>
      <div class="st"><b>${totalMin}</b><span>累计分钟</span></div>
      <div class="st"><b>${store.read.length}</b><span>读过的卡片</span></div>
    </div>

    <h2 class="sec-title">最近七天</h2>
    <div class="panel week">
      ${days.map((d) => `<div class="wd"><i style="height:${Math.max(3, (d.sec / maxSec) * 100)}%" class="${d.sec ? "on" : ""}"></i><small>${d.lbl}</small><em>${d.sec ? minutesOf(d.sec) : ""}</em></div>`).join("")}
    </div>

    <h2 class="sec-title">我的音域</h2>
    <div class="panel">
      ${rg
        ? `<div class="rangeshow"><b>${noteName(rg.low)} – ${noteName(rg.high)}</b>
            <span>${rg.high - rg.low} 个半音 · 约 ${((rg.high - rg.low) / 12).toFixed(1)} 个八度 · 接近 ${h(guessVoice(rg.low, rg.high).name)}</span>
            <small>测于 ${h(rg.d)}</small></div>
           <p class="muted" style="font-size:13.5px">选歌时用舒适音域，一般比上面的最高音再低 2–3 个半音。</p>`
        : `<p class="muted">还没测过。去 <a href="#tool/range">音域测试</a> 花两分钟测一下，选调助手会用到它。</p>`}
      ${store.breath ? `<p class="muted" style="font-size:13.5px">气息最好成绩：${store.breath.toFixed(1)} 秒</p>` : ""}
    </div>

    <h2 class="sec-title">练歌清单 <small>${store.songs.length} 首</small></h2>
    <div class="panel">
      <form class="songform" id="songForm">
        <input class="input" id="sName" placeholder="歌名" required maxlength="40" />
        <input class="input" id="sArtist" placeholder="原唱（可空）" maxlength="30" />
        <select class="input" id="sKey"><option value="">原调不确定</option>${KEY_NAMES.map((n, i) => `<option value="${i}">原调 ${n}</option>`).join("")}</select>
        <select class="input" id="sShift">${Array.from({ length: 13 }, (_, i) => i - 6).map((v) => `<option value="${v}" ${v === 0 ? "selected" : ""}>${v === 0 ? "不升降" : v > 0 ? "升 " + v : "降 " + -v}</option>`).join("")}</select>
        <input class="input wide" id="sNote" placeholder="难点笔记，例如：副歌最高音上不去 / 第二段气不够" maxlength="80" />
        <button class="btn primary" type="submit">加入清单</button>
      </form>
      ${store.songs.length
        ? `<ul class="songs">${store.songs
            .map(
              (s, i) => `<li>
          <div class="tx"><b>${h(s.name)}</b>${s.artist ? `<span>${h(s.artist)}</span>` : ""}
            <small>${s.key !== "" && s.key != null ? "原调 " + KEY_NAMES[s.key] : "原调未定"}${s.shift ? ` · ${s.shift > 0 ? "升" : "降"} ${Math.abs(s.shift)}（唱 ${s.key !== "" && s.key != null ? KEY_NAMES[((+s.key + s.shift) % 12 + 12) % 12] : "?"}）` : " · 不升降"}</small>
            ${s.note ? `<em>${h(s.note)}</em>` : ""}</div>
          <button class="icon-btn del" data-i="${i}" aria-label="删除">${ICON.trash}</button></li>`
            )
            .join("")}</ul>`
        : `<p class="muted empty-s">把想练的歌记在这里，顺便记下该升降几个半音和难点。</p>`}
    </div>
    ${syncPanelHTML()}

    <h2 class="sec-title">设置</h2>
    <div class="panel stack">
      <div class="set-row"><div class="lbl"><b>默认起音声部</b><span>决定练声音型的默认起始音高</span></div>
        <div class="seg" id="voiceSeg"><button data-v="m" aria-pressed="${store.settings.voice === "m"}">男声</button><button data-v="f" aria-pressed="${store.settings.voice === "f"}">女声</button></div></div>
      <div class="set-row"><div class="lbl"><b>外观</b><span>跟随系统，或者固定</span></div>
        <div class="seg" id="themeSeg">${[["system", "跟随系统"], ["light", "浅色"], ["dark", "深色"]].map(([v, n]) => `<button data-t="${v}" aria-pressed="${store.settings.theme === v}">${n}</button>`).join("")}</div></div>
      <div class="set-row"><div class="lbl"><b>参考音音量</b><span>练声和参考音键盘的音量</span></div>
        <div class="range"><input type="range" id="volR2" min="0" max="100" value="${Math.round(store.settings.refVol * 100)}"><b>${Math.round(store.settings.refVol * 100)}</b></div></div>
      <div class="set-row"><div class="lbl"><b>备份</b><span>${Sync.account() ? "已开启同步，WebDAV 上也有一份；导入会替换所有设备上的数据" : "导出成 JSON 文件，换设备时导入"}</span></div>
        <div style="display:flex;gap:8px"><button class="btn ghost sm" id="expBtn">导出</button><button class="btn ghost sm" id="impBtn">导入</button><input type="file" id="impFile" accept="application/json" hidden /></div></div>
      <div class="set-row"><div class="lbl"><b>持久化存储</b><span id="persistState">检查中…</span></div>
        <button class="btn ghost sm" id="persistBtn" hidden>申请</button></div>
      <div class="set-row"><div class="lbl"><b>清空数据</b><span>练习记录、音域、歌单、收藏都会删除${Sync.account() ? "；已开启同步，其他设备也会清空" : ""}</span></div>
        <button class="btn danger sm" id="clrBtn">清空</button></div>
    </div>

    <h2 class="sec-title">关于</h2>
    <div class="panel about">
      <p>开嗓是一个纯前端的流行演唱学习工具：${CARDS.length} 张声乐知识卡片、${EXERCISES.length} 条带钢琴参考音的练声、以及调音器、音域测试、节拍器、选调助手、气息计时五个工具。</p>
      <p>参考音和节拍器用 Web Audio 实时合成，不需要任何音频文件；音准检测在本机用自相关算法完成，声音不会离开这台设备，也不会被录下来。</p>
      <p class="warn-note">知识内容用于自学参考，不能代替声乐老师的当面指导。如果出现持续两周以上的嗓音嘶哑、疼痛或吞咽不适，请去耳鼻喉科检查。</p>
      <p class="muted">版本 ${APP_VERSION} · 数据保存在本机浏览器${Sync.account() ? "，并同步到你自己的 WebDAV" : "，可在上方开启 WebDAV 多设备同步"}</p>
    </div>
  </section>`;

  $("#songForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#sName").value.trim();
    if (!name) return;
    store.songs.unshift({ name, artist: $("#sArtist").value.trim(), key: $("#sKey").value === "" ? "" : +$("#sKey").value, shift: +$("#sShift").value, note: $("#sNote").value.trim() });
    save();
    renderMe();
    toast("已加入清单");
  });
  $$(".songs .del").forEach((b) =>
    b.addEventListener("click", () => {
      store.songs.splice(+b.dataset.i, 1);
      save();
      renderMe();
    })
  );
  $$("#voiceSeg button").forEach((b) =>
    b.addEventListener("click", () => {
      store.settings.voice = b.dataset.v;
      store.exLast = {};
      save();
      renderMe();
    })
  );
  $$("#themeSeg button").forEach((b) =>
    b.addEventListener("click", () => {
      store.settings.theme = b.dataset.t;
      save();
      applyTheme();
      renderMe();
    })
  );
  $("#volR2").addEventListener("input", (e) => {
    store.settings.refVol = +e.target.value / 100;
    Synth.setVol(store.settings.refVol);
    e.target.nextElementSibling.textContent = e.target.value;
    save();
  });
  $("#expBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(store, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `kaisang-${todayKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#impBtn").addEventListener("click", () => $("#impFile").click());
  $("#impFile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      SYNC.reset(); // 导入 = 用备份替换；开启同步时其他设备也会被替换
      Object.keys(DEFAULTS()).forEach((k) => {
        if (d[k] !== undefined) store[k] = k === "settings" ? { ...store.settings, ...d[k] } : d[k];
      });
      save();
      applyTheme();
      renderMe();
      toast("导入完成");
    } catch {
      toast("文件读不出来，可能不是导出的 JSON");
    }
  });
  $("#clrBtn").addEventListener("click", () => {
    const syncWarn = Sync.account() ? "\n已开启同步，其他设备上的记录也会被清空。" : "";
    if (!confirm(`确定清空所有记录吗？这个操作不能撤销。${syncWarn}`)) return;
    SYNC.reset();
    const d = DEFAULTS();
    Object.keys(d).forEach((k) => (store[k] = d[k]));
    save();
    applyTheme();
    renderMe();
    toast("已清空");
  });
  bindSyncUI(renderMe);
}

/* ============ 多设备同步（WebDAV）+ 持久化存储 ============ */
const SYNC_DIR_HINT = "https://dav.example.com/kaisang/";
const SYNC_REFRESH = new Set(["home", "me", "learn", "topic", "train"]); // 这些页面收到其他设备的数据后自动刷新

function syncPanelHTML() {
  const a = Sync.account();
  if (!a) {
    return `<h2 class="sec-title">多设备同步 <small>WebDAV</small></h2>
    <div class="panel">
      <p class="muted sync-tip">填上你自己的 WebDAV，手机和电脑之间自动同步数据。每台设备填一次，账号只保存在这台设备上。</p>
      <form id="syncForm" class="sync-form">
        <label class="field wide"><span>WebDAV 文件夹地址</span><input class="input" id="dUrl" type="url" inputmode="url" autocomplete="url" autocapitalize="off" spellcheck="false" placeholder="${SYNC_DIR_HINT}" required /></label>
        <label class="field"><span>用户名</span><input class="input" id="dUser" autocomplete="username" autocapitalize="off" spellcheck="false" required /></label>
        <label class="field"><span>密码</span><input class="input" id="dPass" type="password" autocomplete="current-password" required /></label>
        <div class="wide"><button class="btn primary sm" id="dLogin">连接并同步</button></div>
      </form>
      <p class="muted sync-tip" style="margin:12px 0 0">需要 HTTPS，并且服务器允许本网站跨域访问（CORS），配置方法见 README。建议用专门的同步账号。</p>
    </div>`;
  }
  return `<h2 class="sec-title">多设备同步 <small>WebDAV</small></h2>
  <div class="panel stack">
    <div class="set-row"><div class="lbl"><b>${h(a.user)}</b><span class="sync-info">${h(a.url)}</span></div></div>
    <div class="set-row"><div class="lbl"><b>状态</b><span class="sync-state" id="syncState"></span></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary sm" id="dNow">立即同步</button><button class="btn ghost sm" id="dOut">退出登录</button></div></div>
  </div>`;
}

let syncLoggingIn = false;
function bindSyncUI(rerender) {
  const drawPersist = (on) => {
    const el = $("#persistState"), btn = $("#persistBtn");
    if (!el) return;
    if (on === null) { el.textContent = "这个浏览器不支持"; btn.hidden = true; return; }
    el.textContent = on ? "✓ 已开启，浏览器空间不足时也不会自动清除本应用数据" : "未开启，浏览器空间紧张时可能清掉数据";
    btn.hidden = !!on;
  };
  Sync.persisted().then(drawPersist);
  $("#persistBtn")?.addEventListener("click", async () => {
    const ok = await Sync.requestPersist();
    drawPersist(ok);
    if (!ok) toast("浏览器暂未批准，常用一段时间或装到桌面后更容易获批");
  });
  $("#syncForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#dLogin");
    btn.disabled = true;
    btn.textContent = "连接中…";
    syncLoggingIn = true;
    try {
      await Sync.login($("#dUrl").value, $("#dUser").value.trim(), $("#dPass").value);
      toast("已连接，同步完成");
      rerender();
    } catch (err) {
      toast(err.message || "连接失败");
      btn.disabled = false;
      btn.textContent = "连接并同步";
    } finally {
      syncLoggingIn = false;
    }
  });
  $("#dNow")?.addEventListener("click", () => Sync.syncNow().then(() => toast("同步完成")).catch((err) => toast(err.message)));
  $("#dOut")?.addEventListener("click", () => {
    if (!confirm("退出后这台设备不再同步，本机已有的数据会保留。确定退出？")) return;
    Sync.logout();
    toast("已退出同步");
    rerender();
  });
  drawSyncState();
}

function syncTime(t) {
  const d = new Date(t);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}
function syncStateText() {
  const st = Sync.status(), a = Sync.account();
  if (st.state === "syncing") return ["", "同步中…"];
  if (st.state === "error") return ["error", st.msg || "同步失败"];
  if (st.state === "offline") return ["offline", st.msg || "离线"];
  if (!a || !a.lastSync) return ["", "还没有同步过"];
  return ["ok", `上次同步 ${syncTime(a.lastSync)}${a.dirty ? "，有修改等待上传" : ""}`];
}
const syncBtn = $("#syncBtn");
function drawSyncState() {
  const st = Sync.status();
  const [cls, txt] = syncStateText();
  syncBtn.hidden = st.state === "off";
  syncBtn.dataset.state = st.state;
  syncBtn.title = txt;
  syncBtn.setAttribute("aria-label", `立即同步（${txt}）`);
  const el = $("#syncState");
  if (el) { el.className = `sync-state ${cls}`; el.textContent = txt; }
}
syncBtn.addEventListener("click", () => {
  if (Sync.status().state === "error" && SYNC_REFRESH.has(route.name)) go("me");
  Sync.syncNow().then(() => toast("同步完成")).catch((err) => toast(err.message));
});
Sync.on("status", drawSyncState);
// 其他设备的数据合并进来后刷新当前页面；练声、调音器等播放 / 录音中的页面不刷新（下次进入自然是新数据）
Sync.on("applied", () => {
  if (syncLoggingIn || !SYNC_REFRESH.has(route.name)) return;
  const a = document.activeElement;
  const redraw = () => SYNC_REFRESH.has(route.name) && onRoute();
  if (a && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
    a.addEventListener("blur", redraw, { once: true });
    return;
  }
  const y = scrollY;
  redraw();
  scrollTo({ top: y });
});

/* ============ 启动 ============ */
onRoute();
drawSyncState();
Sync.init();             // 已登录时在后台同步，不阻塞首屏
Sync.requestPersist();   // 申请持久化存储，减少数据被浏览器自动清理的可能
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
addEventListener("visibilitychange", () => {
  if (document.hidden) {
    Player.stop(true);
    Metro.stop();
  } else {
    // iOS 切回前台后 AudioContext 常常还是 suspended / interrupted
    Synth.resume();
  }
});
