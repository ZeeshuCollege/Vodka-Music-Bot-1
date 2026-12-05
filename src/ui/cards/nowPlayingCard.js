import { createCanvas, loadImage } from '@napi-rs/canvas';
import { formatDuration } from '../../utils/duration.js';
import { formatSourceLabel } from '../../audio/sourceResolver.js';

const CARD_WIDTH = 820;
const CARD_HEIGHT = 240;
const MAX_THUMBNAIL_CACHE = 5;
/** @type {Map<string, import('@napi-rs/canvas').Image>} */
const thumbnailCache = new Map();

/**
 * Truncates text to fit cleanly within maxWidth pixels on the canvas.
 * @param {import('@napi-rs/canvas').SKRSContext2D} ctx
 * @param {string} text
 * @param {number} maxWidth
 * @returns {string}
 */
function fitText(ctx, text, maxWidth) {
  const value = String(text || '').trim();
  if (!value) return '';
  if (ctx.measureText(value).width <= maxWidth) return value;

  let truncated = value;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}…`;
}

/**
 * Draws a rounded rectangle path.
 */
function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Safely fetches and decodes a remote track thumbnail with a short timeout.
 * Returns null if missing, non-HTTP(S), or unreachable.
 * @param {string | null | undefined} url
 */
async function tryLoadThumbnail(url) {
  if (!url || typeof url !== 'string') return null;
  if (!/^https?:\/\//i.test(url)) return null;

  if (thumbnailCache.has(url)) {
    return thumbnailCache.get(url);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const arrayBuffer = await response.arrayBuffer();
    const image = await loadImage(Buffer.from(arrayBuffer));

    while (thumbnailCache.size >= MAX_THUMBNAIL_CACHE) {
      const oldestKey = thumbnailCache.keys().next().value;
      if (!oldestKey) break;
      thumbnailCache.delete(oldestKey);
    }
    thumbnailCache.set(url, image);
    return image;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Renders the wide blurred Now Playing banner card PNG shown in Screenshot 1.
 * @param {{
 *   title: string,
 *   author: string,
 *   sourceName?: string,
 *   requesterName?: string,
 *   thumbnail?: string | null,
 *   positionMs?: number,
 *   durationMs?: number,
 *   isStream?: boolean
 * }} data
 * @returns {Promise<Buffer>}
 */
export async function renderNowPlayingBanner(data) {
  const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const ctx = canvas.getContext('2d');

  // Clip entire banner to rounded rectangle
  roundRectPath(ctx, 0, 0, CARD_WIDTH, CARD_HEIGHT, 20);
  ctx.clip();

  // Base fallback atmospheric gradient
  const bgGradient = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  bgGradient.addColorStop(0, '#2a1d32');
  bgGradient.addColorStop(0.5, '#1d2236');
  bgGradient.addColorStop(1, '#12151f');
  ctx.fillStyle = bgGradient;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const artwork = await tryLoadThumbnail(data.thumbnail);
  if (artwork) {
    ctx.save();
    ctx.filter = 'blur(26px)';
    // Scale to cover and slightly overscan to prevent transparent edges after blur
    const scale = Math.max(CARD_WIDTH / artwork.width, CARD_HEIGHT / artwork.height) * 1.15;
    const drawW = artwork.width * scale;
    const drawH = artwork.height * scale;
    const drawX = (CARD_WIDTH - drawW) / 2;
    const drawY = (CARD_HEIGHT - drawH) / 2;
    ctx.drawImage(artwork, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  // Dark scrim for crisp foreground legibility
  const scrim = ctx.createLinearGradient(0, 0, CARD_WIDTH, 0);
  scrim.addColorStop(0, 'rgba(12, 14, 22, 0.58)');
  scrim.addColorStop(0.45, 'rgba(12, 14, 22, 0.72)');
  scrim.addColorStop(1, 'rgba(12, 14, 22, 0.82)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Circular album artwork on the left
  const artCenterX = 112;
  const artCenterY = CARD_HEIGHT / 2;
  const artRadius = 76;

  ctx.save();
  ctx.beginPath();
  ctx.arc(artCenterX, artCenterY, artRadius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (artwork) {
    const scale = Math.max((artRadius * 2) / artwork.width, (artRadius * 2) / artwork.height);
    const w = artwork.width * scale;
    const h = artwork.height * scale;
    ctx.drawImage(artwork, artCenterX - w / 2, artCenterY - h / 2, w, h);
  } else {
    const discGrad = ctx.createRadialGradient(artCenterX, artCenterY, 10, artCenterX, artCenterY, artRadius);
    discGrad.addColorStop(0, '#38bdf8');
    discGrad.addColorStop(0.4, '#1e293b');
    discGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = discGrad;
    ctx.fillRect(artCenterX - artRadius, artCenterY - artRadius, artRadius * 2, artRadius * 2);
  }
  ctx.restore();

  // Subtle ring around circular art
  ctx.beginPath();
  ctx.arc(artCenterX, artCenterY, artRadius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Right metadata column
  const textX = 218;
  const textMaxW = CARD_WIDTH - textX - 32;

  // Source pill badge (e.g. YOUTUBE)
  const sourceText = formatSourceLabel(data.sourceName).toUpperCase();
  ctx.font = 'bold 12px sans-serif';
  const pillW = Math.min(ctx.measureText(sourceText).width + 22, 200);
  const pillH = 24;
  roundRectPath(ctx, textX, 28, pillW, pillH, 12);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.textBaseline = 'middle';
  ctx.fillText(fitText(ctx, sourceText, pillW - 16), textX + 11, 28 + pillH / 2);

  // Track title
  ctx.font = 'bold 21px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(fitText(ctx, data.title || 'Unknown Track', textMaxW), textX, 84);

  // Artist / uploader
  ctx.font = '16px sans-serif';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.fillText(fitText(ctx, data.author || 'Unknown Artist', textMaxW), textX, 114);

  // Requested by line
  ctx.font = '14px sans-serif';
  ctx.fillStyle = '#60a5fa';
  const requesterLabel = data.requesterName ? `Requested by ${data.requesterName}` : 'Requested by Member';
  ctx.fillText(fitText(ctx, requesterLabel, textMaxW), textX, 144);

  // Progress bar
  const barX = textX;
  const barY = 186;
  const barW = textMaxW;
  const barH = 5;

  const isStream = Boolean(data.isStream);
  const duration = Math.max(0, Number(data.durationMs ?? 0));
  const position = Math.max(0, Math.min(Number(data.positionMs ?? 0), duration || 0));
  const ratio = isStream ? 1 : duration > 0 ? Math.min(1, position / duration) : 0;

  roundRectPath(ctx, barX, barY, barW, barH, 3);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fill();

  const fillW = Math.max(6, Math.round(barW * ratio));
  roundRectPath(ctx, barX, barY, fillW, barH, 3);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Thumb circle
  const knobX = Math.max(barX + 5, Math.min(barX + barW - 5, barX + fillW));
  ctx.beginPath();
  ctx.arc(knobX, barY + barH / 2, 6.5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Timestamps under progress bar
  ctx.font = '12px sans-serif';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
  ctx.textBaseline = 'top';
  const leftTime = isStream ? 'LIVE' : formatDuration(position, false);
  const rightTime = isStream ? 'LIVE' : formatDuration(duration, false);
  ctx.fillText(leftTime, barX, barY + 12);

  const rightWidth = ctx.measureText(rightTime).width;
  ctx.fillText(rightTime, barX + barW - rightWidth, barY + 12);

  return canvas.encode('png');
}
