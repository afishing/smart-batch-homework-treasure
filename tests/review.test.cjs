// Run from the project root with node --test tests/review.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function training(storage = { getItem: () => null, setItem() {} }) {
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
        localStorage: storage,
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

function memoryBank(initial = []) {
    let value = JSON.stringify(initial);
    return {
        getItem: () => value,
        setItem: (key, data) => { assert.equal(key, 'questionBank'); value = data; },
    };
}

test('planning is explicit, deduplicates a missed question and leaves submitted answers out', () => {
    const storage = memoryBank();
    const s = training(storage);
    s.reviewHistory({ details: [mistake, mistake, { ...mistake, question_text: '5+3', standard_answer: '8' }] });
    s.trainingQuestions.value[0]._userAnswer = 'private attempt';
    s.trainingQuestions.value[2]._userAnswer = '8';
    s.checkTrainingAnswers();
    assert.equal(storage.getItem(), '[]');
    s.planMistakes();
    s.planMistakes();
    const saved = JSON.parse(storage.getItem());
    assert.equal(saved.length, 1);
    assert.ok(!storage.getItem().includes('private attempt'));
    assert.equal(saved[0].standard_answer, '4');
    assert.equal(training(storage).dueQuestions.value.length, 1);
});

test('a due review advances once per round and mistakes return today', () => {
    const storage = memoryBank([{ ...mistake, examId: 'original', examFilename: '基础题' }]);
    const s = training(storage);
    s.startTraining();
    s.checkTrainingAnswers();
    s.planMistakes();
    assert.equal(s.questionBank.value.length, 1);
    assert.equal(s.questionBank.value[0].examId, 'original');
    s.endTraining();
    s.startDueReview();
    s.trainingQuestions.value[0]._userAnswer = '4';
    s.checkTrainingAnswers();
    s.checkTrainingAnswers();
    const saved = JSON.parse(storage.getItem());
    assert.equal(saved[0].review.level, 1);
    assert.ok(saved[0].review.dueAt > Date.now());
    assert.equal(s.dueQuestions.value.length, 0);
    saved[0].review.dueAt = 1;
    const next = training(memoryBank(saved));
    next.startDueReview();
    next.checkTrainingAnswers();
    assert.equal(next.questionBank.value[0].review.level, 0);
    assert.equal(next.dueQuestions.value.length, 1);
});

test('invalid answers, malformed records and unavailable storage are handled safely', () => {
    let writes = 0;
    const broken = training({ getItem: () => '{', setItem: () => { writes++; } });
    assert.ok(broken.bankWarning.value);
    broken.addToBank(mistake);
    assert.equal(writes, 0);
    const full = training({ getItem: () => '[]', setItem: () => { throw Error('quota'); } });
    full.addToBank(mistake);
    assert.equal(full.questionBank.value.length, 0);
    assert.ok(full.bankWarning.value);
    const s = training();
    assert.equal(s.historyMistakes({ details: {} }).length, 0);
    assert.equal(s.historyMistakes({ details: [null, { ...mistake, standard_answer: {} }] }).length, 0);
    s.questionBank.value = [{ ...mistake, standard_answer: '   ' }];
    s.startTraining();
    assert.equal(s.trainingActive.value, false);
});

test('removing a question during practice never recreates it on grading', () => {
    const s = training(memoryBank([{ ...mistake, review: { level: 0, dueAt: 1 } }]));
    s.startDueReview();
    s.removeFromBank(0);
    s.checkTrainingAnswers();
    assert.equal(s.questionBank.value.length, 0);
});

test('retrying a due question keeps its schedule, which can be removed separately', () => {
    const s = training(memoryBank([{ ...mistake, review: { level: 2, dueAt: 1 } }]));
    s.startDueReview();
    s.checkTrainingAnswers();
    s.retryMistakes();
    s.trainingQuestions.value[0]._userAnswer = '4';
    s.checkTrainingAnswers();
    assert.equal(s.questionBank.value[0].review.level, 1);
    s.stopReview(0);
    assert.equal(s.plannedQuestions.value.length, 0);
    assert.equal(s.readyCount.value, 1);
});

test('a stale tab does not overwrite a newer question bank', () => {
    const storage = memoryBank([]);
    const first = training(storage);
    const second = training(storage);
    first.addToBank(mistake);
    second.addToBank({ ...mistake, question_text: '5+3' });
    assert.match(second.bankWarning.value, /其他页面/);
    assert.equal(JSON.parse(storage.getItem())[0].question_text, '2+2');
});

test('reviewing selects the oldest due items only, never advances future items', () => {
    const s = training(memoryBank([3, 1, 2, Date.now() + 86400000].map(time => ({
        ...mistake, question_text: String(time), review: { level: 1, dueAt: time }
    }))));
    s.trainingCount.value = 2;
    s.startDueReview();
    assert.deepEqual(Array.from(s.trainingQuestions.value, q => q.question_text), ['1', '2']);
    s.trainingQuestions.value[0]._userAnswer = '4';
    s.checkTrainingAnswers();
    assert.deepEqual(Array.from(s.questionBank.value, q => q.review.level), [1, 2, 0, 1]);
});
