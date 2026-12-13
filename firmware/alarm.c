// ATmega328P reference kernel. The host adapter supplies a decoded unsigned
// reading and drives active-high VALID and RESET on the assigned PORTD pins.
// Replace the reading adapter and schedule sampling for a physical target.
#include <avr/io.h>
#include <stdint.h>
typedef struct {
  uint16_t reading, limit;
  uint8_t low, valid, reset, led, sound, done;
} sample_t;
#define bus (*(volatile sample_t *)0x100)
static void sample(void) {
  DDRD = bus.led | bus.sound;
  uint8_t pins = PIND;
  uint16_t x = (pins & bus.reset) ? 0 : bus.reading;
  uint8_t alarm = !(pins & bus.valid) ||
    (bus.low ? x <= bus.limit : x >= bus.limit);
  PORTD = alarm ? DDRD : 0;
}
int main(void) {
  // CONFIG
  for (;;) {
    sample();
    bus.done = 1;
    while (bus.done) {}
  }
}
