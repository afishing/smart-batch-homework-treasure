// Run from the project root with node --test tests/review.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function training() {
    // Execute the actual Vue setup with in-memory refs, without a browser or network.
    let state;
    const context = {
        Vue: {
            createApp(options) {
                state = options.setup();
                return { use() {}, mount() {} };
            },
            ref: value => ({ value }),
            computed: get => ({ get value() { return get(); } }),
            onMounted() {},
        },
        localStorage: { getItem: () => null },
        ElementPlus: { ElMessage() {} },
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../static/js/app.js'), 'utf8'), context);
    return state;
}

const mistake = { question_text: '2+2', standard_answer: '4', is_correct: false, analysis: '加法' };

test('history excludes correct and incomplete questions and leaves original answers untouched', () => {
    const s = training();
    const item = { details: [
        mistake, { ...mistake, is_correct: true }, { ...mistake, question_text: ' ' },
        { ...mistake, standard_answer: '' }, { ...mistake, is_correct: undefined },
    ] };
    s.reviewHistory(item);
    assert.equal(s.activeNav.value, 'training');
    assert.equal(s.trainingQuestions.value.length, 1);
    assert.equal(s.trainingQuestions.value[0].analysis, '加法');
    s.trainingQuestions.value[0]._userAnswer = '4';
    assert.equal(mistake._userAnswer, undefined);
    assert.equal(s.questionBank.value.length, 0);
});

test('wrong answers alone start a fresh round until none remain', () => {
    const s = training();
    s.reviewHistory({ details: [mistake, { ...mistake, question_text: '1+1', standard_answer: '2' }] });
    s.trainingQuestions.value[0]._userAnswer = ' 4 ';
    s.trainingQuestions.value[1]._userAnswer = '5';
    s.checkTrainingAnswers();
    assert.equal(s.trainingScore.value, 1);
    s.retryMistakes();
    assert.equal(s.trainingChecked.value, false);
    assert.equal(s.trainingScore.value, 0);
    assert.equal(s.trainingQuestions.value.length, 1);
    assert.equal(s.trainingQuestions.value[0].question_text, '1+1');
    assert.equal(s.trainingQuestions.value[0]._userAnswer, '');
    s.trainingQuestions.value[0]._userAnswer = '2';
    s.checkTrainingAnswers();
    s.retryMistakes();
    assert.equal(s.trainingChecked.value, true);
    assert.equal(s.trainingScore.value, 1);
});

test('empty records do nothing and a new review cannot replace an active random round', () => {
    const s = training();
    s.reviewHistory({});
    assert.equal(s.trainingActive.value, false);
    s.questionBank.value = [mistake];
    s.startTraining();
    s.trainingQuestions.value[0]._userAnswer = 'pending';
    s.reviewHistory({ details: [mistake] });
    assert.equal(s.trainingQuestions.value[0]._userAnswer, 'pending');
    s.endTraining();
    s.reviewHistory({ details: [mistake] });
    assert.equal(s.trainingQuestions.value[0]._userAnswer, '');
});
