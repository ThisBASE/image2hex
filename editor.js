'use strict';
// ═══════════════════════════════════════════════════════════════
//  PIXEL EDITOR — Image2Hex ESP32 HUB75 LED Matrix
//  Features: draw, erase, fill, eyedropper, rect, line,
//            selection (marquee, select-all), copy/cut/paste,
//            undo/redo (50 steps), zoom, grid, fullscreen
// ═══════════════════════════════════════════════════════════════

// ── Palette ────────────────────────────────────────────────────
const PALETTE_COLORS = [
    '#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00',
    '#ff8800', '#ff00ff', '#00ffff', '#ff6666', '#66ff66', '#6666ff',
    '#ffaa00', '#aa00ff', '#00aaff', '#888888', '#444444', '#cccccc',
    '#993300', '#336600', '#003399', '#990099', '#009999', '#999900',
];

// ── Editor state ───────────────────────────────────────────────
const editor = {
    zoom: 8,
    tool: 'pencil',
    color: '#ff0000',
    drawing: false,
    undoStack: [],
    redoStack: [],
    MAX_UNDO: 50,

    // Shape helpers
    shapeStart: null,
    snapshots: null,

    // Grid
    gridVisible: true,

    // Selection (pixel coords)
    selection: null,     // { x, y, w, h } | null
    selecting: false,    // dragging to select
    selStart: null,      // { px, py }
    clipboard: null,     // ImageData

    // Marching ants animation
    antOffset: 0,
    antTimer: null,

    // Paste drag
    pasteActive: false,
    pastePos: { x: 0, y: 0 },  // top-left pixel coord where clipboard is being pasted
};

// ── DOM refs ───────────────────────────────────────────────────
const editorSection = document.getElementById('editor-section');
const canvasEditor = document.getElementById('canvas-editor');
const ctxEditor = canvasEditor.getContext('2d', { willReadFrequently: true });
const btnOpenEditor = document.getElementById('btn-open-editor');
const btnApplyEditor = document.getElementById('btn-apply-editor');
const btnResetEditor = document.getElementById('btn-reset-editor');
const btnUndo = document.getElementById('btn-undo');
const btnRedo = document.getElementById('btn-redo');
const btnZoomIn = document.getElementById('btn-zoom-in');
const btnZoomOut = document.getElementById('btn-zoom-out');
const zoomLabel = document.getElementById('zoom-label');
const chkGrid = document.getElementById('chk-grid');
const colorPicker = document.getElementById('color-picker');
const curColorDisplay = document.getElementById('cur-color-display');
const paletteRow = document.getElementById('palette-row');
const infoCursorPos = document.getElementById('editor-cursor-pos');
const infoPixelColor = document.getElementById('editor-pixel-color');
const infoDim = document.getElementById('editor-dim');
const btnClearEditor = document.getElementById('btn-clear-editor');
// Selection / clipboard
const btnSelectAll = document.getElementById('btn-select-all');
const btnCopyClip = document.getElementById('btn-copy');
const btnCutClip = document.getElementById('btn-cut');
const btnPasteClip = document.getElementById('btn-paste');
const btnDeselect = document.getElementById('btn-deselect');
const btnFullscreen = document.getElementById('btn-fullscreen');

// ── Build palette ──────────────────────────────────────────────
function buildPalette() {
    paletteRow.innerHTML = '';
    PALETTE_COLORS.forEach(hex => {
        const sw = document.createElement('div');
        sw.className = 'palette-swatch';
        sw.style.background = hex;
        sw.title = hex;
        sw.addEventListener('click', () => setColor(hex));
        paletteRow.appendChild(sw);
    });
}
buildPalette();

// ── Color ──────────────────────────────────────────────────────
function setColor(hex) {
    editor.color = hex;
    colorPicker.value = hex;
    curColorDisplay.style.background = hex;
}
setColor('#ff0000');
colorPicker.addEventListener('input', e => setColor(e.target.value));

// ── Tool selection ─────────────────────────────────────────────
const TOOL_IDS = ['tool-pencil', 'tool-eraser', 'tool-fill', 'tool-eyedropper', 'tool-rect', 'tool-line', 'tool-select'];
const TOOL_NAMES = {
    'tool-pencil': 'pencil', 'tool-eraser': 'eraser', 'tool-fill': 'fill',
    'tool-eyedropper': 'eyedropper', 'tool-rect': 'rect', 'tool-line': 'line', 'tool-select': 'select',
};

TOOL_IDS.forEach(id => {
    document.getElementById(id).addEventListener('click', () => selectTool(id));
});

function selectTool(id) {
    TOOL_IDS.forEach(tid => document.getElementById(tid).classList.remove('active'));
    document.getElementById(id).classList.add('active');
    editor.tool = TOOL_NAMES[id];
    document.body.classList.toggle('eyedropper-mode', editor.tool === 'eyedropper');
    document.body.classList.toggle('eraser-mode', editor.tool === 'eraser');
    document.body.classList.toggle('select-mode', editor.tool === 'select');
}

// ── Keyboard shortcuts ─────────────────────────────────────────
document.addEventListener('keydown', e => {
    const tag = document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.ctrlKey) {
        switch (e.key.toLowerCase()) {
            case 'z': e.preventDefault(); undo(); return;
            case 'y': e.preventDefault(); redo(); return;
            case 'a': e.preventDefault(); selectAll(); return;
            case 'c': e.preventDefault(); copySelection(); return;
            case 'x': e.preventDefault(); cutSelection(); return;
            case 'v': e.preventDefault(); pasteClipboard(); return;
        }
    }

    const map = {
        b: 'tool-pencil', e: 'tool-eraser', f: 'tool-fill',
        i: 'tool-eyedropper', r: 'tool-rect', l: 'tool-line', s: 'tool-select', g: 'chk-grid',
    };
    const key = e.key.toLowerCase();
    if (key === 'escape') { clearSelection(); return; }
    if (key === 'delete' || key === 'backspace') {
        if (editor.selection) { e.preventDefault(); deleteSelection(); return; }
    }
    if (map[key]) {
        if (key === 'g') { chkGrid.checked = !chkGrid.checked; chkGrid.dispatchEvent(new Event('change')); }
        else selectTool(map[key]);
    }
    if (key === '+' || key === '=') changeZoom(1);
    if (key === '-') changeZoom(-1);
    if (e.key === 'F11' && editorSection.style.display !== 'none') { e.preventDefault(); toggleFullscreen(); }
});

// ── Open editor ────────────────────────────────────────────────
btnOpenEditor.addEventListener('click', () => {
    editorSection.style.display = '';
    editorSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    initEditorFromMatrix();
});

function initEditorFromMatrix() {
    const w = canvasMatrix.width, h = canvasMatrix.height;
    canvasEditor.width = w;
    canvasEditor.height = h;
    ctxEditor.drawImage(canvasMatrix, 0, 0);
    editor.undoStack = [];
    editor.redoStack = [];
    editor.selection = null;
    editor.clipboard = null;
    updateUndoRedoButtons();
    updateClipboardButtons();
    infoDim.textContent = `${w} × ${h} px`;
    renderEditorDisplay();
    startAntAnimation();
    showToast('🎨 Pixel Editor đã sẵn sàng!');
}

// ── Reset ──────────────────────────────────────────────────────
btnResetEditor.addEventListener('click', () => {
    if (!confirm('Reset về ảnh gốc? Tất cả thay đổi sẽ mất.')) return;
    updateMatrixPreview();
    initEditorFromMatrix();
    showToast('🔄 Đã reset về ảnh gốc');
});

// ── Clear ──────────────────────────────────────────────────────
btnClearEditor.addEventListener('click', () => {
    if (!confirm('Xóa trắng toàn bộ?')) return;
    saveUndo();
    ctxEditor.fillStyle = '#000000';
    ctxEditor.fillRect(0, 0, canvasEditor.width, canvasEditor.height);
    renderEditorDisplay();
    showToast('🗑️ Đã xóa trắng');
});

// ── Zoom ───────────────────────────────────────────────────────
function changeZoom(delta) {
    const levels = [1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64];
    const idx = levels.indexOf(editor.zoom);
    const next = Math.max(0, Math.min(levels.length - 1, idx + delta));
    editor.zoom = levels[next];
    zoomLabel.textContent = editor.zoom + '×';
    renderEditorDisplay();
}
btnZoomIn.addEventListener('click', () => changeZoom(1));
btnZoomOut.addEventListener('click', () => changeZoom(-1));

// ── Grid ───────────────────────────────────────────────────────
chkGrid.addEventListener('change', () => {
    editor.gridVisible = chkGrid.checked;
    renderEditorDisplay();
});

// ═══════════════════════════════════════════════════════════════
//  DISPLAY CANVAS (zoomed + grid + marching ants overlay)
// ═══════════════════════════════════════════════════════════════
let displayCanvas = null;
let ctxDisplay = null;

function ensureDisplayCanvas() {
    if (displayCanvas) return;
    displayCanvas = document.createElement('canvas');
    displayCanvas.style.cssText = 'display:block;image-rendering:pixelated;image-rendering:crisp-edges;cursor:crosshair;user-select:none;';
    displayCanvas.id = 'canvas-editor-display';
    canvasEditor.parentNode.insertBefore(displayCanvas, canvasEditor);
    canvasEditor.style.display = 'none';
    ctxDisplay = displayCanvas.getContext('2d');
    attachDisplayEvents();
}

function renderEditorDisplay() {
    ensureDisplayCanvas();
    const w = canvasEditor.width, h = canvasEditor.height;
    const z = editor.zoom;
    displayCanvas.width = w * z;
    displayCanvas.height = h * z;

    // 1. Draw pixels (scaled)
    ctxDisplay.imageSmoothingEnabled = false;
    ctxDisplay.drawImage(canvasEditor, 0, 0, w * z, h * z);

    // 2. Paste preview overlay
    if (editor.pasteActive && editor.clipboard) {
        const cw = editor.clipboard.width, ch = editor.clipboard.height;
        const px = editor.pastePos.x, py = editor.pastePos.y;
        // Draw clipboard data onto a temp canvas and blit at paste position
        const tmp = document.createElement('canvas');
        tmp.width = cw; tmp.height = ch;
        tmp.getContext('2d').putImageData(editor.clipboard, 0, 0);
        ctxDisplay.globalAlpha = 0.75;
        ctxDisplay.drawImage(tmp, px * z, py * z, cw * z, ch * z);
        ctxDisplay.globalAlpha = 1.0;
        // Draw paste bounding box
        ctxDisplay.strokeStyle = '#68d391';
        ctxDisplay.lineWidth = 2;
        ctxDisplay.setLineDash([4, 3]);
        ctxDisplay.lineDashOffset = -editor.antOffset;
        ctxDisplay.strokeRect(px * z + 1, py * z + 1, cw * z - 2, ch * z - 2);
        ctxDisplay.setLineDash([]);
    }

    // 3. Grid
    if (editor.gridVisible && z >= 4) {
        ctxDisplay.strokeStyle = 'rgba(255,255,255,0.1)';
        ctxDisplay.lineWidth = 0.5;
        ctxDisplay.setLineDash([]);
        for (let x = 0; x <= w; x++) {
            ctxDisplay.beginPath();
            ctxDisplay.moveTo(x * z, 0);
            ctxDisplay.lineTo(x * z, h * z);
            ctxDisplay.stroke();
        }
        for (let y = 0; y <= h; y++) {
            ctxDisplay.beginPath();
            ctxDisplay.moveTo(0, y * z);
            ctxDisplay.lineTo(w * z, y * z);
            ctxDisplay.stroke();
        }
    }

    // 4. Marching ants selection
    if (editor.selection) {
        const { x, y, w: sw, h: sh } = editor.selection;
        ctxDisplay.strokeStyle = '#fff';
        ctxDisplay.lineWidth = 1.5;
        ctxDisplay.setLineDash([5, 4]);
        ctxDisplay.lineDashOffset = -editor.antOffset;
        ctxDisplay.strokeRect(x * z + 0.5, y * z + 0.5, sw * z, sh * z);

        ctxDisplay.strokeStyle = '#000';
        ctxDisplay.lineWidth = 1.5;
        ctxDisplay.setLineDash([5, 4]);
        ctxDisplay.lineDashOffset = -(editor.antOffset + 4);
        ctxDisplay.strokeRect(x * z + 0.5, y * z + 0.5, sw * z, sh * z);

        ctxDisplay.setLineDash([]);
    }

    // 5. Temp selection drag preview (while mouse is held on select tool)
    if (editor.selecting && editor.selStart && editor._selCurrent) {
        const x0 = Math.min(editor.selStart.px, editor._selCurrent.px);
        const y0 = Math.min(editor.selStart.py, editor._selCurrent.py);
        const sw = Math.abs(editor._selCurrent.px - editor.selStart.px) + 1;
        const sh = Math.abs(editor._selCurrent.py - editor.selStart.py) + 1;
        ctxDisplay.strokeStyle = 'rgba(99,179,237,0.9)';
        ctxDisplay.lineWidth = 1.5;
        ctxDisplay.setLineDash([4, 3]);
        ctxDisplay.lineDashOffset = -editor.antOffset;
        ctxDisplay.strokeRect(x0 * z + 0.5, y0 * z + 0.5, sw * z, sh * z);
        ctxDisplay.setLineDash([]);
        // Dim fill
        ctxDisplay.fillStyle = 'rgba(99,179,237,0.08)';
        ctxDisplay.fillRect(x0 * z + 1, y0 * z + 1, sw * z - 2, sh * z - 2);
    }
}

// ── Marching ants animation loop ───────────────────────────────
function startAntAnimation() {
    if (editor.antTimer) return;
    editor.antTimer = setInterval(() => {
        if (editor.selection || editor.selecting || editor.pasteActive) {
            editor.antOffset = (editor.antOffset + 1) % 18;
            renderEditorDisplay();
        }
    }, 60);
}

// ═══════════════════════════════════════════════════════════════
//  POINTER EVENTS
// ═══════════════════════════════════════════════════════════════
function getPixelCoord(e) {
    const rect = displayCanvas.getBoundingClientRect();
    const scaleX = displayCanvas.width / rect.width;
    const scaleY = displayCanvas.height / rect.height;
    const cx = (e.clientX - rect.left) * scaleX;
    const cy = (e.clientY - rect.top) * scaleY;
    return { px: Math.floor(cx / editor.zoom), py: Math.floor(cy / editor.zoom) };
}

function inBounds(px, py) {
    return px >= 0 && py >= 0 && px < canvasEditor.width && py < canvasEditor.height;
}

function attachDisplayEvents() {
    displayCanvas.addEventListener('mousedown', onPointerDown);
    displayCanvas.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);
    displayCanvas.addEventListener('mouseleave', () => {
        infoCursorPos.textContent = 'x: —  y: —';
        infoPixelColor.textContent = 'RGB: —';
    });
    // Touch
    displayCanvas.addEventListener('touchstart', e => { e.preventDefault(); onPointerDown(e.touches[0]); }, { passive: false });
    displayCanvas.addEventListener('touchmove', e => { e.preventDefault(); onPointerMove(e.touches[0]); }, { passive: false });
    displayCanvas.addEventListener('touchend', e => { e.preventDefault(); onPointerUp(); }, { passive: false });
}

function onPointerDown(e) {
    const { px, py } = getPixelCoord(e);

    // ── Paste drag mode ──────────────────────────────────────────
    if (editor.pasteActive) {
        if (e.button === 2) { commitPaste(); return; } // right-click to cancel
        editor.drawing = true;
        editor._pasteDragOff = { dx: px - editor.pastePos.x, dy: py - editor.pastePos.y };
        return;
    }

    if (!inBounds(px, py)) return;

    // ── Eyedropper ───────────────────────────────────────────────
    if (editor.tool === 'eyedropper') {
        const d = ctxEditor.getImageData(px, py, 1, 1).data;
        setColor(rgbToHex(d[0], d[1], d[2]));
        showToast(`💉 ${editor.color}`);
        return;
    }

    // ── Fill ─────────────────────────────────────────────────────
    if (editor.tool === 'fill') {
        saveUndo();
        floodFill(px, py, editor.color);
        renderEditorDisplay();
        return;
    }

    // ── Select tool ──────────────────────────────────────────────
    if (editor.tool === 'select') {
        // Click inside existing selection → start paste-move? No, start new selection
        editor.selecting = true;
        editor.selStart = { px, py };
        editor._selCurrent = { px, py };
        editor.selection = null;
        updateClipboardButtons();
        return;
    }

    // ── Shape tools (rect / line) ────────────────────────────────
    if (editor.tool === 'rect' || editor.tool === 'line') {
        editor.drawing = true;
        editor.shapeStart = { px, py };
        editor.snapshots = ctxEditor.getImageData(0, 0, canvasEditor.width, canvasEditor.height);
        return;
    }

    // ── Pencil / Eraser ──────────────────────────────────────────
    saveUndo();
    editor.drawing = true;
    if (editor.tool === 'eraser') erasePixel(px, py);
    else paintPixel(px, py, editor.color);
    renderEditorDisplay();
}

function onPointerMove(e) {
    const { px, py } = getPixelCoord(e);

    // Info bar
    if (inBounds(px, py)) {
        infoCursorPos.textContent = `x: ${px}  y: ${py}`;
        const d = ctxEditor.getImageData(px, py, 1, 1).data;
        infoPixelColor.textContent = `RGB: (${d[0]}, ${d[1]}, ${d[2]})`;
    }

    // Paste drag
    if (editor.pasteActive && editor.drawing && editor._pasteDragOff) {
        editor.pastePos = {
            x: Math.max(0, px - editor._pasteDragOff.dx),
            y: Math.max(0, py - editor._pasteDragOff.dy),
        };
        renderEditorDisplay();
        return;
    }

    if (!editor.drawing && !editor.selecting) return;

    // Selection drag
    if (editor.selecting) {
        const clamped = {
            px: Math.max(0, Math.min(canvasEditor.width - 1, px)),
            py: Math.max(0, Math.min(canvasEditor.height - 1, py)),
        };
        editor._selCurrent = clamped;
        renderEditorDisplay();
        return;
    }

    // Shape preview
    if (editor.tool === 'rect' || editor.tool === 'line') {
        ctxEditor.putImageData(editor.snapshots, 0, 0);
        if (editor.tool === 'rect') drawRect(editor.shapeStart.px, editor.shapeStart.py, px, py, editor.color);
        else drawLine(editor.shapeStart.px, editor.shapeStart.py, px, py, editor.color);
        renderEditorDisplay();
        return;
    }

    if (!inBounds(px, py)) return;
    if (editor.tool === 'eraser') erasePixel(px, py);
    else if (editor.tool === 'pencil') paintPixel(px, py, editor.color);
    renderEditorDisplay();
}

function onPointerUp() {
    // Finalise paste drag
    if (editor.pasteActive && editor.drawing) {
        editor.drawing = false;
        editor._pasteDragOff = null;
        renderEditorDisplay();
        return;
    }

    // Finalise selection
    if (editor.selecting) {
        editor.selecting = false;
        if (editor.selStart && editor._selCurrent) {
            const x = Math.min(editor.selStart.px, editor._selCurrent.px);
            const y = Math.min(editor.selStart.py, editor._selCurrent.py);
            const w = Math.abs(editor._selCurrent.px - editor.selStart.px) + 1;
            const h = Math.abs(editor._selCurrent.py - editor.selStart.py) + 1;
            if (w >= 1 && h >= 1) {
                editor.selection = { x, y, w, h };
                showToast(`✅ Đã chọn ${w}×${h} px`);
            }
        }
        editor._selCurrent = null;
        updateClipboardButtons();
        renderEditorDisplay();
        return;
    }

    if (!editor.drawing) return;
    editor.drawing = false;

    // Commit shape
    if ((editor.tool === 'rect' || editor.tool === 'line') && editor.snapshots) {
        editor.undoStack.push(editor.snapshots);
        if (editor.undoStack.length > editor.MAX_UNDO) editor.undoStack.shift();
        editor.redoStack = [];
        updateUndoRedoButtons();
        editor.snapshots = null;
    }
    renderEditorDisplay();
}

// ═══════════════════════════════════════════════════════════════
//  SELECTION OPERATIONS
// ═══════════════════════════════════════════════════════════════

// Select All
function selectAll() {
    editor.selection = { x: 0, y: 0, w: canvasEditor.width, h: canvasEditor.height };
    updateClipboardButtons();
    renderEditorDisplay();
    showToast(`⬛ Đã chọn toàn bộ ${editor.selection.w}×${editor.selection.h}`);
}
btnSelectAll.addEventListener('click', selectAll);

// Clear selection
function clearSelection() {
    if (editor.pasteActive) { commitPaste(); }
    editor.selection = null;
    updateClipboardButtons();
    renderEditorDisplay();
}
btnDeselect.addEventListener('click', clearSelection);

// Copy
function copySelection() {
    if (!editor.selection) return;
    const { x, y, w, h } = editor.selection;
    editor.clipboard = ctxEditor.getImageData(x, y, w, h);
    editor.pasteActive = false;
    updateClipboardButtons();
    showToast(`📄 Đã copy ${w}×${h} px`);
}
btnCopyClip.addEventListener('click', copySelection);

// Cut
function cutSelection() {
    if (!editor.selection) return;
    copySelection();
    deleteSelection();
    showToast(`✂️ Đã cut vùng được chọn`);
}
btnCutClip.addEventListener('click', cutSelection);

// Delete selection content (fill with black)
function deleteSelection() {
    if (!editor.selection) return;
    saveUndo();
    const { x, y, w, h } = editor.selection;
    ctxEditor.fillStyle = '#000000';
    ctxEditor.fillRect(x, y, w, h);
    renderEditorDisplay();
}

// Paste
function pasteClipboard() {
    if (!editor.clipboard) return;
    // Enter paste mode — show floating preview at (0,0) or center
    editor.pasteActive = true;
    editor.pastePos = {
        x: editor.selection ? editor.selection.x : 0,
        y: editor.selection ? editor.selection.y : 0,
    };
    editor.selection = null;
    updateClipboardButtons();
    selectTool('tool-select'); // switch to select mode for dragging
    renderEditorDisplay();
    showToast('📋 Kéo để đặt vị trí, nhấn Ctrl+V lại hoặc click phải để xác nhận');
}
btnPasteClip.addEventListener('click', pasteClipboard);

// Commit paste to canvas
function commitPaste() {
    if (!editor.pasteActive || !editor.clipboard) return;
    saveUndo();
    const { x, y } = editor.pastePos;
    const cw = editor.clipboard.width, ch = editor.clipboard.height;
    // Draw clipboard data into a temp canvas then blit
    const tmp = document.createElement('canvas');
    tmp.width = cw; tmp.height = ch;
    tmp.getContext('2d').putImageData(editor.clipboard, 0, 0);
    ctxEditor.drawImage(tmp, x, y);
    editor.pasteActive = false;
    // Select the pasted region
    editor.selection = { x, y, w: cw, h: ch };
    updateClipboardButtons();
    renderEditorDisplay();
    showToast('✅ Đã paste xong');
}

function cancelPaste() {
    editor.pasteActive = false;
    updateClipboardButtons();
    renderEditorDisplay();
}

// Confirm paste on second Ctrl+V press or Enter
document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && editor.pasteActive) { e.preventDefault(); commitPaste(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'v' && editor.pasteActive) { e.preventDefault(); commitPaste(); }
}, true);

// Right-click on display canvas cancels paste
function onContextMenu(e) {
    if (editor.pasteActive) { e.preventDefault(); commitPaste(); }
}

// ── Button state ───────────────────────────────────────────────
function updateClipboardButtons() {
    const hasSel = !!editor.selection;
    const hasCb = !!editor.clipboard;
    btnCopyClip.disabled = !hasSel;
    btnCutClip.disabled = !hasSel;
    btnDeselect.disabled = !hasSel && !editor.pasteActive;
    btnPasteClip.disabled = !hasCb;
}

// ═══════════════════════════════════════════════════════════════
//  UNDO / REDO
// ═══════════════════════════════════════════════════════════════
function saveUndo() {
    editor.undoStack.push(ctxEditor.getImageData(0, 0, canvasEditor.width, canvasEditor.height));
    if (editor.undoStack.length > editor.MAX_UNDO) editor.undoStack.shift();
    editor.redoStack = [];
    updateUndoRedoButtons();
}

function undo() {
    if (!editor.undoStack.length) return;
    editor.redoStack.push(ctxEditor.getImageData(0, 0, canvasEditor.width, canvasEditor.height));
    ctxEditor.putImageData(editor.undoStack.pop(), 0, 0);
    renderEditorDisplay();
    updateUndoRedoButtons();
    showToast('↩️ Hoàn tác');
}

function redo() {
    if (!editor.redoStack.length) return;
    editor.undoStack.push(ctxEditor.getImageData(0, 0, canvasEditor.width, canvasEditor.height));
    ctxEditor.putImageData(editor.redoStack.pop(), 0, 0);
    renderEditorDisplay();
    updateUndoRedoButtons();
    showToast('↪️ Làm lại');
}

function updateUndoRedoButtons() {
    btnUndo.disabled = editor.undoStack.length === 0;
    btnRedo.disabled = editor.redoStack.length === 0;
}

btnUndo.addEventListener('click', undo);
btnRedo.addEventListener('click', redo);

// ═══════════════════════════════════════════════════════════════
//  FULLSCREEN
// ═══════════════════════════════════════════════════════════════
btnFullscreen.addEventListener('click', toggleFullscreen);

function toggleFullscreen() {
    const isFs = editorSection.classList.contains('editor-fullscreen');
    if (isFs) {
        editorSection.classList.remove('editor-fullscreen');
        btnFullscreen.title = 'Toàn màn hình (F11)';
        btnFullscreen.textContent = '⛶';
        document.body.style.overflow = '';
    } else {
        editorSection.classList.add('editor-fullscreen');
        btnFullscreen.title = 'Thoát toàn màn hình (F11 / Esc)';
        btnFullscreen.textContent = '⊠';
        document.body.style.overflow = 'hidden';
        editorSection.scrollTop = 0;
    }
    // Resize canvas scroll area
    setTimeout(renderEditorDisplay, 50);
}

document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && editorSection.classList.contains('editor-fullscreen')) {
        toggleFullscreen();
    }
});

// ═══════════════════════════════════════════════════════════════
//  DRAWING PRIMITIVES
// ═══════════════════════════════════════════════════════════════
function paintPixel(px, py, color) {
    if (!inBounds(px, py)) return;
    ctxEditor.fillStyle = color;
    ctxEditor.fillRect(px, py, 1, 1);
}

function erasePixel(px, py) {
    if (!inBounds(px, py)) return;
    ctxEditor.fillStyle = '#000000';
    ctxEditor.fillRect(px, py, 1, 1);
}

// Flood Fill (BFS)
function floodFill(startX, startY, fillColor) {
    const w = canvasEditor.width, h = canvasEditor.height;
    const imgData = ctxEditor.getImageData(0, 0, w, h);
    const data = imgData.data;
    const idx = (x, y) => (y * w + x) * 4;
    const si = idx(startX, startY);
    const [tR, tG, tB, tA] = [data[si], data[si + 1], data[si + 2], data[si + 3]];
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = 1;
    const tc = tmp.getContext('2d');
    tc.fillStyle = fillColor; tc.fillRect(0, 0, 1, 1);
    const fd = tc.getImageData(0, 0, 1, 1).data;
    const [fr, fg, fb, fa] = [fd[0], fd[1], fd[2], fd[3]];
    if (fr === tR && fg === tG && fb === tB && fa === tA) return;
    const stack = [[startX, startY]];
    const visited = new Uint8Array(w * h);
    while (stack.length) {
        const [cx, cy] = stack.pop();
        if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
        const vi = cy * w + cx;
        if (visited[vi]) continue;
        const ci = idx(cx, cy);
        if (data[ci] !== tR || data[ci + 1] !== tG || data[ci + 2] !== tB || data[ci + 3] !== tA) continue;
        visited[vi] = 1;
        data[ci] = fr; data[ci + 1] = fg; data[ci + 2] = fb; data[ci + 3] = fa;
        stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    ctxEditor.putImageData(imgData, 0, 0);
}

// Bresenham line
function drawLine(x0, y0, x1, y1, color) {
    let dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    let sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx - dy;
    while (true) {
        paintPixel(x0, y0, color);
        if (x0 === x1 && y0 === y1) break;
        let e2 = 2 * err;
        if (e2 > -dy) { err -= dy; x0 += sx; }
        if (e2 < dx) { err += dx; y0 += sy; }
    }
}

// Rectangle outline
function drawRect(x0, y0, x1, y1, color) {
    const minX = Math.min(x0, x1), maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
    for (let x = minX; x <= maxX; x++) { paintPixel(x, minY, color); paintPixel(x, maxY, color); }
    for (let y = minY + 1; y < maxY; y++) { paintPixel(minX, y, color); paintPixel(maxX, y, color); }
}

// ── Utility ────────────────────────────────────────────────────
function rgbToHex(r, g, b) { return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join(''); }
function clamp(v) { return Math.max(0, Math.min(255, Math.round(v))); }

// ═══════════════════════════════════════════════════════════════
//  APPLY EDITOR → MATRIX → GENERATE
// ═══════════════════════════════════════════════════════════════
btnApplyEditor.addEventListener('click', () => {
    if (editor.pasteActive) commitPaste();
    const w = canvasEditor.width, h = canvasEditor.height;
    ctxMatrix.drawImage(canvasEditor, 0, 0, w, h);
    state.width = w; state.height = h;
    document.getElementById('input-width').value = w;
    document.getElementById('input-height').value = h;
    generateFromEdited();
    setTimeout(() => document.getElementById('output-section').scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    showToast('✅ Đã áp dụng & tạo lại code!');
});

function generateFromEdited() {
    const w = state.width, h = state.height;
    const imgData = ctxMatrix.getImageData(0, 0, w, h);
    const data = imgData.data;
    const byteSwap = document.getElementById('chk-byteswap').checked;
    const progmem = document.getElementById('chk-progmem').checked;
    const varName = (document.getElementById('input-varname').value || 'my_image').replace(/[^a-zA-Z0-9_]/g, '_');
    const colsPerLine = parseInt(document.getElementById('input-cols').value) || 16;
    const pixelCount = w * h;
    const hexValues = [];
    for (let i = 0; i < pixelCount; i++) {
        const idx = i * 4;
        let val = toRGB565(data[idx], data[idx + 1], data[idx + 2]);
        if (byteSwap) val = swapBytes(val);
        hexValues.push('0x' + val.toString(16).toUpperCase().padStart(4, '0'));
    }
    const progmemStr = progmem ? ' PROGMEM' : '';
    const date = new Date().toLocaleString('vi-VN');
    const lines = [
        `// ╔══════════════════════════════════════════════════════════╗`,
        `// ║         Generated by Image2Hex for ESP32 HUB75          ║`,
        `// ║   ESP32-HUB75-MatrixPanel-DMA Display Library v3.x      ║`,
        `// ╚══════════════════════════════════════════════════════════╝`,
        `// Date    : ${date}`,
        `// Image   : ${w} x ${h} pixels  [Pixel-edited]`,
        `// Format  : RGB565 (uint16_t)`,
        `// PROGMEM : ${progmem}`, `// ByteSwap: ${byteSwap}`, ``,
        `#pragma once`, `#include <Arduino.h>`, ``,
        `#define ${varName.toUpperCase()}_WIDTH   ${w}`,
        `#define ${varName.toUpperCase()}_HEIGHT  ${h}`,
        `#define ${varName.toUpperCase()}_PIXELS  ${pixelCount}`, ``,
        `const uint16_t ${varName}[${pixelCount}]${progmemStr} = {`,
    ];
    for (let i = 0; i < hexValues.length; i += colsPerLine) {
        const chunk = hexValues.slice(i, i + colsPerLine);
        const isLast = i + colsPerLine >= hexValues.length;
        lines.push('  ' + chunk.join(', ') + (isLast ? '' : ','));
    }
    lines.push('};', '', `// Usage:`,
        `// dma_display->drawRGBBitmap(0, 0, ${varName}, ${varName.toUpperCase()}_WIDTH, ${varName.toUpperCase()}_HEIGHT);`);
    const code = lines.join('\n');
    state.generatedCode = code;
    document.getElementById('code-block').textContent = code;
    document.getElementById('stat-pixels').textContent = pixelCount.toLocaleString();
    document.getElementById('stat-bytes').textContent = (pixelCount * 2).toLocaleString() + ' B';
    document.getElementById('stat-size').textContent = `${w} × ${h}`;
    document.getElementById('output-section').classList.add('visible');
}

// ── Observe generate button to enable open-editor button ───────
const genObserver = new MutationObserver(() => {
    btnOpenEditor.disabled = document.getElementById('btn-generate').disabled;
});
genObserver.observe(document.getElementById('btn-generate'), { attributes: true, attributeFilter: ['disabled'] });
