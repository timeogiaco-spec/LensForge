// Lumix Studio - visionneuse zoomable (molette = zoom sous la souris, glisser = deplacer,
// double-clic = ajuster / 100 %)
"use strict";

class ZoomViewer {
  constructor(container, opts = {}) {
    this.box = container;
    this.box.classList.add("zv");
    this.img = document.createElement("img");
    this.img.draggable = false;
    this.label = document.createElement("div");
    this.label.className = "zv-label";
    this.box.append(this.img, this.label);
    this.s = 1; this.x = 0; this.y = 0; this.maxScale = opts.maxScale || 32;
    // affichage lisse par defaut ; un clic sur le pourcentage bascule en "pixels" (controle fin)
    this.pixels = false;
    this.label.title = "Clic : basculer entre affichage lissé et pixels";
    this.label.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.label.addEventListener("dblclick", (e) => e.stopPropagation());
    this.label.addEventListener("click", (e) => { e.stopPropagation(); this.pixels = !this.pixels; this.apply(); });
    this.img.onload = () => { this.fit(); if (this.onload) this.onload(); };
    this.box.addEventListener("wheel", (e) => {
      if (!this.img.naturalWidth) return;
      e.preventDefault();
      const r = this.box.getBoundingClientRect();
      this.zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.2 : 1 / 1.2);
    }, { passive: false });
    let drag = null;
    this.box.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, ox: this.x, oy: this.y }; this.box.setPointerCapture(e.pointerId); this.box.classList.add("grab"); });
    this.box.addEventListener("pointermove", (e) => { if (drag) { this.x = drag.ox + e.clientX - drag.x; this.y = drag.oy + e.clientY - drag.y; this.apply(); } });
    const end = () => { drag = null; this.box.classList.remove("grab"); };
    this.box.addEventListener("pointerup", end);
    this.box.addEventListener("pointercancel", end);
    this.box.addEventListener("dblclick", (e) => {
      const r = this.box.getBoundingClientRect();
      if (this.s < this.fitScale() * 1.01) this.zoomAt(e.clientX - r.left, e.clientY - r.top, 1 / this.s);
      else this.fit();
    });
    new ResizeObserver(() => { if (this.img.naturalWidth && this.s <= this.fitScale() * 1.01) this.fit(); }).observe(this.box);
  }
  setSrc(url) { this.img.src = url; }
  clear() { this.img.removeAttribute("src"); this.label.textContent = ""; }
  fitScale() {
    const w = this.img.naturalWidth, h = this.img.naturalHeight;
    return w ? Math.min(this.box.clientWidth / w, this.box.clientHeight / h) : 1;
  }
  fit() {
    this.s = this.fitScale();
    this.x = (this.box.clientWidth - this.img.naturalWidth * this.s) / 2;
    this.y = (this.box.clientHeight - this.img.naturalHeight * this.s) / 2;
    this.apply();
  }
  zoomAt(px, py, f) {
    const ns = Math.max(this.fitScale() * 0.5, Math.min(this.maxScale, this.s * f));
    const k = ns / this.s;
    this.x = px - (px - this.x) * k;
    this.y = py - (py - this.y) * k;
    this.s = ns;
    this.apply();
  }
  apply() {
    this.img.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.s})`;
    this.img.classList.toggle("pix", this.pixels && this.s > 2);
    this.label.textContent = Math.round(this.s * 100) + " %" + (this.s > 1.5 ? (this.pixels ? " · pixels" : " · lissé") : "");
  }
}
