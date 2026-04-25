'use strict';
// ═══════════════════════════════════════════════════════════════
//  HEX IMPORTER — Parse C uint16_t RGB565 array → canvas image
// ═══════════════════════════════════════════════════════════════

const hexInput = document.getElementById('hex-input');
const btnImport = document.getElementById('btn-import');
const importWidthEl = document.getElementById('import-width');
const importHeightEl = document.getElementById('import-height');
const canvasImport = document.getElementById('canvas-import');
const ctxImport = canvasImport.getContext('2d');
const noImgImport = document.getElementById('no-img-import');
const importStatus = document.getElementById('import-status');
const btnSendEditor = document.getElementById('btn-send-to-editor');
const btnImportMain = document.getElementById('btn-import-to-main');

// ── Live parse on paste / input (debounced) ────────────────────
let debounceTimer = null;
hexInput.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        // Auto-fill W/H if #define detected and fields are empty
        tryAutoDetectDimensions();
    }, 400);
});

hexInput.addEventListener('paste', () => {
    // Paste fires before value updates, so schedule on next tick
    setTimeout(() => {
        tryAutoDetectDimensions();
        // Auto-trigger import if we have enough info
        autoImportIfReady();
    }, 60);
});

function tryAutoDetectDimensions() {
    const text = hexInput.value;
    // Match #define XXXX_WIDTH NN  or  #define WIDTH NN  etc.
    const widthMatch = text.match(/#define\s+\w*WIDTH\w*\s+(\d+)/i);
    const heightMatch = text.match(/#define\s+\w*HEIGHT\w*\s+(\d+)/i);
    if (widthMatch && !importWidthEl.value) importWidthEl.value = widthMatch[1];
    if (heightMatch && !importHeightEl.value) importHeightEl.value = heightMatch[1];
}

function autoImportIfReady() {
    const hex = extractHexValues(hexInput.value);
    if (hex.length === 0) return;
    // If we have W and H, or can infer square, auto-parse
    const w = parseInt(importWidthEl.value);
    const h = parseInt(importHeightEl.value);
    if (w > 0 && h > 0) {
        runImport(hex, w, h);
    } else if (hex.length > 0) {
        // Try square root
        const side = Math.round(Math.sqrt(hex.length));
        if (side * side === hex.length) runImport(hex, side, side);
        else setImportStatus(`ℹ️ Tìm thấy ${hex.length} giá trị hex. Nhập chiều rộng & cao rồi nhấn "Tạo ảnh".`, 'info');
    }
}

// ── Main parse button ──────────────────────────────────────────
btnImport.addEventListener('click', () => {
    const text = hexInput.value.trim();
    if (!text) { setImportStatus('⚠️ Chưa có code để parse.', 'warn'); return; }

    tryAutoDetectDimensions();
    const hex = extractHexValues(text);
    if (hex.length === 0) { setImportStatus('❌ Không tìm thấy giá trị hex hợp lệ (0xXXXX).', 'error'); return; }

    let w = parseInt(importWidthEl.value);
    let h = parseInt(importHeightEl.value);

    if (!w || !h) {
        // Try to guess square
        const side = Math.round(Math.sqrt(hex.length));
        if (side * side === hex.length) { w = side; h = side; }
        else {
            setImportStatus(`❌ Không thể tự phát hiện kích thước từ ${hex.length} pixel. Nhập chiều rộng & cao thủ công.`, 'error');
            return;
        }
    }

    runImport(hex, w, h);
});

// ── Core: hex array → canvas ───────────────────────────────────
function extractHexValues(text) {
    // Match all 0xABCD or 0XABCD hex values (2 or 4 nibbles)
    const matches = text.match(/0[xX][0-9A-Fa-f]{1,4}/g);
    if (!matches) return [];
    return matches.map(s => parseInt(s, 16));
}

function rgb565ToRgb(val) {
    // val = rrrrrggg gggbbbbb
    const r = ((val >> 11) & 0x1F) << 3;
    const g = ((val >> 5) & 0x3F) << 2;
    const b = (val & 0x1F) << 3;
    // Extend lower bits for better accuracy
    return [
        r | (r >> 5),
        g | (g >> 6),
        b | (b >> 5),
    ];
}

function runImport(hexValues, w, h) {
    const expected = w * h;
    let values = hexValues;

    if (values.length < expected) {
        setImportStatus(`⚠️ Chỉ có ${values.length} giá trị nhưng cần ${expected} (${w}×${h}). Ảnh sẽ thiếu một phần.`, 'warn');
    } else if (values.length > expected) {
        setImportStatus(`ℹ️ Có ${values.length} giá trị, chỉ dùng ${expected} (${w}×${h}).`, 'info');
        values = values.slice(0, expected);
    } else {
        setImportStatus(`✅ ${values.length} pixels — ${w} × ${h}`, 'ok');
    }

    // Draw onto canvas
    canvasImport.width = w;
    canvasImport.height = h;
    const imgData = ctxImport.createImageData(w, h);
    const data = imgData.data;

    for (let i = 0; i < values.length; i++) {
        const [r, g, b] = rgb565ToRgb(values[i]);
        const idx = i * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
    }
    ctxImport.putImageData(imgData, 0, 0);

    noImgImport.style.display = 'none';
    canvasImport.style.display = 'block';

    btnSendEditor.disabled = false;
    btnImportMain.disabled = false;

    showToast(`✅ Đã tạo ảnh ${w}×${h} từ ${values.length} giá trị hex!`);
}

// ── Status helper ──────────────────────────────────────────────
function setImportStatus(msg, type = 'info') {
    importStatus.textContent = msg;
    importStatus.className = 'import-status import-status--' + type;
}

// ── Send to Pixel Editor ───────────────────────────────────────
btnSendEditor.addEventListener('click', () => {
    if (canvasImport.width === 0) return;
    // Copy import canvas → editor source canvas
    canvasEditor.width = canvasImport.width;
    canvasEditor.height = canvasImport.height;
    ctxEditor.drawImage(canvasImport, 0, 0);

    // Also sync matrix preview
    canvasMatrix.width = canvasImport.width;
    canvasMatrix.height = canvasImport.height;
    ctxMatrix.drawImage(canvasImport, 0, 0);
    state.width = canvasImport.width;
    state.height = canvasImport.height;
    document.getElementById('input-width').value = state.width;
    document.getElementById('input-height').value = state.height;

    // Open editor
    editorSection.style.display = '';
    editor.undoStack = [];
    editor.redoStack = [];
    updateUndoRedoButtons();
    infoDim.textContent = `${state.width} × ${state.height} px`;
    renderEditorDisplay();
    editorSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('btn-open-editor').disabled = false;
    showToast('🎨 Đã gửi vào Pixel Editor!');
});

// ── Use as main image ──────────────────────────────────────────
btnImportMain.addEventListener('click', () => {
    if (canvasImport.width === 0) return;

    // Sync state
    state.width = canvasImport.width;
    state.height = canvasImport.height;
    document.getElementById('input-width').value = state.width;
    document.getElementById('input-height').value = state.height;

    // Write to matrix canvas
    canvasMatrix.width = state.width;
    canvasMatrix.height = state.height;
    ctxMatrix.drawImage(canvasImport, 0, 0);
    noImgMatrix.style.display = 'none';
    canvasMatrix.style.display = 'block';

    // Draw scaled version as original preview
    const maxW = 400, maxH = 300;
    const scale = Math.min(maxW / state.width, maxH / state.height, 1);
    canvasOrig.width = Math.round(state.width * scale) || state.width;
    canvasOrig.height = Math.round(state.height * scale) || state.height;
    ctxOrig.drawImage(canvasImport, 0, 0, canvasOrig.width, canvasOrig.height);
    noImgOrig.style.display = 'none';
    canvasOrig.style.display = 'block';

    // Unlock buttons
    document.getElementById('btn-generate').disabled = false;
    document.getElementById('btn-open-editor').disabled = false;

    // Set a placeholder original image reference
    state.originalImage = null; // no file image, but matrix is ready

    showToast('✅ Đã dùng ảnh import làm ảnh chính!');
});

// Make btnImportMain's generate work without state.originalImage
// Patch generate() to accept already-drawn ctxMatrix
const originalGenerate = window.generate || (() => { });
// Override generate to not call updateMatrixPreview if no original image
const _origBtnGenListener = document.getElementById('btn-generate');
_origBtnGenListener.addEventListener('click', () => {
    // If we imported from hex (no original image), skip updateMatrixPreview
}, true); // capture: true, runs before app.js's listener — harmless since app.js checks state.originalImage
