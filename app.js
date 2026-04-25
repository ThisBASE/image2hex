'use strict';

// ── State ──────────────────────────────────────────────────────────────────
const state = {
  originalImage: null,
  generatedCode: null,
  varName: 'my_image',
  width: 64,
  height: 32,
};

// ── DOM refs ───────────────────────────────────────────────────────────────
const uploadZone = document.getElementById('upload-zone');
const fileInput = document.getElementById('file-input');
const canvasOrig = document.getElementById('canvas-original');
const canvasMatrix = document.getElementById('canvas-matrix');
const ctxOrig = canvasOrig.getContext('2d');
const ctxMatrix = canvasMatrix.getContext('2d', { willReadFrequently: true });
const btnGenerate = document.getElementById('btn-generate');
const outputSection = document.getElementById('output-section');
const codeBlock = document.getElementById('code-block');
const statPixels = document.getElementById('stat-pixels');
const statBytes = document.getElementById('stat-bytes');
const statSize = document.getElementById('stat-size');
const noImgOrig = document.getElementById('no-img-orig');
const noImgMatrix = document.getElementById('no-img-matrix');
const toast = document.getElementById('toast');

// ── Upload / Drag & Drop ───────────────────────────────────────────────────
uploadZone.addEventListener('click', () => fileInput.click());

uploadZone.addEventListener('dragover', e => {
  e.preventDefault();
  uploadZone.classList.add('dragover');
});
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
uploadZone.addEventListener('drop', e => {
  e.preventDefault();
  uploadZone.classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) loadImage(file);
  else showToast('⚠️ Vui lòng thả file ảnh hợp lệ!', 'warn');
});

fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) loadImage(fileInput.files[0]);
  fileInput.value = '';
});

function loadImage(file) {
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      state.originalImage = img;
      drawOriginal(img);
      updateMatrixPreview();
      btnGenerate.disabled = false;
      showToast('✅ Ảnh đã tải thành công!');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function drawOriginal(img) {
  // Fit inside 400×300 for display
  const maxW = 400, maxH = 300;
  const scale = Math.min(maxW / img.width, maxH / img.height, 1);
  canvasOrig.width = Math.round(img.width * scale);
  canvasOrig.height = Math.round(img.height * scale);
  ctxOrig.drawImage(img, 0, 0, canvasOrig.width, canvasOrig.height);
  noImgOrig.style.display = 'none';
  canvasOrig.style.display = 'block';
}

// ── Settings listeners ─────────────────────────────────────────────────────
document.getElementById('input-width').addEventListener('input', e => {
  state.width = Math.max(1, parseInt(e.target.value) || 64);
  updateMatrixPreview();
});
document.getElementById('input-height').addEventListener('input', e => {
  state.height = Math.max(1, parseInt(e.target.value) || 32);
  updateMatrixPreview();
});
document.getElementById('input-varname').addEventListener('input', e => {
  state.varName = e.target.value.replace(/[^a-zA-Z0-9_]/g, '_') || 'my_image';
});

// Presets
document.querySelectorAll('.preset-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const [w, h] = btn.dataset.size.split('x').map(Number);
    state.width = w; state.height = h;
    document.getElementById('input-width').value = w;
    document.getElementById('input-height').value = h;
    updateMatrixPreview();
  });
});

// ── Matrix Preview ─────────────────────────────────────────────────────────
function updateMatrixPreview() {
  if (!state.originalImage) return;
  const w = state.width, h = state.height;
  canvasMatrix.width = w;
  canvasMatrix.height = h;

  // Draw scaled image
  ctxMatrix.drawImage(state.originalImage, 0, 0, w, h);

  // Optional dithering
  const dither = document.getElementById('chk-dither').checked;
  if (dither) floydSteinberg(ctxMatrix, w, h);

  noImgMatrix.style.display = 'none';
  canvasMatrix.style.display = 'block';
}

// ── Floyd-Steinberg Dithering ──────────────────────────────────────────────
function floydSteinberg(ctx, w, h) {
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;

      // Quantize to RGB565 levels
      const oldR = data[i], oldG = data[i + 1], oldB = data[i + 2];
      const newR = Math.round(oldR / 255 * 31) / 31 * 255;
      const newG = Math.round(oldG / 255 * 63) / 63 * 255;
      const newB = Math.round(oldB / 255 * 31) / 31 * 255;

      data[i] = newR;
      data[i + 1] = newG;
      data[i + 2] = newB;

      const errR = oldR - newR;
      const errG = oldG - newG;
      const errB = oldB - newB;

      // Distribute error to neighbors
      const spread = [
        [x + 1, y, 7 / 16],
        [x - 1, y + 1, 3 / 16],
        [x, y + 1, 5 / 16],
        [x + 1, y + 1, 1 / 16],
      ];
      for (const [nx, ny, factor] of spread) {
        if (nx < 0 || nx >= w || ny >= h) continue;
        const ni = (ny * w + nx) * 4;
        data[ni] = clamp(data[ni] + errR * factor);
        data[ni + 1] = clamp(data[ni + 1] + errG * factor);
        data[ni + 2] = clamp(data[ni + 2] + errB * factor);
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

function clamp(v) { return Math.max(0, Math.min(255, Math.round(v))); }

// ── RGB565 Conversion ──────────────────────────────────────────────────────
function toRGB565(r, g, b) {
  const r5 = (r >> 3) & 0x1F;
  const g6 = (g >> 2) & 0x3F;
  const b5 = (b >> 3) & 0x1F;
  return (r5 << 11) | (g6 << 5) | b5;
}

function swapBytes(val) {
  return ((val & 0xFF) << 8) | ((val >> 8) & 0xFF);
}

// ── Generate ───────────────────────────────────────────────────────────────
btnGenerate.addEventListener('click', generate);

function generate() {
  // If an original image is loaded, re-render the matrix from it.
  // If not (e.g. imported from hex), the matrix canvas already has the data.
  if (state.originalImage) updateMatrixPreview();
  else if (canvasMatrix.width === 0) return; // nothing to generate

  const w = state.width, h = state.height;
  const imgData = ctxMatrix.getImageData(0, 0, w, h);
  const data = imgData.data;
  const byteSwap = document.getElementById('chk-byteswap').checked;
  const progmem = document.getElementById('chk-progmem').checked;
  const varName = document.getElementById('input-varname').value.replace(/[^a-zA-Z0-9_]/g, '_') || 'my_image';
  const colsPerLine = parseInt(document.getElementById('input-cols').value) || 16;

  const pixelCount = w * h;
  const hexValues = [];

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    let val = toRGB565(data[idx], data[idx + 1], data[idx + 2]);
    if (byteSwap) val = swapBytes(val);
    hexValues.push('0x' + val.toString(16).toUpperCase().padStart(4, '0'));
  }

  // Build output
  const progmemStr = progmem ? ' PROGMEM' : '';
  const date = new Date().toLocaleString('vi-VN');
  const lines = [
    `// ╔══════════════════════════════════════════════════════════╗`,
    `// ║         Generated by Image2Hex for ESP32 HUB75          ║`,
    `// ║   ESP32-HUB75-MatrixPanel-DMA Display Library v3.x      ║`,
    `// ╚══════════════════════════════════════════════════════════╝`,
    `// Date    : ${date}`,
    `// Image   : ${w} x ${h} pixels`,
    `// Format  : RGB565 (uint16_t)`,
    `// PROGMEM : ${progmem}`,
    `// ByteSwap: ${byteSwap}`,
    ``,
    `#pragma once`,
    `#include <Arduino.h>`,
    ``,
    `#define ${varName.toUpperCase()}_WIDTH   ${w}`,
    `#define ${varName.toUpperCase()}_HEIGHT  ${h}`,
    `#define ${varName.toUpperCase()}_PIXELS  ${pixelCount}`,
    ``,
    `const uint16_t ${varName}[${pixelCount}]${progmemStr} = {`,
  ];

  for (let i = 0; i < hexValues.length; i += colsPerLine) {
    const chunk = hexValues.slice(i, i + colsPerLine);
    const isLast = i + colsPerLine >= hexValues.length;
    lines.push('  ' + chunk.join(', ') + (isLast ? '' : ','));
  }

  lines.push('};');
  lines.push('');
  lines.push(`// Usage:`);
  lines.push(`// dma_display->drawRGBBitmap(0, 0, ${varName}, ${varName.toUpperCase()}_WIDTH, ${varName.toUpperCase()}_HEIGHT);`);

  const code = lines.join('\n');
  state.generatedCode = code;
  state.varName = varName;
  state.width = w;
  state.height = h;

  // Display
  codeBlock.textContent = code;
  statPixels.textContent = pixelCount.toLocaleString();
  statBytes.textContent = (pixelCount * 2).toLocaleString() + ' B';
  statSize.textContent = `${w} × ${h}`;

  outputSection.classList.add('visible');
  setTimeout(() => outputSection.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  showToast('✅ Tạo code thành công!');
}

// ── Download ───────────────────────────────────────────────────────────────
document.getElementById('btn-download-h').addEventListener('click', () => {
  if (!state.generatedCode) return;
  downloadFile(state.varName + '.h', state.generatedCode, 'text/plain');
  showToast('📥 Đã tải file .h');
});

document.getElementById('btn-download-bin').addEventListener('click', () => {
  if (!state.originalImage) return;
  updateMatrixPreview();
  const w = state.width, h = state.height;
  const imgData = ctxMatrix.getImageData(0, 0, w, h);
  const data = imgData.data;
  const byteSwap = document.getElementById('chk-byteswap').checked;
  const buf = new Uint8Array(w * h * 2);

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    let val = toRGB565(data[idx], data[idx + 1], data[idx + 2]);
    if (byteSwap) val = swapBytes(val);
    buf[i * 2] = val & 0xFF;         // Little-endian low byte
    buf[i * 2 + 1] = (val >> 8) & 0xFF; // Little-endian high byte
  }

  const blob = new Blob([buf], { type: 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (document.getElementById('input-varname').value || 'image') + '.bin';
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('📥 Đã tải file .bin');
});

function downloadFile(name, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ── Copy ───────────────────────────────────────────────────────────────────
document.getElementById('btn-copy').addEventListener('click', async () => {
  if (!state.generatedCode) return;
  try {
    await navigator.clipboard.writeText(state.generatedCode);
    const btn = document.getElementById('btn-copy');
    btn.classList.add('success');
    btn.innerHTML = '✔ Đã sao chép!';
    setTimeout(() => {
      btn.classList.remove('success');
      btn.innerHTML = '📋 Copy Code';
    }, 2000);
    showToast('📋 Đã sao chép vào clipboard!');
  } catch {
    showToast('❌ Không thể sao chép!', 'error');
  }
});

// ── Dither/settings live update ────────────────────────────────────────────
['chk-dither', 'chk-byteswap', 'chk-progmem'].forEach(id => {
  document.getElementById(id)?.addEventListener('change', () => {
    updateMatrixPreview();
  });
});

// ── Toast ──────────────────────────────────────────────────────────────────
let toastTimer = null;
function showToast(msg, type = 'info') {
  toast.textContent = msg;
  toast.className = 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
}
