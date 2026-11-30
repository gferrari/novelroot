import assert from "node:assert/strict";
import test from "node:test";
import { parseCondition } from "../src/conditions.ts";
import { parseScript, serializeScript, type ScriptChoiceBlock, type ScriptJumpBlock } from "../src/scriptBlocks.ts";

function roundTrip(source: string): string {
  const output = serializeScript(parseScript(source));
  assert.equal(serializeScript(parseScript(output)), output);
  return output;
}

test("AUD-002: option conditions keep boolean operators, parentheses and quoted pipes", () => {
  const source = `> [choice] ¿Qué hacés?
> [option] Ir -> end | if: (ready && trusted) || mode == "a|b"
> [option] Esperar -> end | unless: !blocked || fallback
`;
  const choice = parseScript(source).blocks[0] as ScriptChoiceBlock;
  assert.equal(choice.options[0].condition, '(ready && trusted) || mode == "a|b"');
  assert.equal(choice.options[0].extra, undefined);
  assert.equal(choice.options[1].unless, "!blocked || fallback");
  assert.doesNotThrow(() => parseCondition(choice.options[0].condition!));
  assert.equal(roundTrip(source), source);
});

test("AUD-002: jumps keep compound conditions and quoted pipes", () => {
  const source = `> [jump] end | if: ready || trusted
> [jump] fallback | unless: mode == "left|right" && !blocked
`;
  const jumps = parseScript(source).blocks as ScriptJumpBlock[];
  assert.equal(jumps[0].condition, "ready || trusted");
  assert.equal(jumps[0].extra, undefined);
  assert.equal(jumps[1].unless, 'mode == "left|right" && !blocked');
  assert.equal(roundTrip(source), source);
});

test("AUD-002: quoted option text and unknown metadata retain literal pipes", () => {
  const source = `> [choice] Elegir
> [option] "left | right" -> end | note: "a|b" | custom: x || y
`;
  const choice = parseScript(source).blocks[0] as ScriptChoiceBlock;
  assert.equal(choice.options[0].text, '"left | right"');
  assert.equal(choice.options[0].target, "end");
  assert.deepEqual(choice.options[0].extra, ['note: "a|b"', "custom: x || y"]);
  assert.equal(roundTrip(source), source);
});

test("AUD-002: a metadata separator after || is still recognized", () => {
  const source = `> [choice] Elegir
> [option] Ir -> end | if: ready ||| flag: chosen
`;
  const choice = parseScript(source).blocks[0] as ScriptChoiceBlock;
  assert.equal(choice.options[0].condition, "ready ||");
  assert.equal(choice.options[0].flag, "chosen");
  assert.equal(choice.options[0].extra, undefined);
  assert.equal(roundTrip(source), source);
});
