import { bindingInputs, type Binding, type InputRef } from '@f-light/core/input';
import { t } from '../i18n';

const one = (r: InputRef) => (r.kind === 'axis' ? t.inputNames.axis(r.n) : t.inputNames.button(r.n));

/** What a binding reads, in the player's words: "Axis 3", "Buttons 5 and 6", "Hat (Axis 10),
 *  left and right". axes: how many axes the controller has (raw channels after them are buttons). */
export function inputLabel(b: Binding, axes: number): string {
  const { inputs, hat } = bindingInputs(b, axes);
  if (hat) return t.inputNames.hat(one(inputs[0]), hat);
  return inputs.length > 1 ? t.inputNames.pair(one(inputs[0]), one(inputs[1])) : one(inputs[0]);
}
