"use strict";

// 特权层：把动作投进 Gecko 自己的事件管线。
//
// 为什么需要它：content script 里 el.dispatchEvent(new MouseEvent(...)) 造出来的事件
// isTrusted 恒为 false。站点只要看这一位就能分辨"人点的"和"脚本点的"，然后丢掉输入
// （爱奇艺搜索框就是这样：type + Enter 没反应，click 搜索按钮才有）。这一层走
// nsIDOMWindowUtils，事件从 widget 层发出去，isTrusted 为 true，站点分辨不出来。
//
// 进这一层的代价：扩展变成"特权扩展"，需要
//   xpinstall.signatures.required = false
//   extensions.experiments.enabled   = true
// 两条 about:config，且不能上 AMO 分发。所以它是**增强**不是**前提**：
// 拿不到就返回 {ok:false, why}，上层照原样降级到合成事件，并如实说降级了。

const { ExtensionCommon } = (() => {
  // Firefox 115+ 移除了 ChromeUtils.import，只留 importESModule；
  // 老一点的版本反过来。两条都试，不猜。
  try {
    return ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
  } catch (e) {
    return ChromeUtils.import("resource://gre/modules/ExtensionCommon.jsm");
  }
})();

// 修饰键位掩码，和 Gecko 的 MODIFIER_* 一致。只暴露用得到的那几个。
const MOD = { shift: 1 << 1, control: 1 << 2, alt: 1 << 3, meta: 1 << 4 };

this.xenoTrusted = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    const { tabManager } = context.extension;

    // 拿这个标签页的 contentWindow。拿不到就是拿不到，不编。
    const windowOf = (tabId) => {
      let tab = null;
      try { tab = tabManager.get(tabId); } catch (e) { return [null, "标签页 " + tabId + " 不在了"]; }
      if (!tab) return [null, "标签页 " + tabId + " 不在了"];
      const browser = tab.browser || (tab.nativeTab && tab.nativeTab.linkedBrowser) || null;
      if (!browser) return [null, "这个标签页上没有 <browser>"];
      const win = browser.contentWindow;
      if (!win) return [null, "标签页还没加载完（contentWindow 为空）"];
      if (!win.windowUtils) return [null, "这个窗口没有 windowUtils，投不进去"];
      return [win, ""];
    };

    const done = (why) => ({ ok: !why, why: why || "" });

    return {
      xenoTrusted: {
        async mouse(tabId, x, y, button, count, modifiers) {
          const [win, why] = windowOf(tabId);
          if (!win) return done(why);
          try {
            const u = win.windowUtils;
            const bx = Number(x) || 0;
            const by = Number(y) || 0;
            const btn = button == null ? 0 : Number(button);
            const n = count == null ? 1 : Math.max(1, Number(count));
            const mods = modifiers == null ? 0 : Number(modifiers);
            // 参数顺序照 nsIDOMWindowUtils 的签名：
            // (type, x, y, button, clickCount, modifiers, ignoreRootScrollFrame,
            //  pressure, inputSource, isDOMEventSynthesized, isWidgetEventSynthesized,
            //  buttons, identifier)
            // isWidgetEventSynthesized=true 是 isTrusted 的来源，不能省。
            const send = (type, buttons) => u.sendMouseEvent(
              type, bx, by, btn, n, mods, true, 0,
              win.MouseEvent ? win.MouseEvent.MOZ_SOURCE_MOUSE : 1,
              false, true, buttons, 0,
            );
            // 顺序不能反：先 move（悬停态/浮层要它），再 down，再 up。
            send("mousemove", 0);
            send("mousedown", 1 << btn);
            send("mouseup", 0);
            // 部分站点只认 click（在 down/up 之间做过 preventDefault 的会吞掉合成 click），
            // 这里显式补一次；真的被吞了也不影响，重复的 click 不会重复触发提交。
            send("click", 0);
            return done("");
          } catch (e) {
            return done("投鼠标失败：" + String((e && e.message) || e));
          }
        },

        async key(tabId, keyCode, charCode, modifiers) {
          const [win, why] = windowOf(tabId);
          if (!win) return done(why);
          try {
            const u = win.windowUtils;
            const code = Number(keyCode) || 0;
            const ch = charCode == null ? 0 : Number(charCode);
            const mods = modifiers == null ? 0 : Number(modifiers);
            // keydown 必须带 charCode=0 才是"按键按下"；带字符码会变成输入。
            u.sendKeyEvent("keydown", code, 0, mods);
            if (ch) u.sendKeyEvent("keypress", code, ch, mods);
            u.sendKeyEvent("keyup", code, 0, mods);
            return done("");
          } catch (e) {
            return done("投按键失败：" + String((e && e.message) || e));
          }
        },

        async text(tabId, text) {
          const [win, why] = windowOf(tabId);
          if (!win) return done(why);
          const s = String(text == null ? "" : text);
          if (!s) return done("");
          try {
            const u = win.windowUtils;
            // 逐字符走 keypress：这样 beforeinput/input 都是可信的，
            // 富文本编辑器（contenteditable）才会更新自己的模型。
            for (const ch of s) {
              const code = ch.codePointAt(0);
              u.sendKeyEvent("keydown", 0, code, 0);
              u.sendKeyEvent("keypress", 0, code, 0);
              u.sendKeyEvent("keyup", 0, code, 0);
            }
            return done("");
          } catch (e) {
            return done("投文字失败：" + String((e && e.message) || e));
          }
        },

        async probe(tabId) {
          const [win, why] = windowOf(tabId);
          if (!win) return { ok: false, why, hasUtils: false, url: "" };
          return {
            ok: true,
            why: "",
            hasUtils: !!win.windowUtils,
            url: String((win.location && win.location.href) || ""),
          };
        },
      },
    };
  }
};
