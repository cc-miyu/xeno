// 02 Scroll Reveal：设置项进入抽屉视口才浮现；同一项只播一次。
export function createReveal({ bodyEl, getFields, win }) {
  let revealStarted = false;
  let io = null;
  const startReveal = () => {
    if (revealStarted) return;
    revealStarted = true;
    const fields = getFields();
    const still = !!(win && win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (still || typeof win.IntersectionObserver !== "function") {
      fields.forEach((f) => f.classList.add("sr-in"));
      return;
    }
    fields.forEach((f) => f.classList.add("sr"));
    io = new win.IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        en.target.classList.add("sr-in");
        io.unobserve(en.target);
      });
    }, { root: bodyEl, threshold: 0.3, rootMargin: "0px 0px -10% 0px" });
    fields.forEach((f) => io.observe(f));
  };
  return startReveal;
}
