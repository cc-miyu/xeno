export function createJelly(q) {
  const jellyOf = (k) => q('[data-k="' + k + '"]');
  let showThink = true;
  let thinkOn = false;
  let prewarmOn = true;
  let localFastOn = true;
  const paintJelly = (btn, on) => {
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-checked", on ? "true" : "false");
  };
  const setJelly = (on) => { showThink = on !== false; paintJelly(jellyOf("showThink"), showThink); };
  const setThink = (on) => { thinkOn = on === true; paintJelly(jellyOf("think"), thinkOn); };
  const setPrewarm = (on) => { prewarmOn = on !== false; paintJelly(jellyOf("prewarm"), prewarmOn); };
  const setLocalFast = (on) => { localFastOn = on !== false; paintJelly(jellyOf("localFast"), localFastOn); };
  jellyOf("showThink").addEventListener("click", () => setJelly(!showThink));
  jellyOf("think").addEventListener("click", () => setThink(!thinkOn));
  jellyOf("prewarm").addEventListener("click", () => setPrewarm(!prewarmOn));
  jellyOf("localFast").addEventListener("click", () => setLocalFast(!localFastOn));
  const jelly = {
    get showThink() { return showThink; },
    get thinkOn() { return thinkOn; },
    get prewarmOn() { return prewarmOn; },
    get localFastOn() { return localFastOn; },
    setJelly, setThink, setPrewarm, setLocalFast,
  };
  return jelly;
}
