#pragma once
#include <stdint.h>
// Types live here so Arduino's auto-generated prototypes can see them.
struct V3 { float x, y, z; };
enum Col : uint8_t { YELLOW, RED, BLUE, BLACK, NCOLS };
// A vertex after transform: screen position in 1/16 pixel, depth * 100, light and highlight 0..255.
struct SV { int16_t x, y, z; uint8_t light, spec; };
