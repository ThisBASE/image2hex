'use strict';
// ═══════════════════════════════════════════════════════════════
//  BITMAP FONT EDITOR — Image2Hex for ESP32 HUB75 LED Matrix
//  Supports: Simple uint8_t format + Adafruit GFXfont format
// ═══════════════════════════════════════════════════════════════

// ── Font state ─────────────────────────────────────────────────
const fontState = {
    name: 'MyFont',
    charWidth: 8,
    charHeight: 8,
    firstChar: 0x20,  // space
    lastChar: 0x7E,  // ~
    currentChar: 65,  // 'A'
    pixels: new Map(),     // charCode → Uint8Array(W*H)
    glyphSizes: new Map(), // charCode → {w, h}  (per-glyph override)
    tool: 'pencil',
    painting: false,
    paintValue: 1,
    zoom: 24,
};

const PICKER_COLS = 16;

// ── DOM refs ───────────────────────────────────────────────────
const fontSection = document.getElementById('font-section');
const canvasCharPicker = document.getElementById('canvas-char-picker');
const ctxPicker = canvasCharPicker.getContext('2d');
const canvasFontEdit = document.getElementById('canvas-font-edit');
const ctxFontEdit = canvasFontEdit.getContext('2d');
const canvasFontPreview = document.getElementById('canvas-font-preview');
const ctxFontPreview = canvasFontPreview.getContext('2d');
const fontCharInfo = document.getElementById('font-char-info');
const fontPreviewText = document.getElementById('font-preview-text');
const fontCodeBlock = document.getElementById('font-code-block');

// ── Open font editor ───────────────────────────────────────────
const btnOpenFontEditor = document.getElementById('btn-open-font-editor');
if (btnOpenFontEditor) {
    btnOpenFontEditor.addEventListener('click', () => {
        fontSection.style.display = '';
        fontSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        recalcZoom();
        renderAll();
        showToast('🔤 Font Editor đã sẵn sàng!');
    });
}

// ── Settings ───────────────────────────────────────────────────
document.getElementById('font-name').addEventListener('input', e => {
    fontState.name = e.target.value.replace(/[^a-zA-Z0-9_]/g, '_') || 'MyFont';
});

document.getElementById('font-width').addEventListener('change', e => {
    const v = Math.max(1, Math.min(32, parseInt(e.target.value) || 8));
    e.target.value = v;
    resizeFontChars(v, fontState.charHeight);
    recalcZoom(); renderAll();
});

document.getElementById('font-height').addEventListener('change', e => {
    const v = Math.max(1, Math.min(32, parseInt(e.target.value) || 8));
    e.target.value = v;
    resizeFontChars(fontState.charWidth, v);
    recalcZoom(); renderAll();
});

// Presets
document.querySelectorAll('.font-preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const [w, h] = btn.dataset.size.split('x').map(Number);
        document.getElementById('font-width').value = w;
        document.getElementById('font-height').value = h;
        resizeFontChars(w, h);
        recalcZoom(); renderAll();
        showToast(`📐 Preset ${w}×${h} đã áp dụng`);
    });
});

function resizeFontChars(newW, newH) {
    const oldW = fontState.charWidth, oldH = fontState.charHeight;
    fontState.charWidth = newW;
    fontState.charHeight = newH;
    for (const [code, oldPx] of fontState.pixels) {
        const newPx = new Uint8Array(newW * newH);
        for (let y = 0; y < Math.min(oldH, newH); y++)
            for (let x = 0; x < Math.min(oldW, newW); x++)
                newPx[y * newW + x] = oldPx[y * oldW + x];
        fontState.pixels.set(code, newPx);
    }
}

function recalcZoom(code) {
    const { w, h } = code !== undefined ? getCharDims(code) : { w: fontState.charWidth, h: fontState.charHeight };
    const maxPx = Math.min(360, window.innerWidth * 0.3);
    const zH = Math.floor(maxPx / h);
    const zW = Math.floor(maxPx / w);
    fontState.zoom = Math.max(4, Math.min(zH, zW, 36));
}

// ── Pixel helpers ──────────────────────────────────────────────
/** Returns effective {w, h} for a character (override or global). */
function getCharDims(code) {
    if (fontState.glyphSizes.has(code)) return fontState.glyphSizes.get(code);
    return { w: fontState.charWidth, h: fontState.charHeight };
}

/** Gets (or creates) the pixel buffer for a character using its effective dims. */
function getCharPixels(code) {
    const { w, h } = getCharDims(code);
    const needed = w * h;
    if (!fontState.pixels.has(code)) {
        fontState.pixels.set(code, new Uint8Array(needed));
    } else if (fontState.pixels.get(code).length !== needed) {
        // Dims changed — resize preserving top-left region
        const old = fontState.pixels.get(code);
        const oldDims = _storedDimsOf(code);
        const newPx = new Uint8Array(needed);
        for (let y = 0; y < Math.min(oldDims.h, h); y++)
            for (let x = 0; x < Math.min(oldDims.w, w); x++)
                newPx[y * w + x] = old[y * oldDims.w + x];
        fontState.pixels.set(code, newPx);
    }
    return fontState.pixels.get(code);
}

/** Cached dims based on actual buffer size (used for resize). */
function _storedDimsOf(code) {
    if (!fontState.pixels.has(code)) return getCharDims(code);
    const len = fontState.pixels.get(code).length;
    const { w } = getCharDims(code);
    return { w, h: len / w };
}

// ── Render all ─────────────────────────────────────────────────
function renderAll() {
    recalcZoom(fontState.currentChar);
    renderCharEditor();
    renderCharPicker();
    renderFontPreview();
    updateCharInfo();
    syncGlyphSizeInputs();
}

// ═══════════════════════════════════════════════════════════════
//  CHAR EDITOR (center panel)
// ═══════════════════════════════════════════════════════════════
function renderCharEditor() {
    const { zoom: Z, currentChar } = fontState;
    const { w: W, h: H } = getCharDims(currentChar);
    const pixels = getCharPixels(currentChar);

    canvasFontEdit.width = W * Z;
    canvasFontEdit.height = H * Z;

    // Background
    ctxFontEdit.fillStyle = '#0a0e1a';
    ctxFontEdit.fillRect(0, 0, W * Z, H * Z);

    // Pixels
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const on = pixels[y * W + x];
            ctxFontEdit.fillStyle = on ? 'rgba(99,179,237,1)' : 'rgba(26,32,44,1)';
            ctxFontEdit.fillRect(x * Z + 1, y * Z + 1, Z - 2, Z - 2);
        }
    }

    // Grid
    ctxFontEdit.strokeStyle = 'rgba(255,255,255,0.07)';
    ctxFontEdit.lineWidth = 0.5;
    for (let x = 0; x <= W; x++) {
        ctxFontEdit.beginPath();
        ctxFontEdit.moveTo(x * Z, 0); ctxFontEdit.lineTo(x * Z, H * Z); ctxFontEdit.stroke();
    }
    for (let y = 0; y <= H; y++) {
        ctxFontEdit.beginPath();
        ctxFontEdit.moveTo(0, y * Z); ctxFontEdit.lineTo(W * Z, y * Z); ctxFontEdit.stroke();
    }

    // Global baseline hint (dashed orange)
    const globalBaseLine = Math.floor(fontState.charHeight * 0.8);
    if (globalBaseLine < H) {
        ctxFontEdit.strokeStyle = 'rgba(246,173,85,0.3)';
        ctxFontEdit.lineWidth = 1;
        ctxFontEdit.setLineDash([4, 3]);
        ctxFontEdit.beginPath();
        ctxFontEdit.moveTo(0, globalBaseLine * Z);
        ctxFontEdit.lineTo(W * Z, globalBaseLine * Z);
        ctxFontEdit.stroke();
        ctxFontEdit.setLineDash([]);
    }

    // If glyph is taller than global, mark the global font height boundary
    if (H > fontState.charHeight) {
        ctxFontEdit.strokeStyle = 'rgba(252,129,129,0.35)';
        ctxFontEdit.lineWidth = 1;
        ctxFontEdit.setLineDash([2, 4]);
        ctxFontEdit.beginPath();
        ctxFontEdit.moveTo(0, fontState.charHeight * Z);
        ctxFontEdit.lineTo(W * Z, fontState.charHeight * Z);
        ctxFontEdit.stroke();
        ctxFontEdit.setLineDash([]);
    }
}

// ── Mouse events on char editor ────────────────────────────────
canvasFontEdit.addEventListener('mousedown', e => {
    e.preventDefault();
    const { px, py } = fontPixelCoord(e);
    if (!inFontBounds(px, py)) return;
    fontState.paintValue = e.button === 2 ? 0 : (fontState.tool === 'eraser' ? 0 : 1);
    fontState.painting = true;
    const { w: W } = getCharDims(fontState.currentChar);
    getCharPixels(fontState.currentChar)[py * W + px] = fontState.paintValue;
    renderCharEditor();
    updatePickerCell(fontState.currentChar);
    renderFontPreview();
});

canvasFontEdit.addEventListener('mousemove', e => {
    if (!fontState.painting) return;
    const { px, py } = fontPixelCoord(e);
    if (!inFontBounds(px, py)) return;
    const { w: W } = getCharDims(fontState.currentChar);
    getCharPixels(fontState.currentChar)[py * W + px] = fontState.paintValue;
    renderCharEditor();
    renderFontPreview();
});

window.addEventListener('mouseup', () => {
    if (fontState.painting) {
        fontState.painting = false;
        renderCharPicker(); // full picker refresh
    }
});
canvasFontEdit.addEventListener('contextmenu', e => e.preventDefault());

// Touch
canvasFontEdit.addEventListener('touchstart', e => {
    e.preventDefault();
    fontState.paintValue = 1; fontState.painting = true;
    const { px, py } = fontPixelCoord(e.touches[0]);
    if (inFontBounds(px, py)) {
        getCharPixels(fontState.currentChar)[py * fontState.charWidth + px] = fontState.paintValue;
        renderCharEditor();
    }
}, { passive: false });

canvasFontEdit.addEventListener('touchmove', e => {
    e.preventDefault();
    if (!fontState.painting) return;
    const { px, py } = fontPixelCoord(e.touches[0]);
    if (inFontBounds(px, py)) {
        getCharPixels(fontState.currentChar)[py * fontState.charWidth + px] = fontState.paintValue;
        renderCharEditor();
    }
}, { passive: false });

canvasFontEdit.addEventListener('touchend', () => {
    fontState.painting = false;
    renderCharPicker();
}, { passive: false });

function fontPixelCoord(e) {
    const rect = canvasFontEdit.getBoundingClientRect();
    const scaleX = canvasFontEdit.width / rect.width;
    const scaleY = canvasFontEdit.height / rect.height;
    return {
        px: Math.floor((e.clientX - rect.left) * scaleX / fontState.zoom),
        py: Math.floor((e.clientY - rect.top) * scaleY / fontState.zoom),
    };
}

function inFontBounds(px, py) {
    const { w, h } = getCharDims(fontState.currentChar);
    return px >= 0 && py >= 0 && px < w && py < h;
}

// ═══════════════════════════════════════════════════════════════
//  CHAR PICKER (left panel)
// ═══════════════════════════════════════════════════════════════
function renderCharPicker() {
    const { firstChar, lastChar, charWidth: W, charHeight: H } = fontState;
    const count = lastChar - firstChar + 1;
    const rows = Math.ceil(count / PICKER_COLS);
    const cellSize = Math.max(14, Math.min(22, Math.floor(288 / PICKER_COLS)));
    const cellH = Math.max(cellSize, Math.round(cellSize * H / Math.max(W, 1)));

    canvasCharPicker._cellW = cellSize;
    canvasCharPicker._cellH = cellH;

    canvasCharPicker.width = PICKER_COLS * cellSize;
    canvasCharPicker.height = rows * cellH;

    ctxPicker.fillStyle = '#0a0e1a';
    ctxPicker.fillRect(0, 0, canvasCharPicker.width, canvasCharPicker.height);

    for (let i = 0; i < count; i++) {
        const code = firstChar + i;
        const col = i % PICKER_COLS;
        const row = Math.floor(i / PICKER_COLS);
        const x0 = col * cellSize;
        const y0 = row * cellH;
        const isCur = code === fontState.currentChar;
        const hasPx = fontState.pixels.has(code);

        // Cell bg + border
        ctxPicker.fillStyle = isCur ? 'rgba(99,179,237,0.2)' : 'transparent';
        ctxPicker.fillRect(x0, y0, cellSize, cellH);
        ctxPicker.strokeStyle = isCur ? 'rgba(99,179,237,0.7)' : 'rgba(255,255,255,0.06)';
        ctxPicker.lineWidth = 0.5;
        ctxPicker.strokeRect(x0 + 0.5, y0 + 0.5, cellSize - 1, cellH - 1);

        if (hasPx) {
            // Draw glyph
            const pixels = fontState.pixels.get(code);
            const pw = (cellSize - 2) / W;
            const ph = (cellH - 2) / H;
            ctxPicker.fillStyle = isCur ? '#63b3ed' : '#8ab4f8';
            for (let py = 0; py < H; py++)
                for (let px = 0; px < W; px++)
                    if (pixels[py * W + px])
                        ctxPicker.fillRect(x0 + 1 + px * pw, y0 + 1 + py * ph, Math.max(1, pw - 0.5), Math.max(1, ph - 0.5));
        } else {
            // Show ASCII label
            ctxPicker.fillStyle = isCur ? 'rgba(99,179,237,0.7)' : 'rgba(255,255,255,0.18)';
            const fs = Math.max(7, cellSize - 6);
            ctxPicker.font = `${fs}px Inter, sans-serif`;
            ctxPicker.textAlign = 'center';
            ctxPicker.textBaseline = 'middle';
            if (code >= 0x21 && code <= 0x7E)
                ctxPicker.fillText(String.fromCharCode(code), x0 + cellSize / 2, y0 + cellH / 2);
        }
    }
}

function updatePickerCell(code) {
    // Fast single-cell update (during painting, avoid full redraw)
    const { firstChar, charWidth: W, charHeight: H } = fontState;
    const i = code - firstChar;
    const cellW = canvasCharPicker._cellW || 18;
    const cellH = canvasCharPicker._cellH || 18;
    const col = i % PICKER_COLS;
    const row = Math.floor(i / PICKER_COLS);
    const x0 = col * cellW;
    const y0 = row * cellH;
    const isCur = code === fontState.currentChar;

    ctxPicker.fillStyle = isCur ? 'rgba(99,179,237,0.2)' : '#0a0e1a';
    ctxPicker.fillRect(x0, y0, cellW, cellH);
    ctxPicker.strokeStyle = isCur ? 'rgba(99,179,237,0.7)' : 'rgba(255,255,255,0.06)';
    ctxPicker.lineWidth = 0.5;
    ctxPicker.strokeRect(x0 + 0.5, y0 + 0.5, cellW - 1, cellH - 1);

    if (fontState.pixels.has(code)) {
        const pixels = fontState.pixels.get(code);
        const pw = (cellW - 2) / W;
        const ph = (cellH - 2) / H;
        ctxPicker.fillStyle = isCur ? '#63b3ed' : '#8ab4f8';
        for (let py = 0; py < H; py++)
            for (let px = 0; px < W; px++)
                if (pixels[py * W + px])
                    ctxPicker.fillRect(x0 + 1 + px * pw, y0 + 1 + py * ph, Math.max(1, pw - 0.5), Math.max(1, ph - 0.5));
    }
}

canvasCharPicker.addEventListener('click', e => {
    const rect = canvasCharPicker.getBoundingClientRect();
    const scaleX = canvasCharPicker.width / rect.width;
    const scaleY = canvasCharPicker.height / rect.height;
    const cx = (e.clientX - rect.left) * scaleX;
    const cy = (e.clientY - rect.top) * scaleY;
    const cellW = canvasCharPicker._cellW || 18;
    const cellH = canvasCharPicker._cellH || 18;
    const col = Math.floor(cx / cellW);
    const row = Math.floor(cy / cellH);
    const idx = row * PICKER_COLS + col;
    const count = fontState.lastChar - fontState.firstChar + 1;
    if (idx >= 0 && idx < count) {
        fontState.currentChar = fontState.firstChar + idx;
        renderAll();
    }
});

// ═══════════════════════════════════════════════════════════════
//  FONT PREVIEW
// ═══════════════════════════════════════════════════════════════
function renderFontPreview() {
    const { firstChar, lastChar } = fontState;
    const GW = fontState.charWidth, GH = fontState.charHeight; // global dims
    const text = fontPreviewText.value || 'Hello!';
    const scale = 2;
    const gap = 1;
    const lineH = GH + 3; // baseline step uses global height
    const lines = text.split('\n');

    // Compute canvas width (use each char's own width)
    const lineWidths = lines.map(line =>
        line.split('').reduce((sum, ch) => {
            const code = ch.charCodeAt(0);
            if (code < firstChar || code > lastChar) return sum + (GW + gap);
            return sum + (getCharDims(code).w + gap);
        }, 0)
    );
    const maxW = Math.max(...lineWidths, 1);
    canvasFontPreview.width = maxW * scale + 2;
    canvasFontPreview.height = lines.length * lineH * scale + 2;

    ctxFontPreview.fillStyle = '#000';
    ctxFontPreview.fillRect(0, 0, canvasFontPreview.width, canvasFontPreview.height);

    lines.forEach((line, li) => {
        const y0 = li * lineH * scale + scale;
        let curX = scale;
        for (let ci = 0; ci < line.length; ci++) {
            const code = line.charCodeAt(ci);
            if (code < firstChar || code > lastChar) { curX += (GW + gap) * scale; continue; }
            const { w: W, h: H } = getCharDims(code);
            if (!fontState.pixels.has(code)) { curX += (W + gap) * scale; continue; }
            const pixels = fontState.pixels.get(code);
            ctxFontPreview.fillStyle = '#63b3ed';
            // Align bottom of glyph to global baseline (bottom of GH row)
            const yOff = (GH - H) * scale;
            for (let y = 0; y < H; y++)
                for (let x = 0; x < W; x++)
                    if (pixels[y * W + x])
                        ctxFontPreview.fillRect(curX + x * scale, y0 + yOff + y * scale, scale, scale);
            curX += (W + gap) * scale;
        }
    });
}
fontPreviewText.addEventListener('input', renderFontPreview);

// ── Char info display ──────────────────────────────────────────
function updateCharInfo() {
    const c = fontState.currentChar;
    const ch = c >= 0x20 && c <= 0x7E ? `'${String.fromCharCode(c)}'` : '';
    fontCharInfo.textContent = `${ch}  U+${c.toString(16).toUpperCase().padStart(4, '0')}  (dec ${c})`;
}

// ═══════════════════════════════════════════════════════════════
//  TOOLS
// ═══════════════════════════════════════════════════════════════
['font-tool-pencil', 'font-tool-eraser'].forEach(id => {
    document.getElementById(id).addEventListener('click', () => {
        document.querySelectorAll('.font-tool-btn').forEach(b => b.classList.remove('active'));
        document.getElementById(id).classList.add('active');
        fontState.tool = id.replace('font-tool-', '');
    });
});

// Keyboard shortcuts (when not in a text input)
document.addEventListener('keydown', e => {
    if (document.activeElement.tagName === 'INPUT' ||
        document.activeElement.tagName === 'TEXTAREA') return;
    if (fontSection.style.display === 'none') return;

    // Arrow keys → navigate chars
    if (e.key === 'ArrowRight' && fontState.currentChar < fontState.lastChar) { fontState.currentChar++; renderAll(); return; }
    if (e.key === 'ArrowLeft' && fontState.currentChar > fontState.firstChar) { fontState.currentChar--; renderAll(); return; }
    if (e.key === 'ArrowUp' && fontState.currentChar - PICKER_COLS >= fontState.firstChar) { fontState.currentChar -= PICKER_COLS; renderAll(); return; }
    if (e.key === 'ArrowDown' && fontState.currentChar + PICKER_COLS <= fontState.lastChar) { fontState.currentChar += PICKER_COLS; renderAll(); return; }

    // Type a char to jump to it
    if (e.key.length === 1) {
        const code = e.key.charCodeAt(0);
        if (code >= fontState.firstChar && code <= fontState.lastChar) {
            fontState.currentChar = code; renderAll();
        }
    }
});

// Navigation buttons
document.getElementById('font-btn-prev-char').addEventListener('click', () => {
    if (fontState.currentChar > fontState.firstChar) { fontState.currentChar--; renderAll(); }
});
document.getElementById('font-btn-next-char').addEventListener('click', () => {
    if (fontState.currentChar < fontState.lastChar) { fontState.currentChar++; renderAll(); }
});

// ── Per-glyph size override UI ────────────────────────────────
const glyphWidthInput = document.getElementById('glyph-width');
const glyphHeightInput = document.getElementById('glyph-height');
const glyphSizeHint = document.getElementById('glyph-size-hint');

function syncGlyphSizeInputs() {
    const code = fontState.currentChar;
    const { w, h } = getCharDims(code);
    glyphWidthInput.value = w;
    glyphHeightInput.value = h;
    const hasOverride = fontState.glyphSizes.has(code);
    glyphSizeHint.textContent = hasOverride
        ? `✦ override (global: ${fontState.charWidth}×${fontState.charHeight})`
        : '(= global)';
    document.getElementById('btn-glyph-size-reset').style.opacity = hasOverride ? '1' : '0.4';
}

function applyGlyphSizeOverride(newW, newH) {
    const code = fontState.currentChar;
    const { w: oldW, h: oldH } = getCharDims(code);
    if (newW === fontState.charWidth && newH === fontState.charHeight) {
        fontState.glyphSizes.delete(code);
    } else {
        fontState.glyphSizes.set(code, { w: newW, h: newH });
    }
    // Resize pixel buffer (getCharPixels handles this via dim mismatch)
    if (fontState.pixels.has(code)) {
        const old = fontState.pixels.get(code);
        const newPx = new Uint8Array(newW * newH);
        for (let y = 0; y < Math.min(oldH, newH); y++)
            for (let x = 0; x < Math.min(oldW, newW); x++)
                newPx[y * newW + x] = old[y * oldW + x];
        fontState.pixels.set(code, newPx);
    }
    renderAll();
}

glyphWidthInput.addEventListener('change', e => {
    const v = Math.max(1, Math.min(64, parseInt(e.target.value) || fontState.charWidth));
    e.target.value = v;
    const curH = getCharDims(fontState.currentChar).h;
    applyGlyphSizeOverride(v, curH);
});
glyphHeightInput.addEventListener('change', e => {
    const v = Math.max(1, Math.min(64, parseInt(e.target.value) || fontState.charHeight));
    e.target.value = v;
    const curW = getCharDims(fontState.currentChar).w;
    applyGlyphSizeOverride(curW, v);
});
document.getElementById('btn-glyph-size-reset').addEventListener('click', () => {
    const code = fontState.currentChar;
    fontState.glyphSizes.delete(code);
    // Resize buffer back to global
    if (fontState.pixels.has(code)) {
        const old = fontState.pixels.get(code);
        const W = fontState.charWidth, H = fontState.charHeight;
        const newPx = new Uint8Array(W * H);
        const oldW = Math.round(old.length / fontState.charHeight);
        for (let y = 0; y < Math.min(fontState.charHeight, old.length / oldW); y++)
            for (let x = 0; x < Math.min(W, oldW); x++)
                newPx[y * W + x] = old[y * oldW + x];
        fontState.pixels.set(code, newPx);
    }
    renderAll();
    showToast('↺ Reset về kích thước global');
});

// Clear glyph
document.getElementById('font-btn-clear').addEventListener('click', () => {
    const { w, h } = getCharDims(fontState.currentChar);
    fontState.pixels.set(fontState.currentChar, new Uint8Array(w * h));
    renderAll(); showToast('🗑️ Đã xóa ký tự');
});

// Fill glyph
document.getElementById('font-btn-fill').addEventListener('click', () => {
    const { w, h } = getCharDims(fontState.currentChar);
    fontState.pixels.set(fontState.currentChar, new Uint8Array(w * h).fill(1));
    renderAll();
});

// Invert
document.getElementById('font-btn-invert').addEventListener('click', () => {
    const px = getCharPixels(fontState.currentChar);
    for (let i = 0; i < px.length; i++) px[i] ^= 1;
    renderAll();
});

// Flip Horizontal
document.getElementById('font-btn-flip-h').addEventListener('click', () => {
    const { w: W, h: H } = getCharDims(fontState.currentChar);
    const px = getCharPixels(fontState.currentChar);
    const tmp = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) tmp[y * W + (W - 1 - x)] = px[y * W + x];
    fontState.pixels.set(fontState.currentChar, tmp);
    renderAll();
});

// Flip Vertical
document.getElementById('font-btn-flip-v').addEventListener('click', () => {
    const { w: W, h: H } = getCharDims(fontState.currentChar);
    const px = getCharPixels(fontState.currentChar);
    const tmp = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) tmp[(H - 1 - y) * W + x] = px[y * W + x];
    fontState.pixels.set(fontState.currentChar, tmp);
    renderAll();
});

// Shift (wrap)
function shiftChar(dx, dy) {
    const { charWidth: W, charHeight: H } = fontState;
    const px = getCharPixels(fontState.currentChar);
    const tmp = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
            tmp[((y + dy + H) % H) * W + (x + dx + W) % W] = px[y * W + x];
    fontState.pixels.set(fontState.currentChar, tmp);
    renderAll();
}
document.getElementById('font-btn-shift-up').addEventListener('click', () => shiftChar(0, -1));
document.getElementById('font-btn-shift-down').addEventListener('click', () => shiftChar(0, 1));
document.getElementById('font-btn-shift-left').addEventListener('click', () => shiftChar(-1, 0));
document.getElementById('font-btn-shift-right').addEventListener('click', () => shiftChar(1, 0));

// Copy previous char's pixels into current
document.getElementById('font-btn-copy-prev').addEventListener('click', () => {
    const prev = fontState.currentChar - 1;
    if (prev < fontState.firstChar) { showToast('⚠️ Đây là ký tự đầu tiên!'); return; }
    if (!fontState.pixels.has(prev)) { showToast('⚠️ Ký tự trước chưa có data'); return; }
    const src = fontState.pixels.get(prev);
    fontState.pixels.set(fontState.currentChar, new Uint8Array(src));
    renderAll();
    showToast(`⬆ Đã copy từ '${String.fromCharCode(prev)}'`);
});

// Import glyph from matrix canvas
document.getElementById('font-btn-import-glyph').addEventListener('click', () => {
    if (!canvasMatrix || canvasMatrix.width === 0) {
        showToast('⚠️ Chưa có ảnh trên Matrix!'); return;
    }
    const { charWidth: W, charHeight: H, currentChar } = fontState;
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = H;
    const tc = tmp.getContext('2d');
    tc.drawImage(canvasMatrix, 0, 0, W, H);
    const imgData = tc.getImageData(0, 0, W, H).data;
    const newPx = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
        const r = imgData[i * 4], g = imgData[i * 4 + 1], b = imgData[i * 4 + 2];
        newPx[i] = (0.299 * r + 0.587 * g + 0.114 * b) > 64 ? 1 : 0;
    }
    fontState.pixels.set(currentChar, newPx);
    renderAll();
    showToast(`📥 Import '${String.fromCharCode(currentChar)}' từ Matrix!`);
});

// ═══════════════════════════════════════════════════════════════
//  EXPORT
// ═══════════════════════════════════════════════════════════════
document.getElementById('btn-preview-font-code').addEventListener('click', () => {
    const code = generateFontCode();
    fontCodeBlock.textContent = code;
    fontCodeBlock.style.display = '';
    fontCodeBlock.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

document.getElementById('btn-export-font').addEventListener('click', () => {
    const code = generateFontCode();
    downloadFontFile(fontState.name + '.h', code);
    showToast('📥 Đã tải font ' + fontState.name + '.h');
});

document.getElementById('btn-copy-font-code').addEventListener('click', async () => {
    const code = generateFontCode();
    fontCodeBlock.textContent = code;
    fontCodeBlock.style.display = '';
    try {
        await navigator.clipboard.writeText(code);
        showToast('📋 Đã copy font code!');
    } catch { showToast('❌ Không thể copy, hãy copy thủ công!'); }
});

function downloadFontFile(name, content) {
    const blob = new Blob([content], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
}

function generateFontCode() {
    const fmt = document.getElementById('font-export-format').value;
    return fmt === 'gfx' ? generateGFXFont() : generateSimpleFont();
}

// ── Simple fixed-width format ──────────────────────────────────
function generateSimpleFont() {
    const { name, charWidth: GW, charHeight: GH, firstChar, lastChar } = fontState;
    const count = lastChar - firstChar + 1;
    const date = new Date().toLocaleString('vi-VN');
    // Determine max dims for the array declaration
    let maxW = GW, maxH = GH, hasOverride = false;
    for (let i = 0; i < count; i++) {
        const { w, h } = getCharDims(firstChar + i);
        if (w !== GW || h !== GH) hasOverride = true;
        if (w > maxW) maxW = w;
        if (h > maxH) maxH = h;
    }
    const useU16 = maxW > 8;
    const dtype = useU16 ? 'uint16_t' : 'uint8_t';
    const rowBits = useU16 ? 16 : 8;

    const lines = [
        `// ╔══════════════════════════════════════════════════════════╗`,
        `// ║       Bitmap Font — Generated by Image2Hex               ║`,
        `// ║       ESP32-HUB75-MatrixPanel-DMA Display Library        ║`,
        `// ╚══════════════════════════════════════════════════════════╝`,
        `// Font    : ${name}`,
        `// Size    : ${GW}×${GH} (global)${hasOverride ? `  — some glyphs have custom size` : ''}`,
        `// Range   : 0x${firstChar.toString(16).toUpperCase().padStart(2, '0')} – 0x${lastChar.toString(16).toUpperCase().padStart(2, '0')} (${count} chars)`,
        `// Date    : ${date}`,
        ``,
        `#pragma once`,
        `#include <Arduino.h>`,
        ``,
        `#define ${name.toUpperCase()}_CHAR_WIDTH   ${GW}`,
        `#define ${name.toUpperCase()}_CHAR_HEIGHT  ${GH}`,
        `#define ${name.toUpperCase()}_FIRST_CHAR   0x${firstChar.toString(16).toUpperCase().padStart(2, '0')}`,
        `#define ${name.toUpperCase()}_LAST_CHAR    0x${lastChar.toString(16).toUpperCase().padStart(2, '0')}`,
        `#define ${name.toUpperCase()}_CHAR_COUNT   ${count}`,
    ];
    if (hasOverride) {
        lines.push(`// NOTE: Glyphs with custom height are padded to ${maxH} rows (zeros at unused rows).`);
    }
    lines.push(``, `// Rows stored MSB-first. Array padded to ${maxW}×${maxH}.`,
        `const ${dtype} ${name}_bitmaps[${count}][${maxH}] PROGMEM = {`);

    for (let i = 0; i < count; i++) {
        const code = firstChar + i;
        const ch = code >= 0x21 && code <= 0x7E ? `'${String.fromCharCode(code)}'` : `' '`;
        const { w: W, h: H } = getCharDims(code);
        const pixels = fontState.pixels.has(code)
            ? fontState.pixels.get(code)
            : new Uint8Array(W * H);
        const rows = [];
        const yStart = maxH - H; // bottom-align within maxH (descender space at top)
        for (let row = 0; row < maxH; row++) {
            let val = 0;
            const srcRow = row - yStart;
            if (srcRow >= 0 && srcRow < H) {
                for (let col = 0; col < Math.min(W, rowBits); col++)
                    if (pixels[srcRow * W + col]) val |= (1 << (rowBits - 1 - col));
            }
            rows.push('0x' + val.toString(16).toUpperCase().padStart(useU16 ? 4 : 2, '0'));
        }
        const comma = i < count - 1 ? ',' : '';
        const sizeNote = (W !== GW || H !== GH) ? ` [${W}×${H}]` : '';
        lines.push(`  { ${rows.join(', ')} }${comma}  // 0x${code.toString(16).toUpperCase().padStart(2, '0')} ${ch}${sizeNote}`);
    }

    lines.push('};', '',
        `// ── Usage example ─────────────────────────────────────────────`,
        `// void drawChar_${name}(MatrixPanel_I2S_DMA* d, int x, int y, char c, uint16_t col) {`,
        `//   if (c < ${name.toUpperCase()}_FIRST_CHAR || c > ${name.toUpperCase()}_LAST_CHAR) return;`,
        `//   const ${dtype}* glyph = ${name}_bitmaps[c - ${name.toUpperCase()}_FIRST_CHAR];`,
        `//   for (int r = 0; r < ${name.toUpperCase()}_CHAR_HEIGHT; r++) {`,
        `//     ${dtype} line = pgm_read_${useU16 ? 'word' : 'byte'}(glyph + r);`,
        `//     for (int b = 0; b < ${name.toUpperCase()}_CHAR_WIDTH; b++)`,
        `//       if (line & (${useU16 ? '0x8000u' : '0x80u'} >> b)) d->drawPixel(x+b, y+r, col);`,
        `//   }`,
        `// }`,
    );
    return lines.join('\n');
}

// ── Adafruit GFXfont format ────────────────────────────────────
function generateGFXFont() {
    const { name, charWidth: GW, charHeight: GH, firstChar, lastChar } = fontState;
    const count = lastChar - firstChar + 1;
    const date = new Date().toLocaleString('vi-VN');

    const bitmaps = [];
    const glyphs = [];
    let bitmapOffset = 0;

    for (let i = 0; i < count; i++) {
        const code = firstChar + i;
        const { w: W, h: H } = getCharDims(code);
        const rowBytes = Math.ceil(W / 8);
        const pixels = fontState.pixels.has(code)
            ? fontState.pixels.get(code)
            : new Uint8Array(W * H);

        // yOffset: top of glyph relative to cursor baseline
        // Align so that glyphs with default height share the same baseline
        const yOffset = -(H + (GH - H)); // ascent above baseline = H rows above cursor
        glyphs.push({ bitmapOffset, width: W, height: H, xAdvance: W + 1, xOffset: 0, yOffset });

        // Pack rows into bytes (MSB first, pad to byte boundary per row)
        for (let y = 0; y < H; y++) {
            let bits = 0, count8 = 0;
            for (let x = 0; x < rowBytes * 8; x++) {
                bits = (bits << 1);
                if (x < W && pixels[y * W + x]) bits |= 1;
                count8++;
                if (count8 === 8) { bitmaps.push(bits & 0xFF); bits = 0; count8 = 0; }
            }
            if (count8 > 0) bitmaps.push((bits << (8 - count8)) & 0xFF);
        }
        bitmapOffset += H * rowBytes;
    }

    const hexBitmap = bitmaps.map(b => '0x' + b.toString(16).toUpperCase().padStart(2, '0'));
    // Chunk bitmap into lines of 16
    const bitmapLines = [];
    for (let i = 0; i < hexBitmap.length; i += 16)
        bitmapLines.push('  ' + hexBitmap.slice(i, i + 16).join(', '));

    const lines = [
        `// ╔══════════════════════════════════════════════════════════╗`,
        `// ║       GFXfont — Generated by Image2Hex Font Editor       ║`,
        `// ╚══════════════════════════════════════════════════════════╝`,
        `// Font : ${name}  ${W}×${H}px  |  Date: ${date}`,
        `// Usage: dma_display->setFont(&${name});`,
        `//        dma_display->setCursor(x, y);`,
        `//        dma_display->setTextColor(color);`,
        `//        dma_display->print("Hello!");`,
        ``,
        `#pragma once`,
        `#include <Adafruit_GFX.h>`,
        ``,
        `const uint8_t ${name}_Bitmaps[] PROGMEM = {`,
        ...bitmapLines,
        `};`,
        ``,
        `const GFXglyph ${name}_Glyphs[] PROGMEM = {`,
        `//  { bitmapOffset, width, height, xAdvance, xOffset, yOffset }`,
    ];

    glyphs.forEach((g, i) => {
        const code = firstChar + i;
        const ch = code >= 0x21 && code <= 0x7E ? `'${String.fromCharCode(code)}'` : `' '`;
        const comma = i < count - 1 ? ',' : '';
        lines.push(`  { ${String(g.bitmapOffset).padStart(4)}, ${g.width}, ${g.height}, ${g.xAdvance}, ${g.xOffset}, ${String(g.yOffset).padStart(3)} }${comma}  // 0x${code.toString(16).toUpperCase()} ${ch}`);
    });

    lines.push(
        '};', '',
        `const GFXfont ${name} PROGMEM = {`,
        `  (uint8_t*)${name}_Bitmaps,`,
        `  (GFXglyph*)${name}_Glyphs,`,
        `  0x${firstChar.toString(16).toUpperCase().padStart(2, '0')},  // First char`,
        `  0x${lastChar.toString(16).toUpperCase().padStart(2, '0')},   // Last char`,
        `  ${H + 2}  // yAdvance`,
        `};`,
    );
    return lines.join('\n');
}

// ── Initialize with a seeded default font (5×7 basic glyphs) ──
(function seedDefaultFont() {
    // Seed a basic 8×8 font for common chars so editor isn't empty
    const seed = {
        // Digits 0-9 (3×5 patterns scaled to 8×8 column)
        65: [0b01111100, 0b11000110, 0b11000110, 0b11111110, 0b11000110, 0b11000110, 0b11000110, 0b00000000], // A
        66: [0b11111100, 0b11000110, 0b11000110, 0b11111100, 0b11000110, 0b11000110, 0b11111100, 0b00000000], // B
        67: [0b01111110, 0b11000000, 0b11000000, 0b11000000, 0b11000000, 0b11000000, 0b01111110, 0b00000000], // C
        68: [0b11111000, 0b11001100, 0b11000110, 0b11000110, 0b11000110, 0b11001100, 0b11111000, 0b00000000], // D
        69: [0b11111110, 0b11000000, 0b11000000, 0b11111000, 0b11000000, 0b11000000, 0b11111110, 0b00000000], // E
        70: [0b11111110, 0b11000000, 0b11000000, 0b11111000, 0b11000000, 0b11000000, 0b11000000, 0b00000000], // F
        71: [0b01111110, 0b11000000, 0b11000000, 0b11001110, 0b11000110, 0b11000110, 0b01111110, 0b00000000], // G
        72: [0b11000110, 0b11000110, 0b11000110, 0b11111110, 0b11000110, 0b11000110, 0b11000110, 0b00000000], // H
        73: [0b01111110, 0b00011000, 0b00011000, 0b00011000, 0b00011000, 0b00011000, 0b01111110, 0b00000000], // I
        74: [0b00000110, 0b00000110, 0b00000110, 0b00000110, 0b11000110, 0b11000110, 0b01111100, 0b00000000], // J
        75: [0b11000110, 0b11001100, 0b11011000, 0b11110000, 0b11011000, 0b11001100, 0b11000110, 0b00000000], // K
        76: [0b11000000, 0b11000000, 0b11000000, 0b11000000, 0b11000000, 0b11000000, 0b11111110, 0b00000000], // L
        77: [0b11000110, 0b11101110, 0b11111110, 0b11010110, 0b11000110, 0b11000110, 0b11000110, 0b00000000], // M
        78: [0b11000110, 0b11100110, 0b11110110, 0b11011110, 0b11001110, 0b11000110, 0b11000110, 0b00000000], // N
        79: [0b01111100, 0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b01111100, 0b00000000], // O
        80: [0b11111100, 0b11000110, 0b11000110, 0b11111100, 0b11000000, 0b11000000, 0b11000000, 0b00000000], // P
        81: [0b01111100, 0b11000110, 0b11000110, 0b11000110, 0b11010110, 0b11001100, 0b01110110, 0b00000000], // Q
        82: [0b11111100, 0b11000110, 0b11000110, 0b11111100, 0b11011000, 0b11001100, 0b11000110, 0b00000000], // R
        83: [0b01111100, 0b11000110, 0b11000000, 0b01111100, 0b00000110, 0b11000110, 0b01111100, 0b00000000], // S
        84: [0b11111110, 0b00011000, 0b00011000, 0b00011000, 0b00011000, 0b00011000, 0b00011000, 0b00000000], // T
        85: [0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b01111110, 0b00000000], // U
        86: [0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b01101100, 0b00111000, 0b00000000], // V
        87: [0b11000110, 0b11000110, 0b11000110, 0b11010110, 0b11111110, 0b11101110, 0b11000110, 0b00000000], // W
        88: [0b11000110, 0b11000110, 0b01101100, 0b00111000, 0b01101100, 0b11000110, 0b11000110, 0b00000000], // X
        89: [0b11000110, 0b11000110, 0b01101100, 0b00111000, 0b00011000, 0b00011000, 0b00011000, 0b00000000], // Y
        90: [0b11111110, 0b00000110, 0b00001100, 0b00011000, 0b00110000, 0b01100000, 0b11111110, 0b00000000], // Z
        48: [0b01111100, 0b11000110, 0b11001110, 0b11011110, 0b11110110, 0b11100110, 0b01111100, 0b00000000], // 0
        49: [0b00011000, 0b00111000, 0b01111000, 0b00011000, 0b00011000, 0b00011000, 0b01111110, 0b00000000], // 1
        50: [0b01111100, 0b11000110, 0b00000110, 0b00011100, 0b01110000, 0b11000000, 0b11111110, 0b00000000], // 2
        51: [0b01111100, 0b11000110, 0b00000110, 0b00111100, 0b00000110, 0b11000110, 0b01111100, 0b00000000], // 3
        52: [0b00001100, 0b00011100, 0b00111100, 0b01101100, 0b11111110, 0b00001100, 0b00001100, 0b00000000], // 4
        53: [0b11111110, 0b11000000, 0b11000000, 0b11111100, 0b00000110, 0b11000110, 0b01111100, 0b00000000], // 5
        54: [0b01111100, 0b11000110, 0b11000000, 0b11111100, 0b11000110, 0b11000110, 0b01111100, 0b00000000], // 6
        55: [0b11111110, 0b11000110, 0b00000110, 0b00001100, 0b00011000, 0b00110000, 0b00110000, 0b00000000], // 7
        56: [0b01111100, 0b11000110, 0b11000110, 0b01111100, 0b11000110, 0b11000110, 0b01111100, 0b00000000], // 8
        57: [0b01111100, 0b11000110, 0b11000110, 0b01111110, 0b00000110, 0b11000110, 0b01111100, 0b00000000], // 9
        32: [0b00000000, 0b00000000, 0b00000000, 0b00000000, 0b00000000, 0b00000000, 0b00000000, 0b00000000], // space
        33: [0b00011000, 0b00011000, 0b00011000, 0b00011000, 0b00000000, 0b00011000, 0b00000000, 0b00000000], // !
        46: [0b00000000, 0b00000000, 0b00000000, 0b00000000, 0b00000000, 0b00110000, 0b00000000, 0b00000000], // .
        58: [0b00000000, 0b00110000, 0b00110000, 0b00000000, 0b00110000, 0b00110000, 0b00000000, 0b00000000], // :
        // Lowercase a-z
        97: [0b00000000, 0b00000000, 0b01111100, 0b00000110, 0b01111110, 0b11000110, 0b01111110, 0b00000000], // a
        98: [0b11000000, 0b11000000, 0b11111100, 0b11000110, 0b11000110, 0b11000110, 0b11111100, 0b00000000], // b
        99: [0b00000000, 0b00000000, 0b01111100, 0b11000110, 0b11000000, 0b11000110, 0b01111100, 0b00000000], // c
        100: [0b00000110, 0b00000110, 0b01111110, 0b11000110, 0b11000110, 0b11000110, 0b01111110, 0b00000000], // d
        101: [0b00000000, 0b00000000, 0b01111100, 0b11000110, 0b11111110, 0b11000000, 0b01111100, 0b00000000], // e
        102: [0b00111110, 0b01100000, 0b01100000, 0b11111100, 0b01100000, 0b01100000, 0b01100000, 0b00000000], // f
        103: [0b00000000, 0b00000000, 0b01111110, 0b11000110, 0b11000110, 0b01111110, 0b00000110, 0b01111100], // g
        104: [0b11000000, 0b11000000, 0b11111100, 0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b00000000], // h
        105: [0b00011000, 0b00000000, 0b00111000, 0b00011000, 0b00011000, 0b00011000, 0b00111100, 0b00000000], // i
        106: [0b00001100, 0b00000000, 0b00011100, 0b00001100, 0b00001100, 0b11001100, 0b01111000, 0b00000000], // j
        107: [0b11000000, 0b11000000, 0b11001100, 0b11011000, 0b11110000, 0b11011000, 0b11001100, 0b00000000], // k
        108: [0b00111000, 0b00011000, 0b00011000, 0b00011000, 0b00011000, 0b00011000, 0b00111100, 0b00000000], // l
        109: [0b00000000, 0b00000000, 0b11101110, 0b11111110, 0b11010110, 0b11000110, 0b11000110, 0b00000000], // m
        110: [0b00000000, 0b00000000, 0b11111100, 0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b00000000], // n
        111: [0b00000000, 0b00000000, 0b01111100, 0b11000110, 0b11000110, 0b11000110, 0b01111100, 0b00000000], // o
        112: [0b00000000, 0b00000000, 0b11111100, 0b11000110, 0b11000110, 0b11111100, 0b11000000, 0b11000000], // p
        113: [0b00000000, 0b00000000, 0b01111110, 0b11000110, 0b11000110, 0b01111110, 0b00000110, 0b00000110], // q
        114: [0b00000000, 0b00000000, 0b11011110, 0b11100000, 0b11000000, 0b11000000, 0b11000000, 0b00000000], // r
        115: [0b00000000, 0b00000000, 0b01111110, 0b11000000, 0b01111100, 0b00000110, 0b11111100, 0b00000000], // s
        116: [0b01100000, 0b01100000, 0b11111100, 0b01100000, 0b01100000, 0b01100000, 0b00111110, 0b00000000], // t
        117: [0b00000000, 0b00000000, 0b11000110, 0b11000110, 0b11000110, 0b11000110, 0b01111110, 0b00000000], // u
        118: [0b00000000, 0b00000000, 0b11000110, 0b11000110, 0b11000110, 0b01101100, 0b00111000, 0b00000000], // v
        119: [0b00000000, 0b00000000, 0b11000110, 0b11000110, 0b11010110, 0b11111110, 0b01101100, 0b00000000], // w
        120: [0b00000000, 0b00000000, 0b11000110, 0b01101100, 0b00111000, 0b01101100, 0b11000110, 0b00000000], // x
        121: [0b00000000, 0b00000000, 0b11000110, 0b11000110, 0b01111110, 0b00000110, 0b11000110, 0b01111100], // y
        122: [0b00000000, 0b00000000, 0b11111110, 0b00001100, 0b00011000, 0b00110000, 0b11111110, 0b00000000], // z
        // Extra punctuation
        44: [0b00000000, 0b00000000, 0b00000000, 0b00000000, 0b00011000, 0b00011000, 0b00110000, 0b00000000], // ,
        45: [0b00000000, 0b00000000, 0b00000000, 0b11111110, 0b00000000, 0b00000000, 0b00000000, 0b00000000], // -
        47: [0b00000110, 0b00001100, 0b00011000, 0b00110000, 0b01100000, 0b11000000, 0b00000000, 0b00000000], // /
        63: [0b01111100, 0b11000110, 0b00001100, 0b00011000, 0b00011000, 0b00000000, 0b00011000, 0b00000000], // ?
        64: [0b01111100, 0b11000110, 0b11011110, 0b11011110, 0b11011100, 0b11000000, 0b01111100, 0b00000000], // @
    };

    const W = fontState.charWidth, H = fontState.charHeight;
    for (const [codeStr, rows] of Object.entries(seed)) {
        const code = parseInt(codeStr);
        const px = new Uint8Array(W * H);
        for (let y = 0; y < Math.min(H, rows.length); y++) {
            const rowVal = rows[y];
            for (let x = 0; x < Math.min(W, 8); x++) {
                if (rowVal & (0x80 >> x)) px[y * W + x] = 1;
            }
        }
        fontState.pixels.set(code, px);
    }
})();
