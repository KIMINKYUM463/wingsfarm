import { test } from 'node:test';
import assert from 'node:assert/strict';
import { punchWord, wrapCaption } from './captionText.ts';

test('punchWord: 별표 단어 우선, 단어째로', () => {
  assert.equal(punchWord('색보다 *꼭지*부터 보세요'), '꼭지');
  assert.equal(punchWord('색보다 꼭지부터 보세요'), '색보다 꼭지부터');
  assert.equal(punchWord('저장해 두고 장 볼 때'), '저장해 두고 장');
  assert.equal(punchWord('아주아주긴한단어하나입니다'), '아주아주긴한단어');
});

test('wrapCaption: 끝까지 보여 주고 단어 중간에서 안 자름', () => {
  const lines = wrapCaption('색보다 꼭지부터 보세요. 푸르고 물기가 있으면 좋아요.');
  assert.deepEqual(lines, ['색보다 꼭지부터 보세요.', '푸르고 물기가 있으면 좋아요.']);
  assert.equal(lines.join(' '), '색보다 꼭지부터 보세요. 푸르고 물기가 있으면 좋아요.');
});
