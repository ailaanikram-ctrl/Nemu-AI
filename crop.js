'use strict';

export function clampRect(rect, bounds, ratio) {
  let { x, y, w, h } = rect;
  const min = 48;
  if (ratio) h = w / ratio;
  w = Math.max(min, Math.min(w, bounds.w));
  h = Math.max(min, Math.min(h, bounds.h));
  if (ratio) h = w / ratio;
  if (ratio && h < min) { h = min; w = h * ratio; }
  x = Math.max(0, Math.min(x, bounds.w - w));
  y = Math.max(0, Math.min(y, bounds.h - h));
  return { x, y, w, h };
}

export function openCrop(file, ratio) {
  return new Promise((resolve) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = (e) => { img.src = e.target.result; };
    reader.readAsDataURL(file);

    img.onload = () => {
      const overlay = document.createElement('div');
      overlay.className = 'crop-overlay';
      overlay.innerHTML = `
        <div class="crop-stage" id="cropStage">
          <canvas id="cropCanvas"></canvas>
          <div class="crop-dim" id="cropDimT"></div><div class="crop-dim" id="cropDimB"></div>
          <div class="crop-dim" id="cropDimL"></div><div class="crop-dim" id="cropDimR"></div>
          <div class="crop-frame" id="cropFrame">
            <div class="crop-grid"></div>
            <div class="crop-handle e-n" data-h="n"></div><div class="crop-handle e-s" data-h="s"></div>
            <div class="crop-handle e-w" data-h="w"></div><div class="crop-handle e-e" data-h="e"></div>
            <div class="crop-handle e-nw" data-h="nw"></div><div class="crop-handle e-ne" data-h="ne"></div>
            <div class="crop-handle e-sw" data-h="sw"></div><div class="crop-handle e-se" data-h="se"></div>
          </div>
        </div>
        <div class="crop-chips">
          <button type="button" class="crop-chip selected" data-ratio="card">Kad</button>
          <button type="button" class="crop-chip" data-ratio="free">Bebas</button>
          <button type="button" class="crop-chip" data-ratio="square">Segi empat</button>
        </div>
        <div class="crop-actions">
          <button type="button" class="btn ghost" id="cropCancel">Batal</button>
          <button type="button" class="btn ghost" id="cropReset">Set Semula</button>
          <button type="button" class="btn primary" id="cropDone">Siap</button>
        </div>`;
      document.body.appendChild(overlay);

      const stage = overlay.querySelector('#cropStage');
      const canvas = overlay.querySelector('#cropCanvas');
      const frame = overlay.querySelector('#cropFrame');
      const ctx = canvas.getContext('2d');

      const sw = stage.clientWidth, sh = stage.clientHeight;
      const scale = Math.min(sw / img.width, sh / img.height);
      const dw = img.width * scale, dh = img.height * scale;
      canvas.width = dw; canvas.height = dh;
      canvas.style.left = `${(sw - dw) / 2}px`;
      canvas.style.top = `${(sh - dh) / 2}px`;
      ctx.drawImage(img, 0, 0, dw, dh);
      const bounds = { x: (sw - dw) / 2, y: (sh - dh) / 2, w: dw, h: dh };

      let curRatio = ratio || 1;
      let freeMode = false;
      const initW = Math.min(bounds.w, bounds.h * curRatio);
      let rect = { x: 0, y: 0, w: initW, h: initW / curRatio };
      rect.x = (bounds.w - rect.w) / 2; rect.y = (bounds.h - rect.h) / 2;

      const relBounds = { w: bounds.w, h: bounds.h };

      function draw() {
        frame.style.left = `${bounds.x + rect.x}px`;
        frame.style.top = `${bounds.y + rect.y}px`;
        frame.style.width = `${rect.w}px`;
        frame.style.height = `${rect.h}px`;
        const d = overlay;
        d.querySelector('#cropDimT').style.cssText = `left:${bounds.x}px;top:${bounds.y}px;width:${bounds.w}px;height:${rect.y}px`;
        d.querySelector('#cropDimB').style.cssText = `left:${bounds.x}px;top:${bounds.y + rect.y + rect.h}px;width:${bounds.w}px;height:${bounds.h - rect.y - rect.h}px`;
        d.querySelector('#cropDimL').style.cssText = `left:${bounds.x}px;top:${bounds.y + rect.y}px;width:${rect.x}px;height:${rect.h}px`;
        d.querySelector('#cropDimR').style.cssText = `left:${bounds.x + rect.x + rect.w}px;top:${bounds.y + rect.y}px;width:${bounds.w - rect.x - rect.w}px;height:${rect.h}px`;
      }
      draw();

      function onDrag(handle, e0) {
        const startX = e0.clientX, startY = e0.clientY;
        const start = { ...rect };
        const move = (e) => {
          const dx = e.clientX - startX, dy = e.clientY - startY;
          let r = { ...start };
          if (handle === 'move') { r.x = start.x + dx; r.y = start.y + dy; }
          else {
            if (handle.includes('e')) r.w = start.w + dx;
            if (handle.includes('w')) { r.w = start.w - dx; r.x = start.x + dx; }
            if (handle.includes('s')) r.h = start.h + dy;
            if (handle.includes('n')) { r.h = start.h - dy; r.y = start.y + dy; }
          }
          rect = clampRect(r, relBounds, freeMode ? null : curRatio);
          draw();
        };
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }

      frame.addEventListener('pointerdown', (e) => {
        const h = e.target.dataset.h;
        e.target.setPointerCapture?.(e.pointerId);
        onDrag(h || 'move', e);
      });

      overlay.querySelectorAll('.crop-chip').forEach((chip) => {
        chip.onclick = () => {
          overlay.querySelectorAll('.crop-chip').forEach((c) => c.classList.remove('selected'));
          chip.classList.add('selected');
          const kind = chip.dataset.ratio;
          freeMode = kind === 'free';
          curRatio = kind === 'square' ? 1 : (ratio || 1);
          if (!freeMode) rect = clampRect(rect, relBounds, curRatio);
          draw();
        };
      });

      const cleanup = (result) => { overlay.remove(); resolve(result); };

      overlay.querySelector('#cropCancel').onclick = () => cleanup(null);
      overlay.querySelector('#cropReset').onclick = () => {
        const w = Math.min(bounds.w, bounds.h * curRatio);
        rect = { x: (bounds.w - w) / 2, y: (bounds.h - (w / curRatio)) / 2, w, h: w / curRatio };
        draw();
      };
      overlay.querySelector('#cropDone').onclick = () => {
        const sx = rect.x / scale, sy = rect.y / scale, sWpx = rect.w / scale, sHpx = rect.h / scale;
        let outW = sWpx, outH = sHpx;
        const longest = Math.max(outW, outH);
        if (longest > 1200) { const s = 1200 / longest; outW *= s; outH *= s; }
        const out = document.createElement('canvas');
        out.width = outW; out.height = outH;
        out.getContext('2d').drawImage(img, sx, sy, sWpx, sHpx, 0, 0, outW, outH);
        cleanup(out.toDataURL('image/jpeg', 0.85));
      };
    };
  });
}
