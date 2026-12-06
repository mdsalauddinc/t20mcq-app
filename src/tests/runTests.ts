import assert from 'node:assert/strict';
import { formatSeconds, gradeExam, stripHtmlToText } from '../utils/examGrading';

// 1. Test gradeExam with negative marking (-25%)
const sampleQuestions = [
  { id: 1, correct_answer: 2 },
  { id: 2, correct_answer: 1 },
  { id: 3, correct_answer: 4 },
  { id: 4, correct_answer: 3 },
];

// 2 correct, 1 wrong, 1 skipped => 2*1 - 1*0.25 = 1.75
const res1 = gradeExam(sampleQuestions, { 1: 2, 2: 4, 3: 4 }, 4, 2, 25);
assert.equal(res1.correct, 2);
assert.equal(res1.wrong, 1);
assert.equal(res1.skipped, 1);
assert.equal(res1.score, 1.75);
assert.equal(res1.passed, false);

// 2. Test passing threshold
const res2 = gradeExam(sampleQuestions, { 1: 2, 2: 1, 3: 4, 4: 3 }, 4, 2, 25);
assert.equal(res2.score, 4);
assert.equal(res2.passed, true);

// 3. Test empty questions edge case
const res3 = gradeExam([], {}, 10, 4, 25);
assert.equal(res3.score, 0);
assert.equal(res3.passed, false);

// 4. Test formatSeconds
assert.equal(formatSeconds(600), '10:00');
assert.equal(formatSeconds(65), '01:05');
assert.equal(formatSeconds(-5), '00:00');

// 5. Test stripHtmlToText with Bengali & entities
const html = '<h2>সংখ্যা পদ্ধতি</h2><p>বাইনারি (২) &amp; হেক্সাডেসিমেল</p>';
const clean = stripHtmlToText(html);
assert.equal(clean, 'সংখ্যা পদ্ধতি\nবাইনারি (২) & হেক্সাডেসিমেল');

console.log('ALL_EXAM_GRADING_TESTS_PASSED');
