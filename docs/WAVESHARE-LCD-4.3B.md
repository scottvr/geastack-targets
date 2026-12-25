# Waveshare ESP32-S3-Touch-LCD-4.3B

The composed target `esp32-s3-waveshare-touch-lcd-4.3b` drives the board's 800×480
parallel RGB panel (ST7262), GT911 touch and CH422G I/O expander. The module is an
ESP32-S3-WROOM-1-N16R8: 16MB quad flash and 8MB octal PSRAM, where the framebuffers
live. The panel electronics are the 7-inch board's
(`esp32-s3-waveshare-touch-lcd-7`), so the definition is that one with the geometry
checked and the notes rewritten for what the B carries off the panel.

The USB-C port is the S3's native USB-Serial/JTAG, the base target's default
console. Unlike the 7-inch board, UART0 (GPIO43/44) feeds the RS485 transceiver,
so there is no second console on a header.

## Wiring and initialization

- RGB: DE5, HSYNC46, VSYNC3, PCLK7; data0–4 = B3–B7 (14, 38, 18, 17, 10),
  data5–10 = G2–G7 (39, 0, 45, 48, 47, 21), data11–15 = R3–R7 (1, 2, 42, 41, 40).
  Pixel clock 16MHz, the family's demo timings (4/8/8 on both axes), pclk on the
  falling edge.
- I2C: SDA8, SCL9; touch, expander and the PCF85063 RTC share the bus.
- PCF85063: sets the system clock at boot unless it reports a power loss, and takes every
  later wall-clock change. Its INT (GPIO6) is not used.
- GT911: INT on GPIO4, which the binding drives low across reset to fix the address at
  0x5d; reset is EXIO1 on the expander.
- CH422G: EXIO1 touch reset, EXIO2 backlight (DISP), EXIO3 panel reset, EXIO4 microSD
  chip-select. `initialOutputs` 0x1e as on the 7-inch: resets released, backlight on,
  card deselected. The CH422G has a single output-enable bit for IO0–IO7, so enabling the
  control outputs makes every IO line an output: 0x1e drives EXIO0 and EXIO5, the
  isolated inputs DI0/DI1, low, and they cannot be read while a composed board runs. The
  base also writes the open-drain lines their default level (0x0f); the definition gives
  the isolated outputs OD0/OD1 no role.
- GPIO0 carries G3, so the BOOT button is not a launcher button.
- The microSD slot is on SPI (MOSI11, SCK12, MISO13, CS on EXIO4), and is
  not declared: the base has no expander-held card select yet.
- Power comes from USB-C, a 7–36V DC input terminal, or a CS8501 single-cell lithium
  charger with its own battery header.

## Off the panel

| Peripheral | Status |
| --- | --- |
| RS485 (SP3485, TX GPIO44, RX GPIO43) | No board role needed: the transceiver switches direction itself, so an app opens it with `Uart.open(1, { tx: 44, rx: 43, baudRate })`. Not exercised. |
| CAN (TJA1051, TX GPIO15, RX GPIO16) | The framework has no CAN driver or API. |
| Isolated outputs OD0/OD1 | The CH422G's open-drain lines (expander pins 8 and 9). The binding can drive them; apps have no API for expander lines. |
| Isolated inputs DI0/DI1 | A hardware limitation: they sit on EXIO0 and EXIO5, and the CH422G has one output enable for all eight IO lines, so they cannot be read while it drives the backlight and the resets. |

Source: the vendor wiki page "ESP32-S3-Touch-LCD-4.3B" (pinout and expander map) and
the family's ESP-IDF demo (`waveshare_rgb_lcd_port.h`) for the timings.

## Verification

This definition, on `targets/esp32-s3/base` with the RTC role and the S3 clock profile, has
not been run on the board yet. An earlier revision of it, on the previous target layout with
the same panel, touch and expander wiring, was.

That revision ran on 2026-10-15 with the counter starter (`gea create --starter counter`)
built on the published stack (cli 0.1.102, compiler 1.0.33, core 0.1.42, engine 0.1.17) and
this branch as the targets root. The USB port identified as an ESP32-S3 (revision v0.2) with
8MB embedded octal PSRAM and 16MB quad flash in USB-Serial/JTAG mode. Build and USB flash
succeeded (2.8MB image, 55% of the slot free). The boot log shows the PSRAM memory test
passing, `CH422G ready (IO0-7 outputs=0x1e)`, `RGB panel ready 800x480 pclk=16000000`,
`GT911 found at 0x5d` running interrupt-driven, and the app at 62.5 fps. The panel shows the
counter; a USB screenshot matches it; `devctl tap` injections and fingers on the glass both
count. With the `build-config.json` entry the UI lays out at device-pixel ratio 1 (without
it the `esp32-s3` base's 1.5 applies and the starter's buttons touch the bottom edge).
Wi-Fi, OTA, the RTC, the microSD slot and the off-panel peripherals were not exercised.
