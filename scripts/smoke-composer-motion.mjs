import assert from "node:assert/strict";

// Exercise the mounted, controlled textarea, not a static approximation.
export async function verifyComposerMotion({ evaluate, until }) {
  const field = 'document.querySelector(".mz-composer-input")';
  const wrapper = 'document.querySelector(".mz-message-composer")';
  const button = 'document.querySelector(".mz-composer-send")';
  const set = value => evaluate(`(() => {
    const input = ${field};
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  const geometry = () => evaluate(`(() => {
    const w = ${wrapper}.getBoundingClientRect(), b = ${button}.getBoundingClientRect(), f = ${field}.getBoundingClientRect();
    return { x: b.left - w.left, bottom: w.bottom - b.bottom, y: b.top - w.top, height: f.height, right: b.right - w.right };
  })()`);
  const close = (a, b) => Math.abs(a - b) <= 1;
  await until(`Boolean(${field}) && ${field}.value === "" && ${field}.getBoundingClientRect().height === 44`);
  const initial = await geometry();
  await set("А");
  await until(`${field}.value === "А" && !${button}.disabled`);
  const typed = await geometry();
  assert.ok(close(typed.x, initial.x) && close(typed.y, initial.y) && close(typed.height, 44), "First character does not move the send button");
  await set("Первая строка\nВторая строка\nТретья строка");
  await until(`${field}.getBoundingClientRect().height === 84`);
  const grown = await geometry();
  assert.ok(close(grown.x, initial.x) && close(grown.bottom, initial.bottom) && close(grown.right, initial.right), "Multiline growth keeps tools in the same column");
  await set(Array.from({ length: 20 }, () => "Строка").join("\n"));
  await until(`${field}.getBoundingClientRect().height === 144 && ${field}.scrollHeight > ${field}.clientHeight`);
  const capped = await geometry();
  assert.ok(close(capped.x, initial.x) && close(capped.bottom, initial.bottom), "Long draft is bounded and scrollable");
  await set("");
  await until(`${field}.getBoundingClientRect().height === 44 && ${button}.disabled`);
  const reset = await geometry();
  assert.ok(close(reset.x, initial.x) && close(reset.y, initial.y), "Clearing a draft restores the initial geometry");
  assert.ok(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), "Composer stays within the viewport");
}
