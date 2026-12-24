// Each editor owns its own first tap. A touch may focus the editor before click.
type Tap = {
  from: string;
  raw: string;
  x: number;
  y: number;
  time: number;
};

export function doubleTap(
  root: HTMLElement,
  editing: () => boolean,
  blocked: () => boolean,
  open: (anchor: HTMLElement) => void,
) {
  const doc = root.ownerDocument;
  let first: Tap | undefined;
  let current: Tap | undefined;
  const cancel = () => {
    first = current = undefined;
  };
  function target(e: TouchEvent) {
    const node = e.target as Node;
    const target = node.nodeType === 3 ? node.parentElement : (node as Element);
    const el = target?.closest?.<HTMLElement>(".bp-ref[data-bp-from]");
    return el && root.contains(el) ? el : null;
  }
  function start(e: TouchEvent) {
    const el = target(e);
    if (!el || current || e.touches.length !== 1 || blocked()) return cancel();
    const t = e.touches[0];
    current = {
      from: el.dataset.bpFrom!,
      raw: el.dataset.bpRaw!,
      x: t.clientX,
      y: t.clientY,
      time: e.timeStamp,
    };
    if (
      first &&
      (current.time - first.time > 300 ||
        current.from !== first.from ||
        current.raw !== first.raw ||
        Math.hypot(current.x - first.x, current.y - first.y) > 20)
    ) {
      first = undefined;
    }
    // The first tap may take focus. Only check pre-existing focus at the start.
    if (!first && editing()) cancel();
  }
  function moved(t: Touch) {
    return (
      current && Math.hypot(t.clientX - current.x, t.clientY - current.y) > 10
    );
  }
  function move(e: TouchEvent) {
    if (e.touches.length !== 1 || moved(e.touches[0])) cancel();
  }
  function end(e: TouchEvent) {
    const el = target(e);
    if (
      !current ||
      !el ||
      e.touches.length ||
      e.changedTouches.length !== 1 ||
      moved(e.changedTouches[0]) ||
      e.timeStamp - current.time > 300 ||
      el.dataset.bpFrom !== current.from ||
      el.dataset.bpRaw !== current.raw ||
      blocked()
    )
      return cancel();
    if (!first) {
      first = current;
      current = undefined;
      return;
    }
    cancel();
    // Leave the first tap native. Only consume the completed second tap.
    if (e.cancelable) e.preventDefault();
    root.blur();
    if (el.isConnected) open(el);
  }
  doc.addEventListener("touchstart", start, { capture: true, passive: true });
  root.addEventListener("touchmove", move, { capture: true, passive: true });
  root.addEventListener("touchend", end, { capture: true, passive: false });
  const interrupts = [
    "touchcancel",
    "compositionstart",
    "beforeinput",
    "keydown",
    "contextmenu",
  ];
  for (const type of interrupts) root.addEventListener(type, cancel, true);
  return {
    cancel,
    destroy() {
      cancel();
      doc.removeEventListener("touchstart", start, true);
      root.removeEventListener("touchmove", move, true);
      root.removeEventListener("touchend", end, true);
      for (const type of interrupts)
        root.removeEventListener(type, cancel, true);
    },
  };
}
