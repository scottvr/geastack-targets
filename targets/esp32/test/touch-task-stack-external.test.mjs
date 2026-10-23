// GEA_EMBEDDED_TOUCH_TASK_STACK_EXTERNAL=1 is an app's way of keeping a touch
// binding's controller object and task stack out of internal SRAM, where a
// board with a real-time audio graph counts every kilobyte. The FT3168
// binding has honoured it since it existed; the GT911 binding carried a 4 KB
// static stack regardless, so a composed RGB board (the Waveshare 4.3B, the
// 7-inch) paid for touch what the AMOLED boards did not. Both bindings take
// the switch the same way: the object placed in external RAM, the task
// created with a heap stack there, and the static members compiled out.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

for (const name of ['ft3168', 'gt911']) {
  const header = read(`../chip_bindings/touch/${name}_controller.h`)
  const source = read(`../chip_bindings/touch/${name}.cpp`)
  assert.match(header, /#ifndef GEA_EMBEDDED_TOUCH_TASK_STACK_EXTERNAL\n#define GEA_EMBEDDED_TOUCH_TASK_STACK_EXTERNAL 0\n#endif/, `${name}: the switch defaults off`)
  assert.match(header, /#if !GEA_EMBEDDED_TOUCH_TASK_STACK_EXTERNAL\n\s*StaticTask_t taskControlBlock_ = \{\};\n\s*StackType_t taskStack_\[kTaskStackWords\] = \{\};\n#endif/, `${name}: the static stack is compiled out`)
  assert.match(source, /heap_caps_malloc\(sizeof\(TouchController\), MALLOC_CAP_SPIRAM \| MALLOC_CAP_8BIT\)/, `${name}: the controller lives in external RAM`)
  assert.match(source, new RegExp(`xTaskCreatePinnedToCoreWithCaps\\(\\s*taskEntry, "${name}-touch", static_cast<std::uint32_t>\\(kTaskStackWords \\* sizeof\\(StackType_t\\)\\), this, kTaskPriority,\\s*&task_, 1, MALLOC_CAP_SPIRAM \\| MALLOC_CAP_8BIT\\)`), `${name}: the task stack comes from external RAM`)
  assert.match(source, new RegExp(`xTaskCreateStaticPinnedToCore\\(taskEntry, "${name}-touch"`), `${name}: the static path stays the default`)
}
