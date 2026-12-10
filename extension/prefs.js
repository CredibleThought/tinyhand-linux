import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {CLICK_EFFECTS, INK_CHOICES, INTERACT_KEYS, LASER, SHAPES, TAP_SOUNDS, loadAllHands} from './lib/hands.js';
import {AddHandWindow} from './lib/addHand.js';
import * as Importer from './lib/importer.js';

/**
 * A combo row bound to a string setting; items are [id, title] pairs, or a
 * function returning them. Call row.reload() after the items change.
 */
function comboRow(settings, key, title, subtitle, items) {
    const list = () => (typeof items === 'function' ? items() : items);
    let current = list();
    let reloading = false;
    const row = new Adw.ComboRow({title, subtitle, model: Gtk.StringList.new(current.map(i => i[1]))});
    const sync = () => {
        const i = current.findIndex(item => item[0] === settings.get_string(key));
        row.selected = Math.max(0, i);
    };
    sync();
    const id = settings.connect(`changed::${key}`, sync);
    row.connect('destroy', () => settings.disconnect(id));
    row.connect('notify::selected', () => {
        const value = current[row.selected]?.[0];
        if (!reloading && value && value !== settings.get_string(key))
            settings.set_string(key, value);
    });
    row.reload = () => {
        current = list();
        reloading = true;
        row.model = Gtk.StringList.new(current.map(i => i[1]));
        reloading = false;
        sync();
    };
    return row;
}

function switchRow(settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function spinRow(settings, key, title, subtitle, lower, upper, step, digits) {
    const row = new Adw.SpinRow({
        title,
        subtitle,
        digits,
        adjustment: new Gtk.Adjustment({lower, upper, step_increment: step, page_increment: step * 5}),
    });
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function shortcutRow(settings, key, title) {
    const label = () => settings.get_strv(key).map(accel => {
        const [ok, keyval, mods] = Gtk.accelerator_parse(accel);
        return ok ? Gtk.accelerator_get_label(keyval, mods) : accel;
    }).join(', ') || 'Disabled';
    const row = new Adw.ActionRow({title, subtitle: label()});
    const id = settings.connect(`changed::${key}`, () => {
        row.subtitle = label();
    });
    row.connect('destroy', () => settings.disconnect(id));
    return row;
}

export default class TinyHandPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const s = this.getSettings();
        let hands = [];
        const styles = () => {
            hands = loadAllHands(this.path);
            return [...hands, LASER].map(h => [h.id, h.title]);
        };
        const page = new Adw.PreferencesPage();
        window.add(page);

        const pointer = new Adw.PreferencesGroup({title: 'Pointer'});
        const handRow = comboRow(s, 'pointer-style', 'Hand', null, styles);
        pointer.add(handRow);
        pointer.add(this._ownHandsRow(window, s, () => hands, () => handRow.reload()));
        pointer.add(spinRow(s, 'pointer-size', 'Size', 'Hand length as a share of the screen height',
            0.08, 0.20, 0.01, 2));
        pointer.add(switchRow(s, 'show-shadow', 'Shadow', 'Turn off if the hand feels slow in a VM'));
        page.add(pointer);

        const drawing = new Adw.PreferencesGroup({title: 'Drawing'});
        drawing.add(comboRow(s, 'draw-shape', 'Drag to draw', 'Hold Shift for circles, squares and straight arrows',
            SHAPES));
        drawing.add(spinRow(s, 'fade-seconds', 'Fade after', 'Seconds; 0 keeps drawings until you clear them',
            0, 60, 0.5, 1));
        drawing.add(comboRow(s, 'ink-choice', 'Ink colour', null, INK_CHOICES.map(c => [c.id, c.title])));
        drawing.add(comboRow(s, 'double-click-effect', 'Double-click effect', 'Uses the ink colour',
            CLICK_EFFECTS));
        page.add(drawing);

        const sound = new Adw.PreferencesGroup({
            title: 'Sound',
            description: 'Uses GNOME event sounds; turn on Settings › Sound › Alert Sound if you hear nothing.',
        });
        sound.add(comboRow(s, 'tap-sound', 'Tap sound', null, TAP_SOUNDS));
        sound.add(switchRow(s, 'hand-sound', 'Sound with hands', null));
        sound.add(switchRow(s, 'laser-sound', 'Sound with the laser dot', null));
        page.add(sound);

        const controls = new Adw.PreferencesGroup({
            title: 'Controls',
            description: 'Change shortcuts with: gsettings --schemadir ~/.local/share/gnome-shell/extensions/' +
                `${this.uuid}/schemas set org.gnome.shell.extensions.tinyhand toggle-pointer "['<Control><Alt>h']"`,
        });
        controls.add(comboRow(s, 'interact-key', 'Click-through key', 'Hold it to click apps for real',
            INTERACT_KEYS));
        controls.add(shortcutRow(s, 'toggle-pointer', 'Turn the pointer on or off'));
        controls.add(shortcutRow(s, 'clear-ink', 'Clear the drawing'));
        controls.add(shortcutRow(s, 'exit-pointer', 'Clear everything and turn off'));
        page.add(controls);
    }

    /** "Add hand…" always; "Remove" when the current hand is one the user added. */
    _ownHandsRow(window, s, hands, reloadHands) {
        const row = new Adw.ActionRow({
            title: 'Your own hands',
            subtitle: 'Make a pointer from a picture of a hand holding a stick',
        });
        const add = new Gtk.Button({label: 'Add hand…', valign: Gtk.Align.CENTER});
        const remove = new Gtk.Button({label: 'Remove', valign: Gtk.Align.CENTER, css_classes: ['destructive-action']});
        row.add_suffix(remove);
        row.add_suffix(add);

        const current = () => hands().find(h => h.id === s.get_string('pointer-style') && h.dir);
        const sync = () => {
            remove.visible = Boolean(current());
        };
        // Tells the shell to reload hands, and this window to list them.
        const changed = () => {
            s.set_int('user-hands-serial', s.get_int('user-hands-serial') + 1);
            reloadHands();
            sync();
        };

        const openAddHand = () => {
            new AddHandWindow(window, this.path, id => {
                changed();
                s.set_string('pointer-style', id);
            }).present();
        };
        add.connect('clicked', openAddHand);

        remove.connect('clicked', () => {
            const hand = current();
            if (!hand)
                return;
            const dialog = new Adw.AlertDialog({
                heading: 'Remove hand?',
                body: `Remove the hand "${hand.title}"? This deletes its pictures.`,
            });
            dialog.add_response('cancel', 'Cancel');
            dialog.add_response('remove', 'Remove');
            dialog.set_response_appearance('remove', Adw.ResponseAppearance.DESTRUCTIVE);
            dialog.connect('response', (_d, response) => {
                if (response !== 'remove')
                    return;
                // Switch away first so nothing is still showing the pictures.
                s.set_string('pointer-style', 'lavender');
                s.set_strv('pinned-styles', s.get_strv('pinned-styles').filter(id => id !== hand.id));
                try {
                    Importer.remove(hand);
                } catch (e) {
                    window.add_toast(new Adw.Toast({title: `Could not delete the hand: ${e.message}`}));
                }
                changed();
            });
            dialog.present(window);
        });

        const styleId = s.connect('changed::pointer-style', sync);
        // The top-bar menu's "Add hand…" sets this and opens this window.
        const takeRequest = () => {
            if (!s.get_boolean('add-hand-request'))
                return;
            s.set_boolean('add-hand-request', false);
            // Wait until GNOME has placed and focused the settings window;
            // opened earlier, the new window is positioned as if the settings
            // window were at the corner of the screen.
            if (window.is_active) {
                openAddHand();
                return;
            }
            // Opens once, when the window becomes active or after a second.
            let activeId = 0, timeoutId = 0;
            const open = () => {
                window.disconnect(activeId);
                if (timeoutId)
                    GLib.source_remove(timeoutId);
                activeId = timeoutId = 0;
                openAddHand();
            };
            activeId = window.connect('notify::is-active', () => {
                if (window.is_active)
                    open();
            });
            timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
                timeoutId = 0;
                open();
                return GLib.SOURCE_REMOVE;
            });
        };
        const requestId = s.connect('changed::add-hand-request', takeRequest);
        row.connect('destroy', () => {
            s.disconnect(styleId);
            s.disconnect(requestId);
        });
        sync();
        takeRequest();
        return row;
    }
}
