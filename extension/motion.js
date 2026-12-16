/* motion.js — Motion Lab 21 个真实演示。
 * 每张卡进入视口才启动；离开视口立刻停，不在后台空转。
 * 指针类演示会自己扫一遍，不再要求用户先猜“要碰哪里”。
 */
const grid = document.getElementById("lab-grid");
const media = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
const reduced = () => !!(media && media.matches) && !document.documentElement.classList.contains("force");

const effects = [
  ["spot", "Spotlight", "鼠标聚光灯", "光斑跟着指针，照亮卡片局部。", "pointer → light",
    `<div class="spot-card"><b>Move your cursor</b></div>`],
  ["reveal", "Scroll Reveal", "滚动显示", "元素进入视口才浮现，不提前占注意力。", "scroll inside",
    `<div class="reveal-item"><b>01 / first</b><span>进入视口后才出现</span></div>
     <div class="reveal-item"><b>02 / second</b><span>位移 + 透明度，只有合成层</span></div>
     <div class="reveal-item"><b>03 / third</b><span>离开后不反向播放</span></div>
     <div class="reveal-item"><b>04 / fourth</b><span>低配机器也不掉帧</span></div>`],
  ["beam", "Border Beam", "边缘流光", "一道光沿卡片边框循环一圈。", "looping",
    `<div class="beam-card"><b>Border Beam</b></div>`],
  ["magnetic", "Magnetic", "磁吸按钮", "指针靠近，按钮向指针轻微位移。", "move close",
    `<button class="mag-btn" type="button">靠近我</button>`],
  ["story", "Scrolltelling", "滚动叙事", "区域固定，滚动时切换内部文案。", "scroll to change",
    `<div class="story-track">
       <div class="story-sticky"><b>SCROLLTELLING</b><h3 data-story-head>一屏只讲一件事</h3><p data-story-copy>滚动到下一段，标题、说明和进度一起换。</p><div class="story-bars"><i class="on"></i><i></i><i></i></div></div>
       <div class="story-step">01 / 先让画面停住</div><div class="story-step">02 / 再让信息进入</div><div class="story-step">03 / 最后交回滚动</div>
     </div>`],
  ["tilt", "3D Tilt", "3D 倾斜", "卡片随指针做极轻的 rotateX / rotateY。", "move on card",
    `<div class="tilt-card"><b>TILT / 3D</b><span>把平面推远一点</span><small>rotateX ±4° · rotateY ±6°</small></div>`],
  ["scramble", "Text Scramble", "文字解码", "随机字符跳动，再逐字还原。", "click to decode",
    `<button class="scramble-text" type="button">LOCAL FIRST · PRIVATE BY DEFAULT</button><small>click to decode</small>`],
  ["shimmer", "Shimmer", "流光扫过", "高光扫过骨架屏，表示还在加载。", "looping",
    `<div class="shimmer-card"><div class="shimmer-bar"></div><div class="shimmer-bar"></div><div class="shimmer-bar"></div></div>`],
  ["parallax", "Parallax", "视差滚动", "背景、纹理、前景以不同速度移动。", "scroll inside",
    `<div class="par-layer back"></div><div class="par-layer mid"></div><div class="par-layer front"></div><div class="par-title"><b>PARALLAX</b><span>three depths, one scroll</span></div><div class="par-spacer"></div>`],
  ["count", "Count Up", "数字递增", "数字从 0 滚到目标值，适合统计卡。", "looping",
    `<div class="count-stage"><div class="count-num" data-lab-count="0">0<small>boxes</small></div><button class="count-replay" type="button">重新计数</button></div>`],
  ["lift", "Hover Lift", "悬停上浮", "卡片上浮、阴影加深，给出可点击的暗示。", "auto demo",
    `<div class="lift-card"><b>Hover Lift</b><span>抬起 7px，阴影拉开层次</span></div>`],
  ["type", "Typewriter", "打字机", "字符逐个出现，光标停在句尾。", "looping",
    `<p class="type-text" data-full="本地工具先跑，模型再回答。每一步都留在你的机器上。"></p><button class="type-replay" type="button">重新打字</button>`],
  ["stagger", "Stagger", "错峰入场", "一组元素按 50ms 间隔依次进入。", "looping",
    `<div class="stagger-row"><i>01</i><i>02</i><i>03</i><i>04</i><i>05</i><i>06</i><i>07</i><i>08</i></div><button class="stagger-replay" type="button">重新排队</button>`],
  ["marq", "Marquee", "跑马灯", "一排信息水平循环，悬停暂停。", "looping",
    `<div class="marq-window"><div class="marq-track"><span><b>LOCAL</b> / 25 BOXES</span><span><b>PRIVATE</b> / NO CLOUD</span><span><b>FAST</b> / 209 TESTS</span><span><b>MOTION</b> / 21 PATTERNS</span><span><b>LOCAL</b> / 25 BOXES</span><span><b>PRIVATE</b> / NO CLOUD</span><span><b>FAST</b> / 209 TESTS</span><span><b>MOTION</b> / 21 PATTERNS</span></div></div>`],
  ["spring", "Spring", "弹性动画", "越过终点后回弹，像有重量。", "looping",
    `<button class="spring-box" type="button">SPRING</button>`],
  ["ease", "Ease Out", "缓动曲线", "进场快、接近终点减速；离场可以更快。", "looping",
    `<div class="race linear"><label><span>linear</span><span>1.15s</span></label><div class="race-track"><div class="race-run"><div class="race-dot"></div></div></div></div>
     <div class="race ease"><label><span>ease-out</span><span>1.15s</span></label><div class="race-track"><div class="race-run"><div class="race-dot"></div></div></div></div>
     <button class="ease-replay" type="button">再跑一次</button>`],
  ["liquid", "Liquid Glass", "液态玻璃", "选中背景像一滴水，拉长、滑过去、回弹。", "looping",
    `<div class="liquid-nav"><span class="liquid-pill"></span><button class="on" type="button">概览</button><button type="button">任务</button><button type="button">设置</button></div>`],
  ["expand", "Click Expand", "点击展开", "从按钮原位长成详情，关闭时原路收回。", "looping",
    `<button class="expand-trigger" type="button" aria-expanded="false">查看详情</button><div class="expand-panel"><b>INSPECTOR</b><span>从触发点长出来，关闭时缩回，不切页。</span><button class="expand-close" type="button" aria-label="关闭">×</button></div>`],
  ["dockmag", "Dock Magnify", "底栏放大", "指针扫过，图标依次放大，旁边跟着起。", "pointer",
    `<div class="dock-lab"><button type="button"><b>⌂</b><span>主页</span></button><button type="button"><b>◎</b><span>识屏</span></button><button type="button"><b>⌘</b><span>命令</span></button><button type="button"><b>≡</b><span>设置</span></button><button type="button"><b>↑</b><span>发送</span></button></div>`],
  ["press", "Press Rebound", "按压回弹", "按下缩小，松手先过冲一点再落回。", "looping",
    `<button class="press-lab" type="button">按住我</button>`],
  ["toggle", "Elastic Toggle", "弹性开关", "圆点先拉成胶囊，到位再缩回圆形。", "looping",
    `<button class="toggle-lab" type="button" aria-pressed="false"><span class="toggle-track"></span><span class="toggle-knob"></span><span class="toggle-copy">OFF</span></button>`]
];

const stageClass = {
  spot: "stage-spot", reveal: "reveal-stage", story: "story-stage", tilt: "tilt-stage",
  marq: "marq-stage", liquid: "stage-liquid", expand: "stage-expand", dockmag: "stage-dock",
  press: "stage-press", toggle: "stage-toggle", magnetic: "mag-stage", shimmer: "shimmer-stage",
  parallax: "parallax-stage", count: "count-stage", lift: "lift-stage", type: "type-stage",
  stagger: "stagger-stage", spring: "spring-stage", ease: "ease-stage", scramble: "scramble-stage",
};

grid.innerHTML = effects.map(([id, name, cn, desc, hint, html], i) => `
  <article class="fx-card" id="fx-${id}" data-fx="${id}">
    <div class="fx-head">
      <span class="fx-no">${String(i + 1).padStart(2, "0")}</span>
      <h2>${name}<small>${cn}</small></h2>
      <span class="fx-live" aria-label="运行状态"><i aria-hidden="true"></i><em>IDLE</em></span>
      <button class="fx-replay" type="button" data-replay="${id}" aria-label="重播 ${name}">↻</button>
    </div>
    <p class="fx-desc">${desc}</p>
    <div class="fx-stage ${stageClass[id] || ""}">${html}<span class="fx-hint">${hint}</span></div>
  </article>`).join("");

const cards = Array.from(grid.children);
const scrambleNodes = document.querySelectorAll(".scramble-text");
scrambleNodes.forEach((n) => { n.dataset.full = n.textContent; });

const cardOf = (id) => document.getElementById("fx-" + id);
const active = new Map();
const demos = new Map();
const define = (id, spec) => demos.set(id, spec);

const start = (id) => {
  if (active.has(id) || reduced()) return;
  const card = cardOf(id);
  const spec = demos.get(id);
  if (!card || !spec) return;
  card.classList.add("is-live");
  const state = card.querySelector(".fx-live em");
  if (state) state.textContent = "LIVE";
  const stop = spec.play(card) || (() => {});
  active.set(id, stop);
};
const stop = (id) => {
  const card = cardOf(id);
  const fn = active.get(id);
  if (fn) fn();
  active.delete(id);
  if (card) {
    card.classList.remove("is-live");
    const state = card.querySelector(".fx-live em");
    if (state) state.textContent = "IDLE";
  }
};
const restart = (id) => {
  stop(id);
  if (reduced()) return;
  requestAnimationFrame(() => start(id));
};

// 每个演示自己清理；不能留 rAF、interval 或挂在卡上的监听。
define("spot", {
  play(card) {
    const stage = card.querySelector(".fx-stage");
    let manual = 0, raf = 0, alive = true, t0 = performance.now();
    const set = (x, y) => {
      stage.style.setProperty("--sx", x.toFixed(1) + "%");
      stage.style.setProperty("--sy", y.toFixed(1) + "%");
    };
    const move = (e) => {
      manual = performance.now();
      const r = stage.getBoundingClientRect();
      set((e.clientX - r.left) / Math.max(1, r.width) * 100,
        (e.clientY - r.top) / Math.max(1, r.height) * 100);
    };
    const loop = (now) => {
      if (!alive) return;
      if (now - manual > 2200) {
        const p = (now - t0) / 2600 * Math.PI * 2;
        set(50 + Math.sin(p) * 30, 50 + Math.cos(p * 1.7) * 22);
      }
      raf = requestAnimationFrame(loop);
    };
    const out = () => set(50, 50);
    stage.addEventListener("pointermove", move, { passive: true });
    stage.addEventListener("pointerleave", out);
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", out);
      set(50, 50);
    };
  }
});

define("reveal", {
  play(card) {
    const stage = card.querySelector(".fx-stage");
    const items = Array.from(stage.querySelectorAll(".reveal-item"));
    items.forEach((n) => n.classList.remove("in"));
    let alive = true, pause = 0, raf = 0, startAt = performance.now();
    if (!("IntersectionObserver" in window)) {
      items.forEach((n) => n.classList.add("in"));
      return () => { items.forEach((n) => n.classList.remove("in")); };
    }
    const io = new IntersectionObserver((rows) => rows.forEach((en) => {
      if (en.isIntersecting) en.target.classList.add("in");
    }), { root: stage, threshold: 0.45 });
    items.forEach((n) => io.observe(n));
    const wheel = () => { pause = performance.now() + 2600; };
    stage.addEventListener("wheel", wheel, { passive: true });
    const loop = (now) => {
      if (!alive) return;
      if (now > pause && !card.matches(":hover")) {
        const max = Math.max(1, stage.scrollHeight - stage.clientHeight);
        const p = ((now - startAt) % 4400) / 4400;
        stage.scrollTop = max * Math.min(1, p * 1.5);
        if (p > 0.98) {
          startAt = now;
          items.forEach((n) => n.classList.remove("in"));
          stage.scrollTop = 0;
          void stage.offsetHeight;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      stage.removeEventListener("wheel", wheel);
      stage.scrollTop = 0;
      items.forEach((n) => n.classList.remove("in"));
    };
  }
});

define("beam", { play() { return () => {}; } });

define("magnetic", {
  play(card) {
    const stage = card.querySelector(".fx-stage");
    const btn = stage.querySelector(".mag-btn");
    let manual = 0, raf = 0, alive = true, t0 = performance.now();
    const move = (e) => {
      manual = performance.now();
      const r = btn.getBoundingClientRect();
      const x = Math.max(-10, Math.min(10, (e.clientX - (r.left + r.width / 2)) * 0.18));
      const y = Math.max(-8, Math.min(8, (e.clientY - (r.top + r.height / 2)) * 0.18));
      btn.style.setProperty("--mx", x.toFixed(1) + "px");
      btn.style.setProperty("--my", y.toFixed(1) + "px");
    };
    const loop = (now) => {
      if (!alive) return;
      if (now - manual > 2000) {
        const p = (now - t0) / 2400 * Math.PI * 2;
        btn.style.setProperty("--mx", (Math.sin(p) * 8).toFixed(1) + "px");
        btn.style.setProperty("--my", (Math.cos(p) * 5).toFixed(1) + "px");
      }
      raf = requestAnimationFrame(loop);
    };
    const out = () => {
      btn.style.setProperty("--mx", "0px");
      btn.style.setProperty("--my", "0px");
    };
    stage.addEventListener("pointermove", move, { passive: true });
    stage.addEventListener("pointerleave", out);
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", out);
      out();
    };
  }
});

define("story", {
  play(card) {
    const stage = card.querySelector(".fx-stage");
    const head = stage.querySelector("[data-story-head]");
    const copy = stage.querySelector("[data-story-copy]");
    if (!head || !copy) return () => {};
    const bars = Array.from(stage.querySelectorAll(".story-bars i"));
    const data = [
      ["一屏只讲一件事", "滚动到下一段，标题、说明和进度一起换。"],
      ["让画面先停住", "sticky 把画面钉住，滚动变成时间轴。"],
      ["再把滚动交回去", "最后一段结束，页面继续正常滚动。"],
    ];
    let alive = true, raf = 0, startAt = performance.now(), pause = 0;
    const paint = () => {
      const p = stage.scrollTop / Math.max(1, stage.scrollHeight - stage.clientHeight);
      const i = Math.min(2, Math.floor(p * 2.999));
      head.textContent = data[i][0];
      copy.textContent = data[i][1];
      bars.forEach((b, n) => b.classList.toggle("on", n <= i));
    };
    const wheel = () => { pause = performance.now() + 2600; };
    stage.addEventListener("scroll", paint, { passive: true });
    stage.addEventListener("wheel", wheel, { passive: true });
    paint();
    const loop = (now) => {
      if (!alive) return;
      if (now > pause && !card.matches(":hover")) {
        const max = Math.max(1, stage.scrollHeight - stage.clientHeight);
        const p = ((now - startAt) % 5200) / 5200;
        stage.scrollTop = max * Math.min(1, p * 1.4);
        if (p > 0.98) { startAt = now; stage.scrollTop = 0; }
        paint();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      stage.removeEventListener("scroll", paint);
      stage.removeEventListener("wheel", wheel);
      stage.scrollTop = 0;
      paint();
    };
  }
});

define("tilt", {
  play(card) {
    const stage = card.querySelector(".fx-stage");
    const face = stage.querySelector(".tilt-card");
    let manual = 0, raf = 0, alive = true, t0 = performance.now();
    const move = (e) => {
      manual = performance.now();
      const r = face.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) / Math.max(1, r.width);
      const y = (e.clientY - (r.top + r.height / 2)) / Math.max(1, r.height);
      face.style.setProperty("--rx", (-y * 5).toFixed(2) + "deg");
      face.style.setProperty("--ry", (x * 7).toFixed(2) + "deg");
    };
    const loop = (now) => {
      if (!alive) return;
      if (now - manual > 2000) {
        const p = (now - t0) / 2200 * Math.PI * 2;
        face.style.setProperty("--rx", (Math.sin(p) * 4).toFixed(2) + "deg");
        face.style.setProperty("--ry", (Math.cos(p) * 6).toFixed(2) + "deg");
      }
      raf = requestAnimationFrame(loop);
    };
    const out = () => {
      face.style.setProperty("--rx", "0deg");
      face.style.setProperty("--ry", "0deg");
    };
    stage.addEventListener("pointermove", move, { passive: true });
    stage.addEventListener("pointerleave", out);
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", out);
      out();
    };
  }
});

define("scramble", {
  play(card) {
    const btn = card.querySelector(".scramble-text");
    const full = btn.dataset.full || btn.textContent;
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/";
    let spin = 0, auto = 0, alive = true;
    const run = () => {
      clearInterval(spin);
      let step = 0;
      spin = setInterval(() => {
        step += 1;
        btn.textContent = Array.from(full, (ch, i) => {
          if (ch === " " || i < step - 4) return ch;
          return chars[Math.floor(Math.random() * chars.length)];
        }).join("");
        if (step >= full.length) {
          clearInterval(spin);
          btn.textContent = full;
        }
      }, 55);
    };
    const next = () => {
      if (!alive) return;
      if (!card.matches(":hover")) run();
      auto = setTimeout(next, 2800);
    };
    btn.addEventListener("click", run);
    run();
    auto = setTimeout(next, 2800);
    return () => {
      alive = false;
      clearInterval(spin);
      clearTimeout(auto);
      btn.removeEventListener("click", run);
      btn.textContent = full;
    };
  }
});

define("shimmer", { play() { return () => {}; } });

define("parallax", {
  play(card) {
    const stage = card.querySelector(".fx-stage");
    const back = stage.querySelector(".back");
    const mid = stage.querySelector(".mid");
    const front = stage.querySelector(".front");
    let alive = true, raf = 0, startAt = performance.now(), pause = 0;
    const paint = () => {
      const y = stage.scrollTop;
      back.style.transform = "translate3d(0," + (y * 0.52).toFixed(1) + "px,0)";
      mid.style.transform = "translate3d(0," + (y * 0.28).toFixed(1) + "px,0)";
      front.style.transform = "translate3d(0," + (y * 0.11).toFixed(1) + "px,0)";
    };
    const wheel = () => { pause = performance.now() + 2600; };
    stage.addEventListener("scroll", paint, { passive: true });
    stage.addEventListener("wheel", wheel, { passive: true });
    const loop = (now) => {
      if (!alive) return;
      if (now > pause && !card.matches(":hover")) {
        const max = Math.max(1, stage.scrollHeight - stage.clientHeight);
        const p = ((now - startAt) % 4000) / 4000;
        stage.scrollTop = max * Math.sin(p * Math.PI);
        if (p > 0.98) startAt = now;
        paint();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      stage.removeEventListener("scroll", paint);
      stage.removeEventListener("wheel", wheel);
      stage.scrollTop = 0;
      paint();
    };
  }
});

define("count", {
  play(card) {
    const num = card.querySelector(".count-num");
    const btn = card.querySelector(".count-replay");
    const target = 25;
    let raf = 0, auto = 0, alive = true;
    const run = () => {
      cancelAnimationFrame(raf);
      const t0 = performance.now();
      const tick = () => {
        if (!alive) return;
        const p = Math.min(1, (performance.now() - t0) / 720);
        num.firstChild.nodeValue = Math.round(target * (1 - Math.pow(1 - p, 3))).toLocaleString("en-US");
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const next = () => {
      if (!alive) return;
      if (!card.matches(":hover")) run();
      auto = setTimeout(next, 2800);
    };
    btn.addEventListener("click", run);
    run();
    auto = setTimeout(next, 2800);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      clearTimeout(auto);
      btn.removeEventListener("click", run);
      num.firstChild.nodeValue = target.toLocaleString("en-US");
    };
  }
});

define("lift", {
  play(card) {
    const item = card.querySelector(".lift-card");
    let alive = true, on = false;
    const tick = () => {
      if (!alive) return;
      on = !on;
      item.classList.toggle("auto-lift", on);
    };
    const timer = setInterval(tick, 1700);
    return () => {
      alive = false;
      clearInterval(timer);
      item.classList.remove("auto-lift");
    };
  }
});

define("type", {
  play(card) {
    const text = card.querySelector(".type-text");
    const btn = card.querySelector(".type-replay");
    const full = text.dataset.full;
    let timer = 0, auto = 0, alive = true;
    const run = () => {
      clearTimeout(timer);
      text.classList.remove("done");
      text.textContent = "";
      let i = 0;
      const tick = () => {
        if (!alive) return;
        if (i >= full.length) { text.classList.add("done"); return; }
        text.textContent = full.slice(0, ++i);
        timer = setTimeout(tick, 58);
      };
      tick();
    };
    const next = () => {
      if (!alive) return;
      if (!card.matches(":hover")) run();
      auto = setTimeout(next, 3800);
    };
    btn.addEventListener("click", run);
    run();
    auto = setTimeout(next, 3800);
    return () => {
      alive = false;
      clearTimeout(auto);
      clearTimeout(timer);
      btn.removeEventListener("click", run);
      text.textContent = full;
      text.classList.add("done");
    };
  }
});

define("stagger", {
  play(card) {
    const row = card.querySelector(".stagger-row");
    const btn = card.querySelector(".stagger-replay");
    let alive = true, auto = 0;
    const run = () => {
      row.classList.remove("play");
      void row.offsetWidth;
      row.classList.add("play");
    };
    const next = () => {
      if (!alive) return;
      if (!card.matches(":hover")) run();
      auto = setTimeout(next, 2600);
    };
    btn.addEventListener("click", run);
    run();
    auto = setTimeout(next, 2600);
    return () => {
      alive = false;
      clearTimeout(auto);
      btn.removeEventListener("click", run);
      row.classList.remove("play");
      row.classList.add("play");
    };
  }
});

define("marq", {
  play(card) {
    const track = card.querySelector(".marq-track");
    let alive = true, hover = false, raf = 0, last = 0, x = 0, half = 0;
    const measure = () => { half = track.scrollWidth / 2; };
    const loop = (now) => {
      if (!alive) return;
      if (!last) last = now;
      const dt = Math.min(48, now - last);
      last = now;
      if (half && !hover) {
        x -= dt * 0.028;
        if (x <= -half) x += half;
        track.style.transform = "translate3d(" + x.toFixed(2) + "px,0,0)";
      }
      raf = requestAnimationFrame(loop);
    };
    const enter = () => { hover = true; };
    const leave = () => { hover = false; };
    track.addEventListener("pointerenter", enter);
    track.addEventListener("pointerleave", leave);
    measure();
    addEventListener("resize", measure);
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      removeEventListener("resize", measure);
      track.removeEventListener("pointerenter", enter);
      track.removeEventListener("pointerleave", leave);
      track.style.transform = "";
    };
  }
});

define("spring", {
  play(card) {
    const btn = card.querySelector(".spring-box");
    let alive = true, auto = 0;
    const run = () => {
      btn.classList.toggle("pop");
      btn.textContent = btn.classList.contains("pop") ? "BACK" : "SPRING";
    };
    const next = () => {
      if (!alive) return;
      if (!card.matches(":hover")) run();
      auto = setTimeout(next, 2200);
    };
    btn.addEventListener("click", run);
    run();
    auto = setTimeout(next, 2200);
    return () => {
      alive = false;
      clearTimeout(auto);
      btn.removeEventListener("click", run);
      btn.classList.remove("pop");
      btn.textContent = "SPRING";
    };
  }
});

define("ease", {
  play(card) {
    const stage = card.querySelector(".fx-stage");
    const btn = card.querySelector(".ease-replay");
    let alive = true, hold = 0, auto = 0;
    const run = () => {
      stage.classList.remove("run");
      void stage.offsetWidth;
      stage.classList.add("run");
      clearTimeout(hold);
      hold = setTimeout(() => stage.classList.remove("run"), 1500);
    };
    const next = () => {
      if (!alive) return;
      if (!card.matches(":hover")) run();
      auto = setTimeout(next, 2400);
    };
    btn.addEventListener("click", run);
    run();
    auto = setTimeout(next, 2400);
    return () => {
      alive = false;
      clearTimeout(hold);
      clearTimeout(auto);
      btn.removeEventListener("click", run);
      stage.classList.remove("run");
    };
  }
});

define("liquid", {
  play(card) {
    const nav = card.querySelector(".liquid-nav");
    const pill = nav.querySelector(".liquid-pill");
    const tabs = Array.from(nav.querySelectorAll("button"));
    const step = Math.max(1, tabs[1].offsetLeft - tabs[0].offsetLeft);
    let alive = true, auto = 0, i = 0, hold = 0;
    const pick = (n) => {
      tabs.forEach((t, k) => t.classList.toggle("on", k === n));
      pill.style.setProperty("--lx", (n * step).toFixed(0) + "px");
      pill.classList.remove("moving");
      void pill.offsetWidth;
      pill.classList.add("moving");
      clearTimeout(hold);
      hold = setTimeout(() => pill.classList.remove("moving"), 400);
    };
    const click = (e) => pick(tabs.indexOf(e.currentTarget));
    tabs.forEach((t) => t.addEventListener("click", click));
    const next = () => {
      if (!alive) return;
      if (!card.matches(":hover")) { i = (i + 1) % tabs.length; pick(i); }
      auto = setTimeout(next, 1900);
    };
    pick(0);
    auto = setTimeout(next, 1900);
    return () => {
      alive = false;
      clearTimeout(auto);
      clearTimeout(hold);
      tabs.forEach((t) => t.removeEventListener("click", click));
      pick(0);
    };
  }
});

define("expand", {
  play(card) {
    const trigger = card.querySelector(".expand-trigger");
    const panel = card.querySelector(".expand-panel");
    const close = card.querySelector(".expand-close");
    let alive = true, auto = 0;
    const set = (on, focus) => {
      panel.classList.toggle("open", on);
      trigger.setAttribute("aria-expanded", on ? "true" : "false");
      if (focus) (on ? close : trigger).focus({ preventScroll: true });
    };
    const onOpen = () => set(true, true);
    const onClose = () => set(false, true);
    const next = () => {
      if (!alive) return;
      if (!card.matches(":hover")) set(!panel.classList.contains("open"), false);
      auto = setTimeout(next, 3200);
    };
    trigger.addEventListener("click", onOpen);
    close.addEventListener("click", onClose);
    auto = setTimeout(next, 1800);
    return () => {
      alive = false;
      clearTimeout(auto);
      trigger.removeEventListener("click", onOpen);
      close.removeEventListener("click", onClose);
      set(false, false);
    };
  }
});

define("dockmag", {
  play(card) {
    const stage = card.querySelector(".fx-stage");
    const btns = Array.from(stage.querySelectorAll(".dock-lab button"));
    let manual = 0, raf = 0, alive = true, t0 = performance.now();
    const paint = (x) => {
      btns.forEach((btn) => {
        const r = btn.getBoundingClientRect();
        const d = Math.abs(x - (r.left + r.width / 2));
        const s = Math.max(1, 1.22 - d / 130);
        btn.style.setProperty("--s", s.toFixed(3));
        btn.style.setProperty("--y", (-(s - 1) * 16).toFixed(1) + "px");
      });
    };
    const move = (e) => { manual = performance.now(); paint(e.clientX); };
    const loop = (now) => {
      if (!alive) return;
      if (now - manual > 2000) {
        const r = stage.getBoundingClientRect();
        const p = (now - t0) / 2600 * Math.PI * 2;
        paint(r.left + r.width * 0.5 + Math.sin(p) * r.width * 0.36);
      }
      raf = requestAnimationFrame(loop);
    };
    const out = () => {
      btns.forEach((b) => { b.style.setProperty("--s", "1"); b.style.setProperty("--y", "0px"); });
    };
    stage.addEventListener("pointermove", move, { passive: true });
    stage.addEventListener("pointerleave", out);
    raf = requestAnimationFrame(loop);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", out);
      out();
    };
  }
});

define("press", {
  play(card) {
    const btn = card.querySelector(".press-lab");
    let alive = true, auto = 0, down = 0, free = 0;
    const cycle = () => {
      if (!alive) return;
      if (!card.matches(":hover")) {
        btn.classList.add("down");
        down = setTimeout(() => {
          btn.classList.remove("down");
          btn.classList.add("free");
          free = setTimeout(() => btn.classList.remove("free"), 320);
        }, 380);
      }
      auto = setTimeout(cycle, 1900);
    };
    const onDown = () => btn.classList.add("down");
    const onUp = () => btn.classList.remove("down");
    btn.addEventListener("pointerdown", onDown);
    addEventListener("pointerup", onUp);
    addEventListener("pointercancel", onUp);
    cycle();
    return () => {
      alive = false;
      clearTimeout(auto);
      clearTimeout(down);
      clearTimeout(free);
      btn.removeEventListener("pointerdown", onDown);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onUp);
      btn.classList.remove("down", "free");
    };
  }
});

define("toggle", {
  play(card) {
    const btn = card.querySelector(".toggle-lab");
    const copy = btn.querySelector(".toggle-copy");
    let alive = true, auto = 0;
    const run = () => {
      const on = !btn.classList.contains("on");
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      copy.textContent = on ? "ON" : "OFF";
    };
    const next = () => {
      if (!alive) return;
      if (!card.matches(":hover")) run();
      auto = setTimeout(next, 1900);
    };
    btn.addEventListener("click", run);
    auto = setTimeout(next, 1900);
    return () => {
      alive = false;
      clearTimeout(auto);
      btn.removeEventListener("click", run);
      btn.classList.remove("on");
      btn.setAttribute("aria-pressed", "false");
      copy.textContent = "OFF";
    };
  }
});

// 21 个 id 必须一一对应；漏一个就当场报错，不能悄悄少演示。
const missing = effects.filter(([id]) => !demos.has(id)).map(([id]) => id);
if (missing.length) throw new Error("Motion Lab 缺演示：" + missing.join(","));

// 进入视口才启动，离开即停；用户往下滚，后面的卡才开始动。
const visible = new Set();
const io = "IntersectionObserver" in window ? new IntersectionObserver((rows) => {
  rows.forEach((en) => {
    const id = en.target.dataset.fx;
    if (en.isIntersecting && en.intersectionRatio >= 0.3) {
      visible.add(id);
      start(id);
    } else {
      visible.delete(id);
      stop(id);
    }
  });
}, { threshold: [0.3, 0.6], rootMargin: "0px 0px -6% 0px" }) : null;
cards.forEach((el) => io ? io.observe(el) : start(el.dataset.fx));

// 卡片右上角的 ↻ 是给用户手动重播用的，不改变自动节奏。
grid.addEventListener("click", (e) => {
  const b = e.target.closest("[data-replay]");
  if (!b) return;
  restart(b.dataset.replay);
});

// 减少动效时，先把终态铺好；用户点“强制播放”后才真正开演。
const reduceNote = document.querySelector("[data-reduce-note]");
const forceBtn = document.querySelector("[data-force]");

const settle = () => {
  cards.forEach((card) => {
    const typeText = card.querySelector(".type-text");
    const countNum = card.querySelector(".count-num");
    const scrambleText = card.querySelector(".scramble-text");
    if (typeText) { typeText.textContent = typeText.dataset.full; typeText.classList.add("done"); }
    if (countNum) countNum.firstChild.nodeValue = "25";
    if (scrambleText) scrambleText.textContent = scrambleText.dataset.full;
    card.querySelectorAll(".reveal-item").forEach((n) => n.classList.add("in"));
    const stagger = card.querySelector(".stagger-row");
    if (stagger) stagger.classList.add("play");
    const stage = card.querySelector(".fx-stage");
    if (stage) stage.scrollTop = 0;
  });
};

const syncVisible = () => {
  cards.forEach((card) => {
    const r = card.getBoundingClientRect();
    const id = card.dataset.fx;
    const inView = r.top < innerHeight * 0.94 && r.bottom > 0;
    if (!inView) { visible.delete(id); stop(id); }
    else if (!reduced()) { visible.add(id); start(id); }
  });
};

const applyMode = () => {
  const forced = document.documentElement.classList.contains("force");
  if (reduceNote) reduceNote.hidden = !(media && media.matches);
  if (forceBtn) forceBtn.textContent = forced ? "恢复系统设置" : "强制播放";
  if (reduced()) {
    cards.forEach((card) => stop(card.dataset.fx));
    settle();
  } else {
    syncVisible();
  }
};

if (reduceNote && media && media.matches) reduceNote.hidden = false;
if (media) {
  const onChange = () => {
    document.documentElement.classList.remove("force");
    applyMode();
  };
  if (media.addEventListener) media.addEventListener("change", onChange);
  else if (media.addListener) media.addListener(onChange);
}
if (forceBtn) forceBtn.addEventListener("click", () => {
  document.documentElement.classList.toggle("force");
  applyMode();
});
applyMode();
