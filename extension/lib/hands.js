// Shared catalogue data. Imported by both the shell side and prefs.js, so it
// must only depend on GLib/Gio.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const RED = '#FF291F';

export const LASER = Object.freeze({id: 'laser', title: 'Laser dot', ink: RED});

export const INK_CHOICES = [
    {id: 'match', title: 'Match the pointer', color: null},
    {id: 'red', title: 'Red', color: RED},
    {id: 'orange', title: 'Orange', color: '#FF8A00'},
    {id: 'yellow', title: 'Yellow', color: '#FFCC00'},
    {id: 'green', title: 'Green', color: '#30C25A'},
    {id: 'blue', title: 'Blue', color: '#0A84FF'},
    {id: 'purple', title: 'Purple', color: '#8754F2'},
    {id: 'white', title: 'White', color: '#FFFFFF'},
    {id: 'black', title: 'Black', color: '#1D1D21'},
];

export const TAP_SOUNDS = [
    ['thock', 'Thock'],
    ['click', 'Click'],
    ['pop', 'Pop'],
    ['wood', 'Wood block'],
    ['boop', 'Boop'],
    ['squeak', 'Squeak'],
];

export const SHAPES = [
    ['pen', 'Pen'],
    ['ellipse', 'Ellipse'],
    ['rectangle', 'Rectangle'],
    ['arrow', 'Arrow'],
];

export const CLICK_EFFECTS = [
    ['glow', 'Glow'],
    ['sparkle', 'Sparkle burst'],
    ['off', 'Off'],
];

export const INTERACT_KEYS = [
    ['alt', 'Alt'],
    ['super', 'Super'],
    ['ctrl', 'Ctrl'],
    ['off', 'Off'],
];

/** Reads assets/hands.json, written by tools/prepare-assets.py. */
export function loadHands(extensionDir) {
    const path = GLib.build_filenamev([extensionDir, 'assets', 'hands.json']);
    const [, bytes] = Gio.File.new_for_path(path).load_contents(null);
    return JSON.parse(new TextDecoder().decode(bytes));
}

/** Where hands the user added live: one folder per hand. */
export function userHandsDir() {
    return GLib.build_filenamev([GLib.get_user_data_dir(), 'tinyhand', 'hands']);
}

const GEOMETRY_KEYS = ['aspect', 'handTop', 'tip', 'wrist', 'rodEnd', 'tipX', 'rodX', 'handMinX', 'handMaxX'];

function readUserHand(dir) {
    const file = name => Gio.File.new_for_path(GLib.build_filenamev([dir, name]));
    if (!file('hand.png').query_exists(null) || !file('rod.png').query_exists(null))
        return null;
    const [, bytes] = file('hand.json').load_contents(null);
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof data.title !== 'string' || !/^#[0-9a-f]{6}$/i.test(data.ink ?? ''))
        return null;
    if (!GEOMETRY_KEYS.every(k => Number.isFinite(data[k])))
        return null;
    if (!(data.handTop < data.wrist && data.wrist < data.rodEnd))
        return null;
    const hand = {id: GLib.path_get_basename(dir), title: data.title, ink: data.ink, dir, added: data.added ?? 0};
    for (const k of GEOMETRY_KEYS)
        hand[k] = data[k];
    return hand;
}

/** The hands the user added, oldest first. A broken folder is skipped. */
export function loadUserHands() {
    const root = Gio.File.new_for_path(userHandsDir());
    const hands = [];
    let children;
    try {
        children = root.enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
    } catch {
        return hands;
    }
    for (let info; (info = children.next_file(null));) {
        if (info.get_file_type() !== Gio.FileType.DIRECTORY)
            continue;
        try {
            const hand = readUserHand(root.get_child(info.get_name()).get_path());
            if (hand)
                hands.push(hand);
        } catch {
            // Skip it rather than stop TinyHand.
        }
    }
    children.close(null);
    return hands.sort((a, b) => a.added - b.added || a.id.localeCompare(b.id));
}

/** The built-in hands followed by the ones the user added. */
export function loadAllHands(extensionDir) {
    return [...loadHands(extensionDir), ...loadUserHands()];
}

/** Path of one of a hand's images: part is 'hand', 'rod' or 'thumb'. */
export function handImagePath(assetsDir, hand, part) {
    if (hand.dir)
        return GLib.build_filenamev([hand.dir, `${part}.png`]);
    return GLib.build_filenamev([assetsDir, 'hands', `${hand.id}_${part}.png`]);
}

export function hexToRgb(hex) {
    const v = parseInt(hex.slice(1), 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}
