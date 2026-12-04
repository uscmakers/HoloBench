// HoloBench minifigure on two chained 64x64 HUB75 panels.
// Left panel: the piece. Right panel: the same piece, mirrored.
//
// The geometry is the app's own Classic Minifigure (minifig_mesh.h, exported from the
// LDraw file by `npm run export:esp32`), so the LEDs show exactly what the app shows.
//
// The app drives it over USB serial (115200 baud), one command per line:
//   legs | torso | arm_r | arm_l | head   the piece in the user's hand, turning slowly
//   all                                   the finished figure
//   idle                                  demo loop: every piece, then the whole figure
//   off                                   blank panels
//   status                                prints what is showing and the frame time
// A leading "show " is accepted too ("show legs"), so you can test from the Serial Monitor.
// The app repeats its command every second; a repeat doesn't restart the animation.
//
// Wiring: ESP32 -> panel 1 IN, panel 1 OUT -> panel 2 IN.
#include <ESP32-HUB75-MatrixPanel-I2S-DMA.h>
#include <math.h>
#include "minifig_types.h"
#include "minifig_mesh.h"

#define PANEL_W     64
#define PANEL_H     64
#define PANEL_CHAIN 2            // 1 = single panel (no mirror copy)
#define FLIP_180 1               // 1 = panels are mounted upside down
#define S 64                     // size of the rendered image (one panel)

// ESP32 pins (same as the working sketch)
#define R1_PIN 25
#define G1_PIN 26
#define B1_PIN 27
#define R2_PIN 14
#define G2_PIN 13
#define B2_PIN 32
#define A_PIN  23
#define B_PIN  19
#define C_PIN  5
#define D_PIN  17
#define E_PIN  18
#define LAT_PIN 4
#define OE_PIN  15
#define CLK_PIN 16

MatrixPanel_I2S_DMA *display = nullptr;

// Saturated colours: the panel library already applies a perceptual (CIE) curve, so dim
// values come out much darker than they look on a screen. BLACK is the face print.
const uint8_t PALETTE[NCOLS][3] = {{255, 190, 0}, {230, 8, 0}, {0, 70, 255}, {0, 0, 0}};
const float   SHINE[NCOLS]      = {0.5f, 0.25f, 0.4f, 0.0f};   // highlight per colour

// Contrast. Little ambient light gives deep shadows; the curve pushes lit faces toward
// full colour. Edges where the depth jumps (an arm in front of the body) get a dark outline.
const float AMBIENT = 0.06f;      // light on faces turned away from the light
const float LIGHT_CURVE = 0.7f;   // < 1 brightens the lit side faster
const int16_t EDGE_DZ = 60;       // depth jump (0.01 mm units) that counts as an edge
const uint8_t BRIGHTNESS = 70;    // panel brightness 0..255

// ---------------- view ----------------
const float MM = 0.1f;            // mesh units -> mm
const float CAM_D = 150.0f;       // camera distance, mm
const float FIT_PX = 50.0f;       // each piece is scaled to about this many pixels
const float MAX_SCALE = 3.4f;     // px per mm, so small pieces don't get absurdly big
const float YAW = 0.42f, TILT = 0.14f;   // 3/4 view from slightly above
const int WHOLE = MESH_PIECES;           // view index meaning "the whole figure"

V3 LIGHT;
float vcx, vsx;                   // tilt
V3    viewCentre[MESH_PIECES + 1];
float viewScale[MESH_PIECES + 1];

static inline float dot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V3 norm(V3 a) {
  float l = sqrtf(dot(a, a));
  return l > 0 ? V3{a.x / l, a.y / l, a.z / l} : a;
}

// Centre and size of a vertex range, so each piece (and the whole figure) fills the panel.
static void measure(int view, int v0, int v1) {
  V3 lo = {1e9f, 1e9f, 1e9f}, hi = {-1e9f, -1e9f, -1e9f};
  for (int i = v0; i < v1; i++) {
    float x = MESH_POS[i][0] * MM, y = MESH_POS[i][1] * MM, z = MESH_POS[i][2] * MM;
    lo = {min(lo.x, x), min(lo.y, y), min(lo.z, z)};
    hi = {max(hi.x, x), max(hi.y, y), max(hi.z, z)};
  }
  V3 c = {(lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2};
  float r = 0;   // widest point from the spin axis
  for (int i = v0; i < v1; i++) {
    float dx = MESH_POS[i][0] * MM - c.x, dz = MESH_POS[i][2] * MM - c.z;
    r = max(r, sqrtf(dx * dx + dz * dz));
  }
  viewCentre[view] = c;
  viewScale[view] = min(MAX_SCALE, min(FIT_PX / (hi.y - lo.y), FIT_PX / (2 * r)));
}

// ---------------- renderer ----------------
uint16_t fb[S * S];
int16_t  zb[S * S];        // depth * 100
SV       sv[MESH_VERTS];   // transformed vertices

static inline uint16_t rgb565(int r, int g, int b) {
  return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3);
}

// Turns the vertices of [v0, v1) by `spin` about the view centre and projects them.
static void transform(int view, int v0, int v1, float spin, float zoom) {
  float cy = cosf(YAW + spin), sy = sinf(YAW + spin);
  V3 c = viewCentre[view];
  float k0 = viewScale[view] * zoom;
  for (int i = v0; i < v1; i++) {
    float px = MESH_POS[i][0] * MM - c.x, py = MESH_POS[i][1] * MM - c.y, pz = MESH_POS[i][2] * MM - c.z;
    float x = px * cy + pz * sy, z = -px * sy + pz * cy;
    float y = py * vcx - z * vsx;
    z = py * vsx + z * vcx;
    float k = k0 * CAM_D / (CAM_D - z);
    sv[i].x = (int16_t)((S / 2.0f + x * k) * 16);
    sv[i].y = (int16_t)((S / 2.0f - y * k) * 16);
    sv[i].z = (int16_t)(z * 100);

    float nx = MESH_NRM[i][0], ny = MESH_NRM[i][1], nz = MESH_NRM[i][2];
    float tx = nx * cy + nz * sy, tz = -nx * sy + nz * cy;
    V3 n = {tx, ny * vcx - tz * vsx, ny * vsx + tz * vcx};
    if (n.z < 0) n = {-n.x, -n.y, -n.z};   // light both sides; the depth buffer hides the back
    float d = dot(n, LIGHT) / 127.0f;
    if (d < 0) d = 0;
    sv[i].light = (uint8_t)(255 * (AMBIENT + (1 - AMBIENT) * powf(d, LIGHT_CURVE)));
    sv[i].spec = (uint8_t)(255 * powf(d, 14.0f));
  }
}

static void drawTri(const SV &a, const SV &b, const SV &c, uint8_t col) {
  const float sx[3] = {a.x / 16.0f, b.x / 16.0f, c.x / 16.0f};
  const float sy[3] = {a.y / 16.0f, b.y / 16.0f, c.y / 16.0f};
  float area = (sx[1] - sx[0]) * (sy[2] - sy[0]) - (sx[2] - sx[0]) * (sy[1] - sy[0]);
  if (fabsf(area) < 1e-4f) return;
  int minX = max(0, (int)floorf(min(sx[0], min(sx[1], sx[2]))));
  int maxX = min(S - 1, (int)ceilf(max(sx[0], max(sx[1], sx[2]))));
  int minY = max(0, (int)floorf(min(sy[0], min(sy[1], sy[2]))));
  int maxY = min(S - 1, (int)ceilf(max(sy[0], max(sy[1], sy[2]))));
  if (minX > maxX || minY > maxY) return;
  float inv = 1.0f / area;
  const uint8_t *p = PALETTE[col];
  float shine = SHINE[col];
  for (int y = minY; y <= maxY; y++) {
    float py = y + 0.5f;
    for (int x = minX; x <= maxX; x++) {
      float px = x + 0.5f;
      float w0 = ((sx[1] - px) * (sy[2] - py) - (sx[2] - px) * (sy[1] - py)) * inv;
      float w1 = ((sx[2] - px) * (sy[0] - py) - (sx[0] - px) * (sy[2] - py)) * inv;
      float w2 = 1.0f - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      int16_t z = (int16_t)(w0 * a.z + w1 * b.z + w2 * c.z);
      int i = y * S + x;
      if (z <= zb[i]) continue;
      zb[i] = z;
      float l = (w0 * a.light + w1 * b.light + w2 * c.light) / 255.0f;
      float s = (w0 * a.spec + w1 * b.spec + w2 * c.spec) * shine;
      fb[i] = rgb565(min(255, (int)(p[0] * l + s)), min(255, (int)(p[1] * l + s)), min(255, (int)(p[2] * l + s)));
    }
  }
}

// Darkens the far side of every depth jump, so overlapping parts of the same colour separate.
static void outline() {
  for (int y = 0; y < S; y++)
    for (int x = 0; x < S; x++) {
      int i = y * S + x;
      int16_t z = zb[i];
      if (z == INT16_MIN) continue;
      bool edge = false;
      if (x > 0 && zb[i - 1] != INT16_MIN && zb[i - 1] - z > EDGE_DZ) edge = true;
      if (x < S - 1 && zb[i + 1] != INT16_MIN && zb[i + 1] - z > EDGE_DZ) edge = true;
      if (y > 0 && zb[i - S] != INT16_MIN && zb[i - S] - z > EDGE_DZ) edge = true;
      if (y < S - 1 && zb[i + S] != INT16_MIN && zb[i + S] - z > EDGE_DZ) edge = true;
      if (edge) fb[i] = (fb[i] >> 2) & 0x39E7;   // a quarter of the colour in every channel
    }
}

// Renders one piece (or WHOLE) into fb; view < 0 leaves the panel blank.
static void render(int view, float spin, float zoom) {
  for (int i = 0; i < S * S; i++) { fb[i] = 0; zb[i] = INT16_MIN; }
  if (view < 0) return;
  int p0 = view == WHOLE ? 0 : view, p1 = view == WHOLE ? MESH_PIECES : view + 1;
  transform(view, PIECE_VERT_START[p0], PIECE_VERT_START[p1], spin, zoom);
  for (int t = PIECE_TRI_START[p0]; t < PIECE_TRI_START[p1]; t++) {
    const uint16_t *tri = MESH_TRI[t];
    drawTri(sv[tri[0]], sv[tri[1]], sv[tri[2]], MESH_TRI_COL[t]);
  }
  outline();
}

// mirror = flipped left/right, for the right panel. Mirroring the picture is the same as
// rendering a mirrored figure under a mirrored light, at no extra cost.
static void pushPanel(int panel, bool mirror) {
  for (int y = 0; y < S; y++)
    for (int x = 0; x < S; x++) {
      int sx = mirror ? S - 1 - x : x;
      int dx = FLIP_180 ? S - 1 - x : x;
      int dy = FLIP_180 ? S - 1 - y : y;
      display->drawPixel(panel * S + dx, dy, fb[y * S + sx]);
    }
}

// ---------------- what to show ----------------
const int SHOW_IDLE = -1, SHOW_OFF = -2;
int shown = SHOW_IDLE;          // a piece index, WHOLE, SHOW_IDLE or SHOW_OFF
uint32_t shownAt = 0;           // millis() when `shown` last changed
uint32_t frameMs = 0;

const float TURN_SEC = 6.0f;    // a held piece turns once every this many seconds
const float POP_SEC = 0.35f;    // a new piece grows into place over this long

// Idle demo: the app's build order, then the whole figure, 2 full turns each.
const float STEP_SEC = 12.0f;
const float REST_SEC = 1.0f;

static const char *shownName() {
  if (shown == SHOW_IDLE) return "idle";
  if (shown == SHOW_OFF) return "off";
  if (shown == WHOLE) return "all";
  return PIECE_NAMES[shown];
}

static void handleCommand(char *cmd) {
  if (strncmp(cmd, "show ", 5) == 0) cmd += 5;
  while (*cmd == ' ') cmd++;
  if (strcmp(cmd, "status") == 0 || strcmp(cmd, "hello") == 0) {
    Serial.printf("minifig showing %s, %lu ms/frame\n", shownName(), (unsigned long)frameMs);
    return;
  }
  int next;
  if (strcmp(cmd, "all") == 0) next = WHOLE;
  else if (strcmp(cmd, "idle") == 0) next = SHOW_IDLE;
  else if (strcmp(cmd, "off") == 0) next = SHOW_OFF;
  else {
    next = -100;
    for (int p = 0; p < MESH_PIECES; p++)
      if (strcmp(cmd, PIECE_NAMES[p]) == 0) next = p;
    if (next == -100) {
      Serial.printf("err unknown command '%s'\n", cmd);
      return;
    }
  }
  if (next == shown) return;   // the app's once-a-second repeat
  shown = next;
  shownAt = millis();
  Serial.printf("ok %s\n", shownName());
}

static void readSerial() {
  static char line[32];
  static uint8_t len = 0;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (len) { line[len] = 0; handleCommand(line); len = 0; }
    } else if (len < sizeof(line) - 1) {
      line[len++] = tolower(c);
    }
  }
}

static void frame(float t) {
  if (shown == SHOW_OFF) { render(-1, 0, 1); return; }
  if (shown == SHOW_IDLE) {
    float cycle = STEP_SEC + REST_SEC;
    int view = (int)(t / cycle) % (MESH_PIECES + 1);
    float u = min(1.0f, fmodf(t, cycle) / STEP_SEC);
    float ease = u * u * (3 - 2 * u);
    render(view, 2 * 2 * PI * ease, 1);
    return;
  }
  float since = (millis() - shownAt) / 1000.0f;
  float u = min(1.0f, since / POP_SEC);
  float zoom = 0.6f + 0.4f * u * u * (3 - 2 * u);
  render(shown, 2 * PI * since / TURN_SEC, zoom);
}

void setup() {
  Serial.begin(115200);
  HUB75_I2S_CFG::i2s_pins pins = {R1_PIN, G1_PIN, B1_PIN, R2_PIN, G2_PIN, B2_PIN,
                                  A_PIN, B_PIN, C_PIN, D_PIN, E_PIN,
                                  LAT_PIN, OE_PIN, CLK_PIN};
  HUB75_I2S_CFG mxconfig(PANEL_W, PANEL_H, PANEL_CHAIN, pins);
  mxconfig.clkphase = false;
  mxconfig.double_buff = true;
  display = new MatrixPanel_I2S_DMA(mxconfig);
  if (!display->begin()) {
    Serial.println("Matrix init failed (not enough memory?)");
    while (true) delay(1000);
  }
  display->setBrightness8(BRIGHTNESS);
  display->clearScreen();
  LIGHT = norm({-0.35f, 0.45f, 0.82f});
  vcx = cosf(TILT); vsx = sinf(TILT);
  for (int p = 0; p < MESH_PIECES; p++) measure(p, PIECE_VERT_START[p], PIECE_VERT_START[p + 1]);
  measure(WHOLE, 0, MESH_VERTS);
  Serial.printf("minifig ready: %d triangles, pieces:", MESH_TRIS);
  for (int p = 0; p < MESH_PIECES; p++) Serial.printf(" %s", PIECE_NAMES[p]);
  Serial.println(" all idle off");
}

void loop() {
  static uint32_t start = millis();
  readSerial();
  uint32_t t0 = millis();
  frame((t0 - start) / 1000.0f);
  pushPanel(0, false);                               // left panel
  if (PANEL_CHAIN > 1) pushPanel(1, true);           // mirrored copy
  display->flipDMABuffer();
  frameMs = millis() - t0;
}
