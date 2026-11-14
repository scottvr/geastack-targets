#!/usr/bin/env node
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// A composed board that declares no `chips.audio` has no codec, so the app's
// audio binding takes the no-audio stub sources whatever the app imports. The
// app's audio capability itself is kept: GEA_EMBEDDED_APP_USES_AUDIO is also
// the scheduling policy an audio app asks for (blocking render-worker waits,
// task priorities), and an app with real-time audio of its own needs it on a
// board without a speaker just the same. The flag comes from target.cmake,
// which the CLI writes from the definition.
const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const cmake = readFileSync(resolve(repoRoot, 'targets/esp32-s3-touch-amoled-2.06/main/CMakeLists.txt'), 'utf8').replace(/\r\n/g, '\n')

const codec = cmake.indexOf('set(GEA_EMBEDDED_BOARD_HAS_CODEC 1)')
assert.ok(codec >= 0, 'the codec flag defaults on')
const guard = cmake.indexOf('if(GEA_CUSTOM_TARGET_ACTIVE AND DEFINED GEA_CUSTOM_TARGET_HAS_AUDIO AND NOT GEA_CUSTOM_TARGET_HAS_AUDIO)', codec)
assert.ok(guard > codec, 'the custom-target guard follows the default')
const guardBody = cmake.slice(guard, cmake.indexOf('\nendif()', guard))
assert.match(guardBody, /set\(GEA_EMBEDDED_BOARD_HAS_CODEC 0\)/)
assert.doesNotMatch(guardBody, /set\(GEA_EMBEDDED_CAPABILITY_AUDIO/, 'the capability is the app analysis, not the board')

const selection = cmake.indexOf('if(GEA_EMBEDDED_CAPABILITY_AUDIO AND GEA_EMBEDDED_BOARD_HAS_CODEC)')
assert.ok(selection > guard, 'the codec sources need both the capability and the codec')
const block = cmake.slice(selection, cmake.indexOf('if(GEA_EMBEDDED_CAPABILITY_BLE)', selection))
assert.match(block, /chip_bindings\/audio\/es8311\.cpp/)
assert.match(block, /GEA_EMBEDDED_APP_USES_AUDIO=1 GEA_BOARD_HAS_SPEAKER=1/)
assert.match(block, /services\/audio_runtime_stub\.cpp/)
assert.match(block, /GEA_EMBEDDED_AUDIO_UNUSED=1\)\n\s*if\(GEA_EMBEDDED_CAPABILITY_AUDIO\)[\s\S]*?GEA_EMBEDDED_APP_USES_AUDIO=1\)/, 'the stub build of an audio app keeps the policy define')

console.log('custom target audio stub: ok')
