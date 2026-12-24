// Compiles the S3 base's sdcard_mount.cpp against a fake SPI bus, card and
// I/O expander, once per way a slot's chip select can be wired.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '../main/sdcard_mount.cpp')

const fakes = {
  'platform/file_cache.h': 'namespace gea::platform::storage { void setMountProvider(bool (*)()); }',
  'driver/sdmmc_host.h': `#pragma once
typedef int gpio_num_t; constexpr gpio_num_t GPIO_NUM_NC = -1;
typedef int esp_err_t; constexpr int ESP_OK = 0, ESP_FAIL = -1, ESP_ERR_INVALID_STATE = 0x103, ESP_ERR_TIMEOUT = 0x107;
constexpr int SDMMC_FREQ_DEFAULT = 20000, SDMMC_FREQ_HIGHSPEED = 40000, SDMMC_SLOT_FLAG_INTERNAL_PULLUP = 1;
struct sdmmc_host_t { int slot; int max_freq_khz; };
struct sdmmc_slot_config_t { int width, clk, cmd, d0, d1, d2, d3, d4, d5, d6, d7, cd, wp, flags; };
struct sdmmc_card_t {};
#define SDMMC_HOST_DEFAULT() sdmmc_host_t{}
#define SDMMC_SLOT_CONFIG_DEFAULT() sdmmc_slot_config_t{}`,
  'driver/spi_common.h': `#pragma once
#include "driver/sdmmc_host.h"
enum spi_host_device_t { SPI1_HOST, SPI2_HOST, SPI3_HOST };
struct spi_bus_config_t { int mosi_io_num, miso_io_num, sclk_io_num, quadwp_io_num, quadhd_io_num, max_transfer_sz; };
constexpr int SDSPI_DEFAULT_DMA = 3;
esp_err_t spi_bus_initialize(spi_host_device_t, const spi_bus_config_t *, int);
esp_err_t spi_bus_free(spi_host_device_t);`,
  'esp_private/spi_common_internal.h': `#pragma once
#include "driver/spi_common.h"
struct spi_bus_attr_t { spi_bus_config_t bus_cfg; };
spi_bus_attr_t *spi_bus_get_attr(spi_host_device_t);`,
  'driver/sdspi_host.h': `#pragma once
#include "driver/spi_common.h"
struct sdspi_device_config_t { spi_host_device_t host_id; gpio_num_t gpio_cs; };
#define SDSPI_HOST_DEFAULT() sdmmc_host_t{}
#define SDSPI_DEVICE_CONFIG_DEFAULT() sdspi_device_config_t{}`,
  'esp_log.h': `#pragma once
inline const char *esp_err_to_name(int) { return ""; }
template <typename... A> void quiet(A &&...) {}
#define ESP_LOGI(...) quiet(__VA_ARGS__)
#define ESP_LOGE(...) quiet(__VA_ARGS__)`,
  'esp_vfs_fat.h': `#pragma once
#include "driver/sdspi_host.h"
struct esp_vfs_fat_sdmmc_mount_config_t { bool format_if_mount_failed; int max_files; int allocation_unit_size; };
esp_err_t esp_vfs_fat_sdspi_mount(const char *, const sdmmc_host_t *, const sdspi_device_config_t *, const esp_vfs_fat_sdmmc_mount_config_t *, sdmmc_card_t **);
inline esp_err_t esp_vfs_fat_sdmmc_mount(const char *, const sdmmc_host_t *, const sdmmc_slot_config_t *, const esp_vfs_fat_sdmmc_mount_config_t *, sdmmc_card_t **) { return ESP_FAIL; }`,
  'sdmmc_cmd.h': '',
  'chip_bindings/expanders/io_expander.h': `#pragma once
namespace gea::platform::esp32::chip_bindings::expanders {
struct IoExpander { bool writePin(int, bool); };
IoExpander &ioExpander();
}`
}

const harness = `
#include "driver/spi_common.h"
#include "esp_vfs_fat.h"
#include "esp_private/spi_common_internal.h"
#include "chip_bindings/expanders/io_expander.h"
#include <cassert>
#include <cstring>
static bool (*provider)();
namespace gea::platform::storage { void setMountProvider(bool (*p)()) { provider = p; } void installSdCardFileCache(); }
static spi_bus_attr_t buses[3];
static bool up[3];
static int initialised, freed, mounts, cardLine = 1, seenHost, seenFreq, seenCs, seenLine;
static bool cardPresent = true, expanderAnswers = true;
esp_err_t spi_bus_initialize(spi_host_device_t h, const spi_bus_config_t *c, int) {
  if (up[h]) return ESP_ERR_INVALID_STATE;
  up[h] = true; buses[h].bus_cfg = *c; ++initialised; return ESP_OK;
}
esp_err_t spi_bus_free(spi_host_device_t h) { assert(up[h]); up[h] = false; ++freed; return ESP_OK; }
spi_bus_attr_t *spi_bus_get_attr(spi_host_device_t h) { return up[h] ? &buses[h] : nullptr; }
esp_err_t esp_vfs_fat_sdspi_mount(const char *, const sdmmc_host_t *h, const sdspi_device_config_t *s, const esp_vfs_fat_sdmmc_mount_config_t *, sdmmc_card_t **) {
  assert(up[h->slot] && h->slot == s->host_id);
  ++mounts; seenHost = h->slot; seenFreq = h->max_freq_khz; seenCs = s->gpio_cs; seenLine = cardLine;
  return cardPresent ? ESP_OK : ESP_ERR_TIMEOUT;
}
namespace gea::platform::esp32::chip_bindings::expanders {
bool IoExpander::writePin(int pin, bool high) { assert(pin == 4); if (!expanderAnswers) return false; cardLine = high; return true; }
IoExpander &ioExpander() { static IoExpander e; return e; }
}
static void otherDevice(spi_host_device_t h, int mosi) { up[h] = true; buses[h].bus_cfg = {mosi, 13, 12, -1, -1, 0}; }
int main(int, char **argv) {
  gea::platform::storage::installSdCardFileCache();
  const bool ok = !std::strcmp(argv[2], "mounts");
  if (!std::strcmp(argv[1], "no-card")) cardPresent = false;
  if (!std::strcmp(argv[1], "no-expander")) expanderAnswers = false;
  if (!std::strcmp(argv[1], "same-bus")) otherDevice(SPI2_HOST, 11);
  if (!std::strcmp(argv[1], "same-bus-no-card")) { otherDevice(SPI2_HOST, 11); cardPresent = false; }
  if (!std::strcmp(argv[1], "other-pins")) otherDevice(SPI2_HOST, 21);
  const bool foreign = up[SPI2_HOST];
  assert(provider() == ok);
  // A later file operation gets the first answer; nothing is mounted twice.
  const int once = mounts;
  assert(provider() == ok && mounts == once);
  if (ok) {
    assert(mounts == 1 && seenHost == EXPECT_HOST && seenFreq == EXPECT_FREQ && seenCs == EXPECT_CS && seenLine == EXPECT_LINE);
    assert(freed == 0 && cardLine == EXPECT_LINE);
  } else {
    assert(freed == initialised);          // our own bus is given back,
    assert(up[SPI2_HOST] == foreign);      // somebody else's is left running,
    assert(cardLine == 1);                 // and the card is deselected.
  }
}
`

const board = (config, expander) => `#pragma once
#include "driver/sdmmc_host.h"
#define GEA_BOARD_MICROSD_SPI 1
#define GEA_BOARD_HAS_EXPANDER ${expander ? 1 : 0}
namespace gea::platform::board {
struct SdMmcConfig { int clk, cmd, data0; }; inline constexpr SdMmcConfig storage{-1, -1, -1};
${config}
}`
const current = (cs, line, host, freq) => `struct SdSpiConfig { int sck, mosi, miso, cs, expanderSelect, spiHost, maxFreqKhz; };
inline constexpr SdSpiConfig storageSpi{12, 11, 13, ${cs}, ${line}, ${host}, ${freq}};`

const boards = {
  // board.h as CLIs before the expander select wrote it: a hard-wired select.
  earlier: { header: board('struct SdSpiConfig { int sck, mosi, miso, cs; }; inline constexpr SdSpiConfig storageSpi{12, 11, 13, -1};', false), expect: ['SPI2_HOST', 20000, -1, 1] },
  hardwired: { header: board(current(-1, -1, 2, 20000), false), expect: ['SPI2_HOST', 20000, -1, 1] },
  gpio: { header: board(current(6, -1, 2, 10000), false), expect: ['SPI2_HOST', 10000, 6, 1] },
  spi3: { header: board(current(6, -1, 3, 20000), false), expect: ['SPI3_HOST', 20000, 6, 1] },
  expander: { header: board(current(-1, 4, 2, 20000), true), expect: ['SPI2_HOST', 20000, -1, 0] }
}
const cases = {
  earlier: { card: 'mounts', 'no-card': 'fails', 'same-bus': 'fails' },
  hardwired: { card: 'mounts', 'no-card': 'fails', 'same-bus': 'fails' },
  gpio: { card: 'mounts', 'no-card': 'fails', 'same-bus': 'mounts', 'same-bus-no-card': 'fails', 'other-pins': 'fails' },
  spi3: { card: 'mounts', 'no-card': 'fails' },
  expander: { card: 'mounts', 'no-card': 'fails', 'no-expander': 'fails', 'same-bus': 'fails' }
}

for (const [name, { header, expect }] of Object.entries(boards)) {
  test(`SPI microSD mount: ${name} chip select`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gea-sdspi-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    for (const [file, text] of Object.entries({ ...fakes, 'board.h': header, 'harness.cpp': harness })) {
      mkdirSync(dirname(join(dir, file)), { recursive: true })
      writeFileSync(join(dir, file), text)
    }
    const binary = join(dir, process.platform === 'win32' ? 'mount.exe' : 'mount')
    const [host, freq, cs, line] = expect
    const compiled = spawnSync(process.env.CXX || (process.platform === 'win32' ? 'clang++' : 'c++'), [
      '-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', dir, `-DEXPECT_HOST=${host}`, `-DEXPECT_FREQ=${freq}`, `-DEXPECT_CS=${cs}`, `-DEXPECT_LINE=${line}`,
      source, join(dir, 'harness.cpp'), '-o', binary
    ], { encoding: 'utf8' })
    assert.equal(compiled.status, 0, compiled.stderr)
    for (const [scenario, result] of Object.entries(cases[name])) {
      const run = spawnSync(binary, [scenario, result], { encoding: 'utf8' })
      assert.equal(run.status, 0, `${name}/${scenario} should be: ${result}\n${run.stderr}`)
    }
  })
}
