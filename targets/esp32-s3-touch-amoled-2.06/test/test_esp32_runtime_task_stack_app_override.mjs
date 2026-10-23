#!/usr/bin/env node
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// The base sizes and places the runtime task's stack for every board. An app
// may do the same in gea.defines, and gea_framework.cmake puts that value on the
// whole build; the base must then leave its own definition out, or the two meet
// on one command line and -Werror turns the redefinition into a failed build.
const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const cmake = readFileSync(resolve(repoRoot, 'targets/esp32-s3-touch-amoled-2.06/main/CMakeLists.txt'), 'utf8').replace(/\r\n/g, '\n')

for (const name of ['BYTES', 'EXTERNAL']) {
  const variable = `GEA_EMBEDDED_RUNTIME_TASK_STACK_${name}_DEFINE`
  assert.match(cmake, new RegExp(`set\\(${variable} GEA_EMBEDDED_RUNTIME_TASK_STACK_${name}=`), `${name}: the base has a default`)
  assert.match(cmake, new RegExp(`MATCHES "\\^GEA_EMBEDDED_RUNTIME_TASK_STACK_${name}="\\)\n\\s*set\\(${variable} ""\\)`), `${name}: an app define empties the base's`)
  assert.match(cmake, new RegExp(`\\$\\{${variable}\\}`), `${name}: the definitions list takes the variable`)
}
assert.doesNotMatch(cmake, /^\s*GEA_EMBEDDED_RUNTIME_TASK_STACK_(BYTES|EXTERNAL)=/m, 'no unconditional runtime-stack define remains')
console.log('runtime task stack app override: ok')
