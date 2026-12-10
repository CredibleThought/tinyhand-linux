// The Add hand window, shown from the settings window. It offers a sample
// hand and a prompt for ChatGPT or Gemini, removes the background of the
// picture you choose, shows where TinyHand thinks the fingertip and wrist
// are, and lets you move the fingertip before saving.
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import * as Importer from './importer.js';

const PREVIEW_W = 300;
const PREVIEW_H = 450;

function texture(pixbuf) {
    return Gdk.Texture.new_from_bytes(Importer.pngBytes(pixbuf));
}

function titleFrom(path) {
    const base = GLib.path_get_basename(path).replace(/\.[^.]*$/, '');
    const name = base.replace(/[_-]/g, ' ').split(' ').filter(Boolean).join(' ');
    return name ? name[0].toUpperCase() + name.slice(1) : 'My hand';
}

function rgbaFromHex(hex) {
    const c = new Gdk.RGBA();
    c.parse(hex);
    return c;
}

function hexFromRgba(c) {
    const part = v => Math.round(v * 255).toString(16).padStart(2, '0');
    return `#${part(c.red)}${part(c.green)}${part(c.blue)}`.toUpperCase();
}

/** Where the image sits inside the preview: the canvas is fitted, centred. */
function imageRect(width, height) {
    const scale = Math.min(width / Importer.WIDTH, height / Importer.HEIGHT);
    const w = Importer.WIDTH * scale, h = Importer.HEIGHT * scale;
    return {x: (width - w) / 2, y: (height - h) / 2, w, h};
}

export const AddHandWindow = GObject.registerClass(
class TinyHandAddHandWindow extends Adw.Window {
    /**
     * extensionDir: for the sample hand. onAdded(id) is called after a hand
     * is saved, before the window closes.
     */
    _init(parent, extensionDir, onAdded) {
        super._init({
            title: 'Add a hand',
            modal: true,
            transient_for: parent,
            resizable: false,
            destroy_with_parent: true,
        });
        this._onAdded = onAdded;
        this._canvas = null;
        this._geometry = null;
        this._sample = Importer.sample(extensionDir);
        this._sampleTexture = texture(this._sample);

        const header = new Adw.HeaderBar({show_end_title_buttons: false, show_start_title_buttons: false});
        const cancel = new Gtk.Button({label: 'Cancel'});
        cancel.connect('clicked', () => this.close());
        header.pack_start(cancel);
        this._add = new Gtk.Button({label: 'Add hand', sensitive: false, css_classes: ['suggested-action']});
        this._add.connect('clicked', () => this._addHand());
        header.pack_end(this._add);

        const body = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 12,
            margin_top: 12,
            margin_bottom: 18,
            margin_start: 18,
            margin_end: 18,
        });
        body.append(new Gtk.Label({
            xalign: 0,
            wrap: true,
            max_width_chars: 70,
            label: 'Make a new hand from the sample below with ChatGPT or Gemini:\n' +
                '1. Click Copy sample hand and paste it into a new ChatGPT or Gemini chat.\n' +
                '2. Click Copy prompt, paste it into the same message, and replace the part in [square brackets] ' +
                'with the hand you want.\n' +
                '3. Save the picture it makes, then click Choose picture and pick it.\n\n' +
                'Any picture of a hand holding a stick, with one finger pointing up, on a white or transparent ' +
                'background works too.',
        }));

        const steps = new Gtk.Box({spacing: 6});
        const copySample = new Gtk.Button({label: 'Copy sample hand'});
        copySample.connect('clicked', () => {
            // As PNG, so it pastes into browsers as well as desktop apps.
            this.get_clipboard().set_content(
                Gdk.ContentProvider.new_for_bytes('image/png', Importer.pngBytes(this._sample)));
            copySample.label = 'Sample copied';
        });
        const saveSample = new Gtk.Button({label: 'Save sample…'});
        saveSample.connect('clicked', () => this._saveSample());
        const prompt = new Gtk.Button({label: 'Copy prompt'});
        prompt.connect('clicked', () => {
            this.get_clipboard().set(Importer.PROMPT);
            prompt.label = 'Prompt copied';
        });
        const choose = new Gtk.Button({label: 'Choose picture…'});
        choose.connect('clicked', () => this._choosePicture());
        for (const b of [copySample, saveSample, prompt, choose])
            steps.append(b);
        body.append(steps);

        const columns = new Gtk.Box({spacing: 18});
        columns.append(this._buildPreview());
        columns.append(this._buildSide());
        body.append(columns);

        const view = new Adw.ToolbarView({content: body});
        view.add_top_bar(header);
        this.set_content(view);
        this.set_default_widget(this._add);
    }

    _buildPreview() {
        const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6});
        const overlay = new Gtk.Overlay({width_request: PREVIEW_W, height_request: PREVIEW_H, overflow: Gtk.Overflow.HIDDEN});

        // A light checkerboard shows which parts are see-through.
        const checks = new Gtk.DrawingArea({content_width: PREVIEW_W, content_height: PREVIEW_H});
        checks.set_draw_func((_a, cr, width, height) => {
            cr.setSourceRGB(1, 1, 1);
            cr.paint();
            cr.setSourceRGB(236 / 255, 236 / 255, 236 / 255);
            const cell = 8;
            for (let y = 0; y < height; y += cell) {
                for (let x = (Math.floor(y / cell) % 2) * cell; x < width; x += cell * 2)
                    cr.rectangle(x, y, cell, cell);
            }
            cr.fill();
            cr.setSourceRGB(0.75, 0.75, 0.75);
            cr.setLineWidth(1);
            cr.rectangle(0.5, 0.5, width - 1, height - 1);
            cr.stroke();
            cr.$dispose();
        });
        overlay.set_child(checks);

        this._picture = new Gtk.Picture({
            paintable: this._sampleTexture,
            content_fit: Gtk.ContentFit.CONTAIN,
            can_shrink: true,
        });
        overlay.add_overlay(this._picture);

        this._marks = new Gtk.DrawingArea({cursor: Gdk.Cursor.new_from_name('crosshair', null)});
        this._marks.set_draw_func((_a, cr, width, height) => this._drawMarks(cr, width, height));
        overlay.add_overlay(this._marks);

        const drag = new Gtk.GestureDrag();
        let start = null;
        drag.connect('drag-begin', (_g, x, y) => {
            start = [x, y];
            this._moveTip(x, y);
        });
        drag.connect('drag-update', (_g, dx, dy) => {
            if (start)
                this._moveTip(start[0] + dx, start[1] + dy);
        });
        this._marks.add_controller(drag);

        box.append(overlay);
        this._caption = new Gtk.Label({
            label: 'Sample hand. Your picture will show here.',
            css_classes: ['dim-label'],
            wrap: true,
            max_width_chars: 36,
        });
        box.append(this._caption);
        return box;
    }

    _buildSide() {
        const side = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6, width_request: 260});
        const heading = text => new Gtk.Label({label: text, xalign: 0, css_classes: ['heading']});

        side.append(heading('Toolbar icon'));
        this._thumb = new Gtk.Image({pixel_size: 96, halign: Gtk.Align.START, css_classes: ['card']});
        side.append(this._thumb);

        const name = heading('Name');
        name.margin_top = 12;
        side.append(name);
        this._name = new Gtk.Entry({activates_default: true});
        this._name.connect('changed', () => this._updateAddButton());
        side.append(this._name);

        const ink = heading('Ink colour');
        ink.margin_top = 12;
        side.append(ink);
        this._ink = new Gtk.ColorDialogButton({
            dialog: new Gtk.ColorDialog({with_alpha: false}),
            rgba: rgbaFromHex('#8754F2'),
            halign: Gtk.Align.START,
        });
        side.append(this._ink);

        side.append(new Gtk.Label({
            xalign: 0,
            wrap: true,
            max_width_chars: 34,
            margin_top: 16,
            css_classes: ['dim-label'],
            label: 'The circle marks the fingertip: the exact point that touches what you point at. ' +
                'Click or drag in the picture to move it. The dashed line marks the wrist, where the hand ' +
                'meets the stick.',
        }));
        this._message = new Gtk.Label({xalign: 0, wrap: true, max_width_chars: 34, margin_top: 12});
        side.append(this._message);
        return side;
    }

    _setMessage(text, kind) {
        this._message.label = text ?? '';
        for (const c of ['success', 'warning', 'error'])
            this._message.remove_css_class(c);
        if (kind)
            this._message.add_css_class(kind);
    }

    _drawMarks(cr, width, height) {
        const g = this._geometry;
        if (!g) {
            cr.$dispose();
            return;
        }
        const r = imageRect(width, height);
        const wristY = r.y + g.wrist * r.h;
        cr.setSourceRGBA(30 / 255, 144 / 255, 1, 0.8);
        cr.setLineWidth(2);
        cr.setDash([6, 4], 0);
        cr.moveTo(r.x, wristY);
        cr.lineTo(r.x + r.w, wristY);
        cr.stroke();

        const tx = r.x + g.tipX * r.w, ty = r.y + g.tip * r.h;
        const radius = 9;
        cr.setDash([], 0);
        cr.setSourceRGB(1, 0, 0);
        cr.setLineWidth(2.5);
        cr.arc(tx, ty, radius, 0, 2 * Math.PI);
        cr.stroke();
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            cr.moveTo(tx + dx * radius * 0.5, ty + dy * radius * 0.5);
            cr.lineTo(tx + dx * radius * 1.6, ty + dy * radius * 1.6);
        }
        cr.stroke();
        cr.$dispose();
    }

    _moveTip(x, y) {
        const g = this._geometry;
        if (!g)
            return;
        const r = imageRect(this._marks.get_width(), this._marks.get_height());
        // The fingertip must be on the hand, above the wrist.
        const tip = Math.min(Math.max((y - r.y) / r.h, g.handTop), g.wrist - 0.02);
        const tipX = Math.min(Math.max((x - r.x) / r.w, 0), 1);
        this._geometry = {...g, tip, tipX, handTop: Math.min(g.handTop, tip)};
        this._marks.queue_draw();
        this._remeasure();
    }

    _remeasure() {
        if (!this._canvas || !this._geometry)
            return;
        this._thumb.set_from_paintable(texture(Importer.thumbnail(this._canvas, this._geometry)));
        const warning = Importer.warning(this._geometry);
        this._setMessage(warning ?? 'Looks good.', warning ? 'warning' : 'success');
    }

    _updateAddButton() {
        this._add.sensitive = this._canvas !== null && this._geometry !== null && this._name.text.trim().length > 0;
    }

    _saveSample() {
        const dialog = new Gtk.FileDialog({title: 'Save the sample hand', initial_name: 'tinyhand-sample.png'});
        const pictures = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES);
        if (pictures)
            dialog.initial_folder = Gio.File.new_for_path(pictures);
        dialog.save(this, null, (_d, result) => {
            let file;
            try {
                file = dialog.save_finish(result);
            } catch {
                return; // Cancelled.
            }
            try {
                this._sample.savev(file.get_path(), 'png', [], []);
            } catch (e) {
                this._setMessage(`Could not save the sample: ${e.message}`, 'error');
            }
        });
    }

    _choosePicture() {
        const filter = new Gtk.FileFilter({name: 'Pictures'});
        filter.add_pixbuf_formats();
        const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
        filters.append(filter);
        const dialog = new Gtk.FileDialog({title: 'Choose a hand picture', filters, default_filter: filter});
        const pictures = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES);
        if (pictures)
            dialog.initial_folder = Gio.File.new_for_path(pictures);
        dialog.open(this, null, (_d, result) => {
            let file;
            try {
                file = dialog.open_finish(result);
            } catch {
                return; // Cancelled.
            }
            this.loadPicture(file.get_path());
        });
    }

    /** Prepares and measures a picture. */
    loadPicture(path) {
        this._setMessage('Working…', null);
        this.set_cursor(Gdk.Cursor.new_from_name('wait', null));
        // Let the message show before the slow part.
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            try {
                const canvas = Importer.prepare(path);
                const geometry = Importer.measure(canvas);
                this._canvas = canvas;
                this._geometry = geometry;
                this._picture.paintable = texture(canvas);
                this._caption.label = 'Your picture';
                this._ink.rgba = rgbaFromHex(Importer.guessInk(canvas, geometry));
                if (!this._name.text)
                    this._name.text = titleFrom(path);
                this._marks.queue_draw();
                this._remeasure();
            } catch (e) {
                this._setMessage(e instanceof Importer.PictureError ? e.message
                    : `Could not read that picture: ${e.message}`, 'error');
            }
            this.set_cursor(null);
            this._updateAddButton();
            return GLib.SOURCE_REMOVE;
        });
    }

    _addHand() {
        if (!this._canvas || !this._geometry)
            return;
        try {
            const id = Importer.save(this._canvas, this._geometry, this._name.text.trim(), hexFromRgba(this._ink.rgba));
            this._onAdded?.(id);
            this.close();
        } catch (e) {
            this._setMessage(`Could not save the hand: ${e.message}`, 'error');
        }
    }
});
