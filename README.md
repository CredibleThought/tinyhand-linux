# TinyHand for GNOME

A tiny hand on a stick that points at things on your screen. This is a port of
[TinyHand for macOS](https://github.com/nilbuild/tinyhand) to a GNOME Shell
extension, so it works on Ubuntu's default Wayland session.

Supports GNOME Shell 46 to 50 (Ubuntu 24.04 to 26.04), on x86-64 and ARM64 —
including Ubuntu running in Parallels on an Apple Silicon Mac.

## Why an extension?

On GNOME Wayland, a normal app can't draw above every window, follow the
pointer across the screen or stop clicks reaching the app underneath. Only
code running inside GNOME Shell can, so TinyHand runs there.

## Install

On the Ubuntu machine, open a terminal and run:

```bash
curl -fsSL https://raw.githubusercontent.com/CredibleThought/tinyhand-linux/main/install.sh | bash
```

Then log out and back in (on Wayland, GNOME only loads new extensions at login).
A hand icon appears in the top bar.

The script downloads the latest release, installs it for your user only (no
sudo) and turns it on. To read the script before running it:

```bash
curl -fsSL https://raw.githubusercontent.com/CredibleThought/tinyhand-linux/main/install.sh -o install.sh
less install.sh
bash install.sh
```

### Install the Extensions app (recommended)

Ubuntu doesn't include GNOME's **Extensions** app, which lets you turn
extensions on and off and open their settings. TinyHand works without it (its
settings are also in its top-bar menu), but it's handy to have:

```bash
sudo apt install gnome-shell-extension-prefs
```

Open it from the app grid by searching for **Extensions**. TinyHand is under
*Manually Installed*; the gear button opens its settings.

### Upgrade

Run the install command again. It replaces the old version with the latest
release and keeps your settings and the hands you added:

```bash
curl -fsSL https://raw.githubusercontent.com/CredibleThought/tinyhand-linux/main/install.sh | bash
```

Then log out and back in. GNOME keeps running the old version until you do,
because it only loads extension code at login. To check which version is
running, open TinyHand's settings from the Extensions app, or run:

```bash
gnome-extensions info tinyhand@tinyhand-linux
```

### Uninstall

To remove TinyHand, its saved settings and the hands you added:

```bash
curl -fsSL https://raw.githubusercontent.com/CredibleThought/tinyhand-linux/main/uninstall.sh | bash
```

### Install by hand

1. Download `tinyhand@tinyhand-linux.shell-extension.zip` from the
   [latest release](https://github.com/CredibleThought/tinyhand-linux/releases/latest).
2. In the folder you downloaded it to, run:

   ```bash
   gnome-extensions install --force tinyhand@tinyhand-linux.shell-extension.zip
   ```

3. Log out and back in, then turn it on:

   ```bash
   gnome-extensions enable tinyhand@tinyhand-linux
   ```

   Or switch it on in the Extensions app (see above to install it).

To upgrade by hand, download the new zip and repeat steps 2 and 3.

To build and install from source instead, see [Development](#development).

## Use

| | |
|---|---|
| Click the top-bar icon, or **Ctrl+Alt+H** | Turn the pointer on or off |
| Right-click the top-bar icon | Menu: pick a hand, mute, clear, add a hand, settings |
| Click | Tap (nothing underneath gets clicked) |
| Hold and drag | Draw the current shape: ellipse, rectangle, arrow or freehand pen |
| Hold **Shift** while dragging | Circle, square, or an arrow snapped to 45° |
| Double-click | A quick glow or sparkle burst to say "look here" (choose in Settings or the top-bar menu) |
| Hold **Alt** and click | Click the app underneath for real |
| **Ctrl+Alt+X** | Clear the drawing |
| **Esc** | Clear everything and turn the pointer off |
| Top-bar menu › **Quit TinyHand** | Turn the extension off and remove its icon (turn it back on in the Extensions app, or with `make enable`) |

While the pointer is on, move to the bottom of the screen to show the toolbar.
It has your pinned hands, a grid of all 37 hands (plus any you added) and the laser dot, the shape
to draw, ink colour, sound and exit. The top bar stays clickable.

Settings (size, shadow, shape, fade time, ink colour, double-click effect, tap sound,
click-through key)
are in the Extensions app, or from the top-bar menu (**Settings**). You can
also open them with `gnome-extensions prefs tinyhand@tinyhand-linux`.

## Add your own hands

You can turn any picture of a hand holding a stick into a TinyHand pointer. The
easiest way is to have ChatGPT or Gemini restyle the built-in hand:

1. Right-click the top-bar icon and choose **Add hand…**, or click **Add hand…**
   next to *Your own hands* in Settings. The window shows a sample hand.
2. Click **Copy sample hand** and paste it into a new ChatGPT or Gemini chat.
   (**Save sample…** saves it as a file instead, if you prefer to attach it.)
3. Click **Copy prompt**, paste it into the same message, and replace the part in
   square brackets with the hand you want, for example "a golden robot hand" or
   "a furry cat paw".
4. Save the picture it makes, then click **Choose picture…** in TinyHand and pick it.
5. Check the red circle sits on the fingertip and the dashed line where the hand
   meets the stick. Click or drag in the picture to move the fingertip if needed.
6. Give the hand a name, change the ink colour if you like, and click **Add hand**.

The prompt is:

> Redraw the hand in this image as [describe your hand]. Keep exactly the same
> pose, size and position: the index finger points straight up near the top of
> the image, and the hand grips the top of a straight vertical stick that runs
> down to the bottom edge. Keep the stick plain and thin. Use a plain pure white
> background with no shadow, floor, text or border. Same 2:3 portrait image size.

Your own pictures work too, as long as one finger points up near the top, a
straight stick runs down from the hand, and the background is white or
transparent. TinyHand removes a white background, finds the fingertip and wrist,
and warns you if something looks wrong.

Your hands appear in the toolbar's hand tray and the menus after the built-in
ones. To delete one, choose it as the current hand and click **Remove** in
Settings. They are saved in `~/.local/share/tinyhand/hands`. The uninstall
script deletes them too.

## Differences from the macOS app

- **Scrolling** passes through to the window under the pointer, but GNOME's
  normal cursor may show briefly while you scroll. For half a second after a
  scroll, a click reaches the app instead of tapping.
- **Shapes** and the **double-click effect** are new: the macOS app only draws
  freehand.
- **Bones** is an extra hand made for this port.
- **Sound** uses GNOME's event sounds. If taps are silent, turn on
  *Settings › Sound › Alert Sound*.
- **Shortcuts** can only be changed with `gsettings` for now. The command is
  shown in the extension's settings.
- **Adding your own hands** is done in the settings window, from a picture
  (the macOS app does the same thing differently). There are no command-line
  options for it.
- Not ported yet: the welcome window, launch at login (not
  needed: extensions start with the session) and self-update.

## Testing safely

A bug in an extension can crash GNOME Shell, and on Wayland that logs you out.
Test changes in a nested shell that runs in a window:

```bash
make nested
```

On GNOME 49 and later (Ubuntu 26.04) nested mode uses mutter's devkit viewer,
which may be in a separate package (`apt search mutter-dev`).
Shell errors show in the terminal, or with:

```bash
journalctl -f -o cat /usr/bin/gnome-shell
```

## Development

- `extension/extension.js` — controller, top-bar indicator, input and shortcuts
- `extension/lib/arm.js` — hand-on-a-stick geometry and the laser dot
- `extension/lib/ink.js` — drawing and fading
- `extension/lib/toolbar.js` — the bottom toolbar and its trays
- `extension/prefs.js` — settings window
- `extension/lib/addHand.js` — the Add hand window
- `extension/lib/importer.js` — turns a picture into a hand: removes a white
  background, measures the fingertip, wrist and stick, and saves the pieces
  (the same method as `tools/`)
- `tools/prepare-assets.py` — builds `extension/assets` from an upstream
  TinyHand checkout: slices each hand into hand and rod images, measures the
  geometry into `hands.json` and makes toolbar thumbnails

To build and install from source (needs `make`):

```bash
git clone https://github.com/CredibleThought/tinyhand-linux.git
cd tinyhand-linux
make install                       # then log out and back in, and run: make enable
```

Other targets:

```bash
make assets UPSTREAM=../tinyhand   # regenerate assets (needs python3-pil)
make lint                          # eslint (needs node)
make pack                          # build dist/*.zip
```

## Credits

GNOME port by Steve Fernandes. Based on
[TinyHand for macOS](https://github.com/nilbuild/tinyhand) by Kamran Ahmed.

## License

MIT. See [LICENSE](LICENSE). Hand images, sounds and icons are from the
original TinyHand.
