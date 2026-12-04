# ESP32 minifigure LED panels

Two chained 64×64 HUB75 panels show the **Classic Minifigure** piece the user is holding
in the app. Once the figure is assembled, they show the whole figure. The right panel is a mirror copy.

- `minifig_mesh.h` is the app's own LDraw model (`public/ldraw/models/holobench-classic-minifigure.mpd`),
  exported by `npm run export:esp32`. Re-run it whenever that file changes. Don't edit the header by hand.
- `esp32_minifig.ino` renders it and listens on USB serial at 115200 baud.

## Use

1. Flash `esp32_minifig.ino` (library: *ESP32 HUB75 LED MATRIX PANEL DMA Display*). The wiring and pins are the same as before.
2. Plug the ESP32 into the computer running HoloBench, open the app in Chrome or Edge, and
   press **Connect LED panels (L)**. Pick the ESP32's port. The app reconnects to it on later visits.
3. Pick **Classic Minifigure** and build: legs → torso → right arm → left arm → head → whole figure.
   Undo goes back to the previous piece. Other sets and free build show the demo loop.

Close the Arduino Serial Monitor first: only one program can hold the port.

## Serial commands

One per line: `legs`, `torso`, `arm_r`, `arm_l`, `head`, `all`, `idle` (demo loop), `off`, `status`.
`show legs` works too. To test without the app, type these into the Serial Monitor.
