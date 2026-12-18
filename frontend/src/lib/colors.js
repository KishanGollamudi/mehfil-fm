// Color extraction utility for dynamic song-driven color system
// Extracts dominant/accent colors from album art with CORS fallback

let colorCache = new Map();

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h, s, l = (max + min) / 2;
  if (max === min) { h = s = 0; }
  else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}

function hslToRgb(h, s, l) {
  h /= 360; s /= 100; l /= 100;
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1/6) return p + (q - p) * 6 * t;
    if (t < 1/2) return q;
    if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
    return p;
  };
  let r, g, b;
  if (s === 0) { r = g = b = l; }
  else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1/3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1/3);
  }
  return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
}

function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
}

function adjustColor(hex, amount) {
  const num = parseInt(hex.replace('#', ''), 16);
  const r = Math.max(0, Math.min(255, (num >> 16) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00FF) + amount));
  const b = Math.max(0, Math.min(255, (num & 0x0000FF) + amount));
  return rgbToHex(r, g, b);
}

function getLuminance(r, g, b) {
  const a = [r, g, b].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
}

function isLightColor(r, g, b) {
  return getLuminance(r, g, b) > 0.5;
}

export async function extractColorsFromImage(imageUrl) {
  if (!imageUrl) return getDefaultColors();
  
  const cacheKey = imageUrl;
  if (colorCache.has(cacheKey)) return colorCache.get(cacheKey);

  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = imageUrl;
    });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    
    const size = 100;
    canvas.width = size;
    canvas.height = size;
    ctx.drawImage(img, 0, 0, size, size);
    
    const imageData = ctx.getImageData(0, 0, size, size);
    const pixels = imageData.data;
    
    const colorCounts = new Map();
    let totalPixels = 0;
    
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], a = pixels[i + 3];
      if (a < 128) continue;
      
      // Skip near-white and near-black
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (max - min < 20 && max > 200) continue; // near white
      if (max < 30) continue; // near black
      
      // Quantize colors
      const qr = Math.round(r / 16) * 16;
      const qg = Math.round(g / 16) * 16;
      const qb = Math.round(b / 16) * 16;
      const key = `${qr},${qg},${qb}`;
      
      colorCounts.set(key, (colorCounts.get(key) || 0) + 1);
      totalPixels++;
    }
    
    if (totalPixels === 0) return getDefaultColors();
    
    // Find dominant color
    let dominantKey = '';
    let dominantCount = 0;
    for (const [key, count] of colorCounts.entries()) {
      if (count > dominantCount) {
        dominantCount = count;
        dominantKey = key;
      }
    }
    
    const [dr, dg, db] = dominantKey.split(',').map(Number);
    const dominantHsl = rgbToHsl(dr, dg, db);
    
    // Find accent color (complementary or triadic)
    let accentH = (dominantHsl.h + 180) % 360; // complementary
    const accentHsl = { h: accentH, s: Math.min(dominantHsl.s + 20, 90), l: Math.min(dominantHsl.l + 10, 70) };
    const accentRgb = hslToRgb(accentHsl.h, accentHsl.s, accentHsl.l);
    
    // Ensure accent has good contrast
    if (isLightColor(accentRgb.r, accentRgb.g, accentRgb.b)) {
      accentHsl.l = Math.max(accentHsl.l - 40, 30);
    }
    const finalAccentRgb = hslToRgb(accentHsl.h, accentHsl.s, accentHsl.l);
    
    // Dark theme colors
    const dominantRgb = { r: dr, g: dg, b: db };
    const isLight = isLightColor(dr, dg, db);
    
    const baseL = isLight ? 8 : 5;
    const elevatedL = isLight ? 12 : 9;
    const panelL = isLight ? 10 : 7;
    
    const bgBase = hslToRgb(dominantHsl.h, Math.min(dominantHsl.s * 0.3, 15), baseL);
    const bgElevated = hslToRgb(dominantHsl.h, Math.min(dominantHsl.s * 0.4, 18), elevatedL);
    const bgPanel = hslToRgb(dominantHsl.h, Math.min(dominantHsl.s * 0.35, 16), panelL);
    
    const colors = {
      '--bg-base': rgbToHex(bgBase.r, bgBase.g, bgBase.b),
      '--bg-elevated': rgbToHex(bgElevated.r, bgElevated.g, bgElevated.b),
      '--bg-panel': rgbToHex(bgPanel.r, bgPanel.g, bgPanel.b),
      '--accent': rgbToHex(finalAccentRgb.r, finalAccentRgb.g, finalAccentRgb.b),
      '--accent-soft': rgbToHex(
        Math.min(255, finalAccentRgb.r + 40),
        Math.min(255, finalAccentRgb.g + 40),
        Math.min(255, finalAccentRgb.b + 40)
      ),
      '--accent-rgb': `${finalAccentRgb.r}, ${finalAccentRgb.g}, ${finalAccentRgb.b}`,
      '--dominant-rgb': `${dr}, ${dg}, ${db}`,
    };
    
    colorCache.set(cacheKey, colors);
    return colors;
  } catch (error) {
    console.warn('Color extraction failed, using fallback:', error);
    return getDefaultColors();
  }
}

function getDefaultColors() {
  return {
    '--bg-base': '#1d150b',
    '--bg-elevated': '#221a0f',
    '--bg-panel': '#1d150b',
    '--accent': '#dc9b3c',
    '--accent-soft': '#e8b45e',
    '--accent-rgb': '220, 155, 60',
    '--dominant-rgb': '29, 21, 11',
  };
}

export function applyColors(colors) {
  const root = document.documentElement;
  for (const [prop, value] of Object.entries(colors)) {
    root.style.setProperty(prop, value);
  }
}

export function resetColors() {
  const defaults = getDefaultColors();
  applyColors(defaults);
}