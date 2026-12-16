export function createLifecycle({ view, getMedia, live, setReduced, cancelAll }) {
  if (getMedia()) {
    const onMedia = (e) => setReduced(!!(e && e.matches));
    if (typeof getMedia().addEventListener === "function") getMedia().addEventListener("change", onMedia);
    else if (typeof getMedia().addListener === "function") getMedia().addListener(onMedia);
  }
  if (view && view.document && typeof view.document.addEventListener === "function") {
    view.document.addEventListener("visibilitychange", () => {
      if (view.document.hidden) cancelAll();
    });
  }
}
