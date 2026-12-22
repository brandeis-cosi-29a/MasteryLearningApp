const test = require('node:test');
const assert = require('node:assert/strict');
const {fixture, serve} = require('./helpers/app.cjs');
const {id, equal} = require('./helpers/models.cjs');

const answersFor = (db, ids, student) => db.Answer.rows.filter(a =>
  equal(a.courseId, ids.course) && equal(a.problemId, ids.problem) && equal(a.studentId, student));

test('"+" on the grading grid reuses an existing answer instead of creating another', async () => {
  const {app, db, ids} = fixture();
  const plus = student => `/gradeProblemWithoutAnswer/${ids.course}/${ids.pset}/${ids.problem}/${student}`;
  await serve(app, async request => {
    const first = await request(plus(ids.student), {user: ids.ta});
    assert.equal(first.status, 302);
    const created = answersFor(db, ids, ids.student);
    assert.equal(created.length, 1);
    assert.equal(created[0].answer, 'no answer');
    assert(equal(created[0].psetId, ids.pset));
    assert.equal(first.headers.get('location'), `/showReviewsOfAnswer/${ids.course}/${ids.pset}/${created[0]._id}`);

    const second = await request(plus(ids.student), {user: ids.owner});
    assert.equal(second.status, 302);
    assert.equal(answersFor(db, ids, ids.student).length, 1, 'clicking "+" again must not add a second placeholder');
    assert.equal(second.headers.get('location'), first.headers.get('location'));

    // A student who already submitted keeps their real answer.
    const submitted = await request(plus(ids.classmate), {user: ids.ta});
    assert.equal(submitted.status, 302);
    assert.equal(answersFor(db, ids, ids.classmate).length, 1);
    assert.equal(answersFor(db, ids, ids.classmate)[0].answer, 'protected answer');
    assert.equal(submitted.headers.get('location'), `/showReviewsOfAnswer/${ids.course}/${ids.pset}/${ids.answer}`);

    const before = db.Answer.rows.length;
    assert.equal((await request(plus(ids.student), {user: ids.student})).status, 403);
    assert.equal((await request(`/gradeProblemWithoutAnswer/${ids.course}/${ids.pset}/${ids.otherProblem}/${ids.student}`, {user: ids.ta})).status, 404);
    assert.equal((await request(plus(ids.outsider), {user: ids.ta})).status, 404);
    assert.equal(db.Answer.rows.length, before, 'rejected requests write nothing');
  });
});

test('grading grid shows duplicate answers as a warning with a link to each, not a blank cell', async () => {
  const {app, db, ids} = fixture({realViews: true});
  const duplicate = id(500);
  db.Answer.rows.push({...db.Answer.rows[0], _id: duplicate, answer: 'no answer', review: undefined, points: undefined});
  await serve(app, async request => {
    const response = await request(`/gradeProblemSet/${ids.course}/${ids.pset}`, {user: ids.ta});
    const html = await response.text();
    assert.equal(response.status, 200, html);
    assert.match(html, /class="duplicate-answers"/);
    assert.match(html, /2 answers:/);
    for (const answer of [ids.answer, duplicate]) {
      assert(html.includes(`/showReviewsOfAnswer/${ids.course}/${ids.pset}/${answer}`), `link to answer ${answer}`);
    }
    // The student with no answer still gets the "+" link.
    assert(html.includes(`/gradeProblemWithoutAnswer/${ids.course}/${ids.pset}/${ids.problem}/${ids.student}`));
  });
});
