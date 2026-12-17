import { useLayoutEffect, useRef } from "react";

// One fixed tooltip per window, including controls inside scrollable panels.
// Native pointer events also reach disabled buttons in the two WebViews.
export function Tooltip() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current!;
    const text = box.querySelector("span")!, keys = box.querySelector("kbd")!;
    let anchor: HTMLElement | null = null;
    let timer = 0;
    const changes = new MutationObserver(() => {
      if (!anchor?.isConnected || anchor.closest("[inert]") || anchor.dataset.tip !== text.textContent
        || (anchor.dataset.keys ?? "") !== keys.textContent) hide();
    });

    function hide() {
      clearTimeout(timer);
      changes.disconnect();
      if (anchor?.getAttribute("aria-describedby") === box.id) anchor.removeAttribute("aria-describedby");
      anchor = null;
      box.hidden = true;
    }

    // A long tip in a short window would be cut by max-height: widen it to the window first,
    // then step the font down, so the whole text stays readable.
    function fit() {
      box.style.maxWidth = box.style.fontSize = "";
      const limit = innerHeight - 16;
      if (box.scrollHeight <= limit) return;
      box.style.maxWidth = innerWidth - 16 + "px";
      for (let size = 12; box.scrollHeight > limit && size >= 10; size--) box.style.fontSize = size + "px";
    }

    function place(el: HTMLElement) {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top >= innerHeight) return hide();
      const gap = 8, w = box.offsetWidth, h = box.offsetHeight;
      const above = rect.top - gap - h;
      const y = rect.bottom + gap + h <= innerHeight - gap || above < gap ? rect.bottom + gap : above;
      const clamp = (n: number, max: number) => Math.max(gap, Math.min(n, max - gap));
      box.style.left = clamp(rect.left + (rect.width - w) / 2, innerWidth - w) + "px";
      box.style.top = clamp(y, innerHeight - h) + "px";
    }

    function show(el: HTMLElement) {
      if (!el.isConnected || !el.dataset.tip || el.closest("[inert]")) return hide();
      text.textContent = el.dataset.tip;
      keys.textContent = el.dataset.keys ?? "";
      keys.hidden = !keys.textContent;
      box.hidden = false;
      el.setAttribute("aria-describedby", box.id);
      changes.observe(document.body, { childList: true, subtree: true,
        attributeFilter: ["data-tip", "data-keys", "inert", "lang"] });
      fit();
      place(el);
    }

    function target(node: EventTarget | null) {
      if (!(node instanceof Element)) return null;
      const control = node.closest<HTMLElement>("[data-tip]") ?? node.closest("label")?.control;
      return control?.dataset.tip ? control : null;
    }
    function enter(e: PointerEvent | FocusEvent) {
      if ("buttons" in e && (e.buttons || e.pointerType === "touch")) return;
      const el = target(e.target);
      if (el === anchor) return;
      hide();
      if (!el || (el instanceof HTMLCanvasElement && e.type === "focusin" && !el.matches(":focus-visible"))) return;
      anchor = el;
      timer = window.setTimeout(() => show(el), e.type === "focusin" ? 120 : 260);
    }
    function leave(e: PointerEvent | FocusEvent) {
      if (target(e.target) === anchor && target(e.relatedTarget) !== anchor) hide();
    }
    const events = new AbortController();
    const options = { capture: true, signal: events.signal };
    document.addEventListener("pointerover", enter, options);
    document.addEventListener("pointerout", leave, options);
    document.addEventListener("focusin", enter, options);
    document.addEventListener("focusout", leave, options);
    // Focusing a control near an edge can schedule a scroll after focusin/pointerover.
    window.addEventListener("scroll", () => {
      if (anchor && !box.hidden) place(anchor);
    }, options);
    for (const event of ["pointerdown", "keydown", "resize", "blur"]) {
      window.addEventListener(event, hide, options);
    }
    return () => { events.abort(); hide(); };
  }, []);
  return <div hidden ref={ref} id="controlHelp" role="tooltip"><span/><kbd/></div>;
}
