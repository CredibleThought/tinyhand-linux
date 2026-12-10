// Turns a picture of a hand holding a stick into a TinyHand hand: removes a
// white background, fits it to the 1024x1536 canvas the built-in hands use,
// measures where the fingertip, wrist and stick are, and saves the pieces.
// A port of tools/cutout-white.py and tools/prepare-assets.py, matching the
// Windows app's HandImporter.
//
// Only imported by prefs.js: it needs GdkPixbuf, which the shell side avoids.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {RED, loadHands, userHandsDir} from './hands.js';

export const WIDTH = 1024;
export const HEIGHT = 1536;
const OUT_WIDTH = 512;
const THUMB = 96;
const WHITE = 244;       // every channel at or above this counts as background
const MIN_REGION = 1500; // smaller white areas are highlights on the hand, not background
const EDGE = 200;        // edge pixels fade from opaque (at EDGE) to clear (at 255)

export const PROMPT =
    'Redraw the hand in this image as [describe your hand, for example: a golden robot hand, a furry cat paw, ' +
    'a hand made of ice]. Keep exactly the same pose, size and position: the index finger points straight up ' +
    'near the top of the image, and the hand grips the top of a straight vertical stick that runs down to the ' +
    'bottom edge. Keep the stick plain and thin. Use a plain pure white background with no shadow, floor, ' +
    'text or border. Same 2:3 portrait image size.';

/** A problem with the picture itself, worded for the user. */
export class PictureError extends Error {}

// --- pixels ----------------------------------------------------------------

/** The pixbuf's pixels as tightly packed RGBA. */
function readPixels(pixbuf) {
    if (!pixbuf.get_has_alpha())
        pixbuf = pixbuf.add_alpha(false, 0, 0, 0);
    const w = pixbuf.get_width(), h = pixbuf.get_height(), stride = pixbuf.get_rowstride();
    const src = pixbuf.read_pixel_bytes().toArray();
    if (stride === w * 4)
        return new Uint8Array(src.subarray(0, w * h * 4));
    const px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
        px.set(src.subarray(y * stride, y * stride + w * 4), y * w * 4);
    return px;
}

function fromPixels(px, w, h) {
    return GdkPixbuf.Pixbuf.new_from_bytes(GLib.Bytes.new(px), GdkPixbuf.Colorspace.RGB, true, 8, w, h, w * 4);
}

function blank(w, h, alpha = true, fill = 0) {
    const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, alpha, 8, w, h);
    pixbuf.fill(fill);
    return pixbuf;
}

/** True when the corners are see-through, so there is no background to remove. */
function hasTransparentBackground(pixbuf) {
    if (!pixbuf.get_has_alpha())
        return false;
    const px = readPixels(pixbuf);
    const w = pixbuf.get_width(), h = pixbuf.get_height();
    return [0, w - 1, (h - 1) * w, h * w - 1].filter(i => px[i * 4 + 3] < 128).length >= 3;
}

/**
 * Makes large white areas transparent, including white gaps enclosed by the
 * hand, keeps soft edges, and takes the white out of edge colours.
 */
function cutout(pixbuf) {
    const w = pixbuf.get_width(), h = pixbuf.get_height(), n = w * h;
    const px = readPixels(pixbuf);
    const lo = new Uint8Array(n);
    for (let i = 0; i < n; i++)
        lo[i] = Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);

    // Connected white regions big enough to be background.
    const minRegion = MIN_REGION * n / (WIDTH * HEIGHT);
    const background = new Uint8Array(n);
    const seen = new Uint8Array(n);
    const queue = new Int32Array(n);
    for (let start = 0; start < n; start++) {
        if (lo[start] < WHITE || seen[start])
            continue;
        let head = 0, tail = 0;
        queue[tail++] = start;
        seen[start] = 1;
        while (head < tail) {
            const i = queue[head++];
            const x = i % w;
            // Left, right, up, down; -1 marks a neighbour off the edge.
            const left = x > 0 ? i - 1 : -1;
            const right = x < w - 1 ? i + 1 : -1;
            const up = i >= w ? i - w : -1;
            const down = i < n - w ? i + w : -1;
            for (const j of [left, right, up, down]) {
                if (j >= 0 && lo[j] >= WHITE && !seen[j]) {
                    seen[j] = 1;
                    queue[tail++] = j;
                }
            }
        }
        // queue[0..tail) holds the region just found.
        if (tail >= minRegion) {
            for (let k = 0; k < tail; k++)
                background[queue[k]] = 1;
        }
    }

    // A band three pixels wide around the background fades by how white it is.
    let band = background;
    for (let step = 0; step < 3; step++) {
        const grown = band.slice();
        for (let i = 0; i < n; i++) {
            if (band[i])
                continue;
            const x = i % w;
            if ((x > 0 && band[i - 1]) || (x < w - 1 && band[i + 1]) ||
                (i >= w && band[i - w]) || (i < n - w && band[i + w]))
                grown[i] = 1;
        }
        band = grown;
    }

    for (let i = 0; i < n; i++) {
        let alpha = 1;
        if (background[i])
            alpha = 0;
        else if (band[i])
            alpha = Math.min(1, Math.max(0, (255 - lo[i]) / (255 - EDGE)));
        const a = Math.max(alpha, 1e-3);
        for (let c = 0; c < 3; c++)
            px[i * 4 + c] = Math.round(Math.min(255, Math.max(0, (px[i * 4 + c] - 255 * (1 - a)) / a)));
        px[i * 4 + 3] = Math.round(alpha * 255);
    }
    return fromPixels(px, w, h);
}

/** Scales the picture to the canvas height and centres it, like the built-in hands. */
function fit(pixbuf) {
    const canvas = blank(WIDTH, HEIGHT);
    const scale = Math.min(HEIGHT / pixbuf.get_height(), WIDTH / pixbuf.get_width());
    const w = Math.max(1, Math.min(WIDTH, Math.round(pixbuf.get_width() * scale)));
    const h = Math.max(1, Math.min(HEIGHT, Math.round(pixbuf.get_height() * scale)));
    const scaled = pixbuf.scale_simple(w, h, GdkPixbuf.InterpType.HYPER);
    scaled.copy_area(0, 0, w, h, canvas, Math.floor((WIDTH - w) / 2), 0);
    return canvas;
}

/** Loads a picture and returns it cut out and fitted to the 1024x1536 canvas. */
export function prepare(path) {
    let original;
    try {
        original = GdkPixbuf.Pixbuf.new_from_file(path);
    } catch (e) {
        throw new PictureError(`Could not read that picture: ${e.message}`);
    }
    original = original.apply_embedded_orientation() ?? original;
    // Work at about the canvas size: big photos would be slow and gain nothing.
    const scale = Math.min(1, WIDTH * 1.5 / original.get_width(), HEIGHT * 1.5 / original.get_height());
    let working = original;
    if (scale < 1) {
        working = original.scale_simple(Math.max(1, Math.round(original.get_width() * scale)),
            Math.max(1, Math.round(original.get_height() * scale)), GdkPixbuf.InterpType.BILINEAR);
    }
    if (!hasTransparentBackground(working))
        working = cutout(working);
    return fit(working);
}

// --- measuring -------------------------------------------------------------

/**
 * Finds the fingertip (the top of the picture), the wrist (where the hand
 * narrows to the stick) and the stick. Same method as the macOS app.
 * Positions are fractions of the canvas.
 */
export function measure(canvas) {
    const w = canvas.get_width(), h = canvas.get_height();
    const px = readPixels(canvas);
    const first = new Int32Array(h).fill(-1);
    const last = new Int32Array(h);
    const counts = new Int32Array(h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (px[(y * w + x) * 4 + 3] <= 128)
                continue;
            if (first[y] < 0)
                first[y] = x;
            last[y] = x;
            counts[y]++;
        }
    }
    const center = y => (first[y] < 0 ? 0.5 : (first[y] + last[y]) / 2 / w);
    const findFrom = (from, test) => {
        for (let y = from; y < h; y++) {
            if (test(counts[y]))
                return y;
        }
        return -1;
    };

    const top = findFrom(0, c => c > 0);
    if (top < 0)
        throw new PictureError('The picture is empty after removing the background.');
    const searchEnd = Math.min(h, top + Math.floor(0.45 * h));
    let maxW = 0;
    for (let y = top; y < searchEnd; y++)
        maxW = Math.max(maxW, counts[y]);
    const fist = findFrom(top, c => c > 0.6 * maxW);
    const wrist = findFrom(fist, c => c < 0.35 * maxW);
    if (wrist < 0)
        throw new PictureError('Could not find where the hand meets the stick. The hand needs a straight stick below it.');
    const rodW = counts[Math.min(h - 1, wrist + Math.floor(h / 50))];
    let lastRow = h - 1;
    while (lastRow > 0 && counts[lastRow] === 0)
        lastRow--;
    const handle = findFrom(Math.min(h - 1, wrist + Math.floor(h / 33)), c => c > 1.8 * rodW);
    const rodEnd = handle >= 0 ? handle : lastRow;
    if (rodEnd <= wrist + h / 50)
        throw new PictureError('The stick below the hand is too short.');

    let minX = w, maxX = 0;
    for (let y = top; y < wrist; y++) {
        if (first[y] < 0)
            continue;
        minX = Math.min(minX, first[y]);
        maxX = Math.max(maxX, last[y]);
    }

    return {
        handTop: Math.max(0, top - 0.004 * h) / h,
        tip: top / h,
        wrist: wrist / h,
        rodEnd: rodEnd / h,
        tipX: center(Math.min(h - 1, top + Math.floor(h / 200))),
        rodX: center(Math.floor((wrist + rodEnd) / 2)),
        handMinX: minX / w,
        handMaxX: maxX / w,
    };
}

/** Things about the measurements that suggest the picture will not point well, or null. */
export function warning(g) {
    if (g.wrist - g.handTop > 0.6)
        return 'The hand looks very long. Check the wrist line sits where the hand meets the stick.';
    if (g.wrist - g.handTop < 0.08)
        return 'The hand looks very small. Check the wrist line sits where the hand meets the stick.';
    if (g.rodEnd - g.wrist < 0.15)
        return 'The stick is short, so the hand may not reach the bottom of the screen.';
    if (Math.abs(g.tipX - g.rodX) > 0.3)
        return 'The fingertip is far to the side of the stick. Check the fingertip marker.';
    return null;
}

/** A colour for the ink, from the hand's own colours, as #RRGGBB. */
export function guessInk(canvas, g) {
    const px = readPixels(canvas);
    const w = canvas.get_width(), h = canvas.get_height();
    let r = 0, gr = 0, b = 0, total = 0;
    for (let y = Math.floor(g.handTop * h); y < Math.floor(g.wrist * h); y += 2) {
        for (let x = 0; x < w; x += 2) {
            const i = (y * w + x) * 4;
            if (px[i + 3] < 200)
                continue;
            const rr = px[i], gg = px[i + 1], bb = px[i + 2];
            // Favour colourful pixels over greys, highlights and shadows.
            const weight = 0.05 + (Math.max(rr, gg, bb) - Math.min(rr, gg, bb)) / 255;
            r += rr * weight;
            gr += gg * weight;
            b += bb * weight;
            total += weight;
        }
    }
    if (total === 0)
        return RED;
    let c = [r / total, gr / total, b / total];
    // Very light ink is hard to see; darken it a little.
    if ((Math.max(...c) + Math.min(...c)) / 2 / 255 > 0.8)
        c = c.map(v => v * 3 / 4);
    return `#${c.map(v => Math.floor(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

// --- saving ----------------------------------------------------------------

function slice(canvas, y0, y1) {
    const top = Math.round(y0 * canvas.get_height());
    const height = Math.max(1, Math.min(canvas.get_height() - top, Math.round(y1 * canvas.get_height()) - top));
    const outH = Math.max(1, Math.round(height * OUT_WIDTH / canvas.get_width()));
    return canvas.new_subpixbuf(0, top, canvas.get_width(), height)
        .scale_simple(OUT_WIDTH, outH, GdkPixbuf.InterpType.HYPER);
}

/** The square toolbar icon: the hand, cropped and centred. */
export function thumbnail(canvas, m) {
    const w = canvas.get_width(), h = canvas.get_height();
    const side = Math.max((m.handMaxX - m.handMinX) * w, (m.wrist - m.handTop) * h) * 1.06;
    const cx = (m.handMinX + m.handMaxX) / 2 * w;
    const cy = (m.handTop + m.wrist) / 2 * h;
    const x0 = Math.max(0, Math.floor(cx - side / 2)), y0 = Math.max(0, Math.floor(cy - side / 2));
    const x1 = Math.min(w, Math.floor(cx + side / 2)), y1 = Math.min(h, Math.floor(cy + side / 2));
    const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
    const scale = Math.min(THUMB / bw, THUMB / bh);
    const dw = Math.max(1, Math.round(bw * scale)), dh = Math.max(1, Math.round(bh * scale));
    const crop = canvas.new_subpixbuf(x0, y0, bw, bh).scale_simple(dw, dh, GdkPixbuf.InterpType.HYPER);
    const result = blank(THUMB, THUMB);
    crop.copy_area(0, 0, dw, dh, result, Math.floor((THUMB - dw) / 2), Math.floor((THUMB - dh) / 2));
    return result;
}

function savePng(pixbuf, path) {
    pixbuf.savev(path, 'png', [], []);
}

/** A folder name for a new hand, from its title. */
function newId(title) {
    let slug = title.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/^-+|-+$/g, '');
    if (!slug)
        slug = 'hand';
    if (slug.length > 24)
        slug = slug.slice(0, 24).replace(/-+$/, '');
    const exists = id => GLib.file_test(GLib.build_filenamev([userHandsDir(), id]), GLib.FileTest.EXISTS);
    let id = `my-${slug}`;
    for (let n = 2; exists(id); n++)
        id = `my-${slug}-${n}`;
    return id;
}

const round5 = v => Math.round(v * 1e5) / 1e5;

/** Saves the hand into its own folder and returns its id. */
export function save(canvas, g, title, ink) {
    const id = newId(title);
    const dir = GLib.build_filenamev([userHandsDir(), id]);
    if (GLib.mkdir_with_parents(dir, 0o755) !== 0)
        throw new Error(`Could not create ${dir}`);
    const path = name => GLib.build_filenamev([dir, name]);
    savePng(slice(canvas, g.handTop, g.wrist), path('hand.png'));
    savePng(slice(canvas, g.wrist, g.rodEnd), path('rod.png'));
    savePng(thumbnail(canvas, g), path('thumb.png'));
    savePng(canvas, path('source.png'));

    const record = {title, ink, aspect: round5(WIDTH / HEIGHT), added: Date.now()};
    for (const k of ['handTop', 'tip', 'wrist', 'rodEnd', 'tipX', 'rodX', 'handMinX', 'handMaxX'])
        record[k] = round5(g[k]);
    GLib.file_set_contents(path('hand.json'), `${JSON.stringify(record, null, 1)}\n`);
    return id;
}

/** Deletes a hand the user added. Only touches folders inside userHandsDir(). */
export function remove(hand) {
    const root = Gio.File.new_for_path(userHandsDir());
    const dir = Gio.File.new_for_path(hand.dir);
    if (!hand.dir || !root.equal(dir.get_parent()))
        throw new Error('Not one of your hands');
    const children = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    for (let info; (info = children.next_file(null));)
        dir.get_child(info.get_name()).delete(null);
    children.close(null);
    dir.delete(null);
}

// --- sample ----------------------------------------------------------------

/**
 * The Lavender hand on a plain white 1024x1536 canvas, for an AI image tool
 * to restyle. Hands made from it keep the pose TinyHand measures best.
 */
export function sample(extensionDir) {
    const hands = loadHands(extensionDir);
    const hand = hands.find(h => h.id === 'lavender') ?? hands[0];
    const file = part => GLib.build_filenamev([extensionDir, 'assets', 'hands', `${hand.id}_${part}.png`]);
    const canvas = blank(WIDTH, HEIGHT, false, 0xffffffff);
    const top = Math.round(hand.handTop * HEIGHT);
    const wrist = Math.round(hand.wrist * HEIGHT);
    const rodEnd = Math.round(hand.rodEnd * HEIGHT);
    const draw = (part, y0, y1) => {
        const image = GdkPixbuf.Pixbuf.new_from_file(file(part));
        image.composite(canvas, 0, y0, WIDTH, y1 - y0, 0, y0,
            WIDTH / image.get_width(), (y1 - y0) / image.get_height(), GdkPixbuf.InterpType.HYPER, 255);
    };
    draw('hand', top, wrist);
    draw('rod', wrist, rodEnd);
    return canvas;
}

/** PNG-encoded bytes of a pixbuf. */
export function pngBytes(pixbuf) {
    const [, buffer] = pixbuf.save_to_bufferv('png', [], []);
    return GLib.Bytes.new(buffer);
}
