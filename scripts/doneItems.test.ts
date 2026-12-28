import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openItems } from './doneItems.ts';

const LIST = `# Aircraft

- [ ] Training mode: what is left
      is a try:
      - [P] The board:
        - [ ] After the first try:
          - [ ] The tags say the parts' names.
          - [ ] Pause any time is in the way. Instead a note
                at the button.
      - [ ] Playtest.
- [P] Race mode:
      - [ ] Play it on a phone.

Some text.
- [ ] Gliders.
`.split('\n');
const having = (words: string) => openItems(LIST).filter((i) => i.own.includes(words));

test('words inside a nested item are that item alone, not the ones around it', () => {
  const [note, ...more] = having('Pause any time');
  assert.deepEqual(more, []);
  assert.equal(note.text, '- [ ] Pause any time is in the way. Instead a note\n      at the button.');
  assert.deepEqual([note.start, note.end], [7, 9]);
});

test('an item goes with what is nested in it, and ends at the next one whatever its mark', () => {
  const [training] = having('is a try');
  assert.equal(training.end, 10);
  assert.match(training.text, /Playtest\.$/);
  assert.equal(having('Play it on a phone')[0].text, '- [ ] Play it on a phone.');
  assert.equal(having('Gliders')[0].text, '- [ ] Gliders.');
});
