// Actual release UI, existing fictional fixture, isolated browser storage.
// External requests are blocked; no backend or production records are used.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const site = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/statistics.json')));
fixture.globalFocus = { campuses: [], grades: [], phases: [], tClasses: [], tags: [] };
fixture.currentExamId = 'fixture-exam';
fixture.data.scores = process.env.ENTRY_PASTE_ONLY
    ? [{ ...fixture.data.scores.find(r => r.studentId === 'estimated'), details: { A: 30, B: 50 }, total: 80 }]
    : [];
Object.assign(fixture.data.exams[0], { entryMode: 'count', maxTotal: 80, types: [
    { name: 'A', max: 30, questionCount: 20 }, { name: 'B', max: 50, manualScore: true }
] });
if (process.env.ENTRY_GUEST_ONLY) {
    const [leave,returned] = fixture.data.students;
    leave.leaveStatus = 'long';
    if (process.env.ENTRY_GUEST_ONLY==='shared') {
        const {campus,grade,teachingClass}=leave;
        fixture.data.exams[0].sharedParticipants={
            classes:[{id:'room',campus,grade,teachingClass,teachingCategory:'gaokao'}],
            students:fixture.data.students.slice(2).map(s=>({studentId:s.id,classId:'room'}))
        };
    }
    for (const student of [leave,returned]) student.rosterMembership = {
        version:1,archivedAt:null,includedExamIds:[],excludedExamIds:['fixture-exam','another-exam']
    };
}
const errors = [];
const web = http.createServer((req, res) => {
    const file = path.resolve(site, '.' + new URL(req.url, 'http://local').pathname);
    if (!file.startsWith(site + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.png') ? 'image/png' : 'text/html');
    res.end(fs.readFileSync(file));
});
(async () => {
    await new Promise(r => web.listen(0, '127.0.0.1', r));
    const origin = 'http://127.0.0.1:' + web.address().port;
    const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, headless: true });
    try {
        async function open() {
            const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
            await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
            await context.addInitScript(f => {
                for (const prefix of ['', 'gk2_live_v1:']) {
                    if (!localStorage.getItem(prefix + 'gakuten_data_v1')) localStorage.setItem(prefix + 'gakuten_data_v1', JSON.stringify(f));
                    localStorage.setItem(prefix + 'gakuten_auth', JSON.stringify({ mode: 'admin' }));
                }
            }, fixture);
            const page = await context.newPage();
            page.on('pageerror', e => errors.push(e.message));
            await page.goto(origin + '/Gakuten-2.0.html');
            await ready(page);
            return page;
        }
        async function ready(page) {
            await page.waitForFunction(() => window.app?.ui && !document.getElementById('gk2-startup'));
            await page.evaluate(() => { app.sync.stopAutoSync?.(); gk2.navigate('exams'); });
        }
        const page = await open();
        const field = name => page.locator(`input[data-sid="zero"][data-field="${name}"]`).first();
        async function edit(name, value) { await field(name).fill(''); if (value) await field(name).pressSequentially(value); }
        const record = () => page.evaluate(() => structuredClone(app.store.getScore('zero', 'fixture-exam')));
        const footer = () => field('A').evaluate(input => [...input.closest('table').querySelector('.gk2-entry-stats tr').cells].map(cell => cell.textContent));
        // Read after pending saves so assertions can include the field timestamps.
        const data = () => page.evaluate(() => app.store.withLocalWriteLock(() => JSON.stringify(app.store.state.data)));
        const menu = async () => { await page.locator('#gk2-exam-operations > summary').click(); };
        async function choose(mode) {
            await menu();
            await page.locator('#gk2-entry-mode-toggle').click();
            await page.locator(`[data-entry-mode-choice="${mode}"]`).click();
            await page.mouse.move(800, 700);
        }

        if (process.env.ENTRY_GUEST_ONLY) {
            assert.equal(await field('A').count(),0);
            await menu();
            await page.getByRole('button',{name:'临时参试'}).click({timeout:2500});
            const dialog=page.locator('#temporary-exam-students');
            await dialog.getByRole('checkbox').first().check({timeout:3000});
            await dialog.getByRole('checkbox').nth(1).check();
            if (process.env.GUEST_SCREEN) await dialog.screenshot({path:process.env.GUEST_SCREEN});
            await dialog.getByRole('button',{name:/加入本次考试/}).click();
            await field('A').waitFor({timeout:3000});
            await data();
            await page.reload(); await ready(page);
            await field('A').waitFor({timeout:3000});
            assert.ok(await page.locator('input[data-sid="partial"]').count());
            await edit('A','3'); await field('A').blur();
            await data();
            assert.equal((await record()).details.A,4.5);
            const saved=JSON.parse(await data());
            assert.equal(saved.students.find(s=>s.id==='zero').leaveStatus,'long');
            if (process.env.ENTRY_GUEST_ONLY==='shared') {
                const rows=saved.exams[0].sharedParticipants.students;
                assert.equal(rows.length,fixture.data.students.length);
                assert.equal(rows.find(row=>row.studentId==='zero').classId,'room');
            } else assert.deepEqual(saved.students.find(s=>s.id==='zero').rosterMembership.excludedExamIds,['another-exam']);
            assert.deepEqual(errors,[]);
            console.log('PASS temporary participation, reload, score and unchanged leave');
            return;
        }

        if (process.env.ENTRY_PASTE_ONLY) {
            const paste = (text, target = field('A')) => target.evaluate((input, text) => {
                const data = new DataTransfer();
                data.setData('text', text);
                input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
            }, text);
            const confirm = () => page.locator('#paste-preview-confirm').click({ timeout: 3000 });
            const preview = page.locator('#paste-preview-body .preview-input');
            const ids = await field('A').evaluate(input => [...input.closest('tbody').rows].slice(0,3).map(row => row.dataset.gk2EntryStudent));
            await paste('3\r\n\r\n5\r\n');
            assert.deepEqual(await preview.evaluateAll(nodes => nodes.map(n => n.value)), ['3', '', '5']);
            await confirm();
            assert.deepEqual(await page.evaluate(ids => ids.map(id => app.store.getScore(id,'fixture-exam')?.details.A ?? null), ids), [4.5,null,7.5]);
            await paste('B\n17');
            await confirm();
            assert.deepEqual((await record()).details, { A: 4.5, B: 17 });
            await choose('wrong');
            await paste('4\t35');
            await confirm();
            await page.locator('#gk2-entry-local-undo').click({ timeout: 3000 });
            assert.deepEqual((await record()).details, { A: 4.5, B: 17 });
            assert.equal(await field('A').inputValue(), '17');
            assert.equal(await field('B').inputValue(), '17');
            await paste('缺考\t缺考');
            await preview.first().fill('0');
            await preview.last().fill('12');
            await confirm();
            assert.deepEqual((await record()).details, { A: 30, B: 12 });
            await edit('B', '13');
            await page.locator('#gk2-entry-local-undo').click({ timeout: 3000 });
            assert.equal((await record()).details.B, 13);
            await paste('B\n-');
            assert.match(await page.locator('#gk2-paste-review-flags').innerText(), /跳过 1 个局部缺考/);
            await preview.first().fill('14');
            assert.match(await page.locator('#paste-preview-note').innerText(), /覆盖 1 格/);
            await page.locator('#paste-preview-undo').click();
            assert.match(await page.locator('#paste-preview-note').innerText(), /覆盖 0 格。预览 1 行/);
            assert.match(await page.locator('#gk2-paste-review-flags').innerText(), /跳过 1 个局部缺考/);
            await confirm();
            assert.deepEqual((await record()).details, { A: 30, B: 13 });
            assert.equal((await record()).examAbsent, false);
            await paste('A\tA\n6\t9');
            assert.equal(await page.locator('#paste-preview-confirm').isDisabled(), true);
            assert.match(await page.locator('#gk2-paste-review-flags').innerText(), /重复映射/);
            await page.locator('#paste-map-col-1').selectOption('1');
            await preview.last().fill('25');
            await page.locator('#paste-preview-undo').click();
            assert.equal(await preview.last().inputValue(), '9');
            await confirm();
            assert.deepEqual((await record()).details, { A: 21, B: 9 });
            await field('A').focus();
            await paste('缺考\t缺考');
            await confirm();
            assert.equal((await record()).examAbsent, true);
            await page.locator('#gk2-entry-local-undo').click({ timeout: 3000 });
            assert.deepEqual((await record()).details, { A: 21, B: 9 });
            await paste('缺考\t缺考');
            await confirm();
            assert.equal((await record()).examAbsent, true);
            const chip = page.locator('[data-tt-state="未录入"]').first();
            await chip.click();
            await page.evaluate(() => gk2.entryProgress());
            assert.equal(await chip.getAttribute('aria-pressed'), 'true');
            assert.equal(await field('A').isVisible(), false);
            await page.evaluate(() => app.ui.searchStudentInExams('虚构学生1'));
            assert.equal(await field('A').isVisible(), true);
            assert.equal(await chip.getAttribute('aria-pressed'), 'false');
            console.log('PASS filter survives a progress refresh and search reveals a hidden absent student.');
            console.log('PASS paste alignment, header mapping, wrong-count undo, edited and confirmed absences.');
            console.log('PASS partial absence preserves scores, duplicate mapping blocks until fixed, full absence can be undone.');
            const estimated = name => page.locator(`input[data-sid="estimated"][data-field="${name}"]`).first();
            const readState = () => page.evaluate(() => {
                const r = app.store.getScore('estimated', 'fixture-exam');
                return [r.total, r.estimatedTotal, gk2.scoreState(r, app.store.state.data.exams[0])];
            });
            const imported = await page.evaluate(() => {
                const {students, exams:[exam], scores} = app.store.state.data;
                const stage = (field, value, records) => gk2Import.stage(['姓名',field],
                    [{姓名:'虚构学生4',[field]:value}],exam,students,records).updates[0].next;
                const first = stage('A(30)',6,scores);
                const second = stage('B(50)',0,[first]);
                return [first.details.B, gk2.scoreState(first,exam), second.total, gk2.scoreState(second,exam)];
            });
            assert.deepEqual(imported,[50,'预估',6,'已录入']);
            await paste('A\n4', estimated('A'));
            await confirm();
            assert.deepEqual(await readState(), [74, 40, '预估']);
            await page.locator('#gk2-entry-local-undo').click({timeout:3000});
            assert.deepEqual(await readState(), [80, 40, '预估']);
            await estimated('A').fill('4');
            await page.waitForFunction(() => !app.store.hasUnsavedChanges);
            await page.reload(); await ready(page);
            assert.deepEqual(await readState(), [74, 40, '预估']);
            assert.equal(await estimated('B').inputValue(),'50');
            await page.locator('#p-check').click();
            assert.match(await page.locator('#tt-dialog').innerText(), /仍为预估：B/);
            await page.locator('#tt-dialog .tt-close').click();
            await estimated('B').fill('');
            await estimated('B').pressSequentially('33');
            assert.deepEqual(await readState(), [57, 40, '已录入']);
            await page.waitForFunction(() => !app.store.hasUnsavedChanges);
            await page.reload(); await ready(page);
            assert.deepEqual(await readState(), [57, 40, '已录入']);
            console.log('PASS replacing an estimate with actual scores retains the target and survives reload.');
            await choose('score');
            const empty = page.locator('input[data-sid="partial"][data-field="A"]').first();
            await empty.focus();
            await paste('.5', empty);
            const partial = () => page.evaluate(() => structuredClone(app.store.getScore('partial', 'fixture-exam')));
            assert.equal((await partial()).details.A, 0.5);
            await paste('A\n.75', empty);
            await confirm();
            assert.equal((await partial()).details.A, 0.75);
            await empty.fill('');
            await empty.blur();
            await page.waitForFunction(() => document.querySelector('[data-tt-state="未录入"] b')?.textContent === '7');
            await page.locator('[data-tt-state="未录入"]').first().click();
            assert(await empty.isVisible());
            console.log('PASS leading decimal paste and cleared row in missing-score filter.');
            assert.deepEqual(errors, []);
            return;
        }
        if (!process.env.ENTRY_UI_ONLY) {
        await field('A').fill('5');
        assert.equal((await record()).details.A, 7.5);
        assert.match((await footer())[2], /已填 1\/\d+均分 7.5/);
        assert.equal(await field('A').inputValue(), '5');
        await edit('B', '37');
        assert.equal((await record()).total, 44.5);
        assert.match((await footer()).at(-1), /均分 44.5/);
        console.log('PASS correct-count entry immediately refreshes type and total averages without switching.');

        const before = await data();
        await choose('wrong');
        assert.equal(await field('A').inputValue(), '15');
        assert.equal(await field('B').inputValue(), '37');
        assert.equal(await field('B').getAttribute('data-entry-kind'), 'score');
        assert.match(await field('A').getAttribute('aria-label'), /错误题数/);
        assert.equal(await data(), before);
        await field('A').fill('0');
        assert.equal((await record()).details.A, 30);
        assert.equal((await record()).questionCounts.A, 20);
        await edit('A', '20');
        assert.equal((await record()).details.A, 0);
        assert.equal((await record()).questionCounts.A, 0);
        assert.match((await footer())[2], /均分 0.0/);
        const valid = await data();
        await field('A').evaluate(input => { input.value = '21'; input.dispatchEvent(new Event('input', { bubbles: true })); });
        assert.equal(await field('A').getAttribute('aria-invalid'), 'true');
        await field('A').blur();
        assert.equal(await field('A').inputValue(), '20');
        assert.equal(await data(), valid);
        await field('A').fill('');
        assert.equal((await record()).details.A, undefined);
        assert.equal((await record()).questionCounts.A, undefined);
        assert.match((await footer())[2], /已填 0\/\d+均分 -/);
        console.log('PASS wrong counts preserve canonical records, manual fields, zero, blanks, and invalid-input recovery.');

        page.once('dialog', dialog => dialog.accept('2'));
        await field('A').evaluate(input => input.closest('table').querySelector('.gk2-entry-type-quickfill').click());
        assert.equal((await record()).details.A, 27);
        assert.equal(await field('A').inputValue(), '2');
        await field('A').evaluate(input => input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: (() => { const d = new DataTransfer(); d.setData('text', '3'); return d; })() })));
        assert.equal((await record()).details.A, 25.5);
        assert.equal(await field('A').inputValue(), '3');
        await field('A').evaluate(input => input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: (() => { const d = new DataTransfer(); d.setData('text', '4\t35'); return d; })() })));
        await page.locator('#paste-preview-confirm').click();
        assert.equal((await record()).details.A, 24);
        assert.equal((await record()).details.B, 35);
        assert.equal(await field('A').inputValue(), '4');
        console.log('PASS quick fill, single-cell paste, and previewed multi-cell paste save wrong counts correctly.');

        await choose('score');
        assert.equal(await field('A').inputValue(), '24');
        await edit('A', '12');
        const offStep = await data();
        await choose('count');
        assert.equal(await field('A').inputValue(), '8');
        await choose('wrong');
        assert.equal(await field('A').inputValue(), '12');
        assert.equal(await data(), offStep);
        await choose('score');
        await edit('A', '12.1');
        const preserved = await data();
        await choose('wrong');
        assert.equal(await field('A').inputValue(), '');
        assert.equal(await field('A').getAttribute('placeholder'), '保留原分');
        assert.equal(await data(), preserved);
        assert.equal(await field('A').locator('..').locator('[data-gk2-count-score]').innerText(), '12.1');
        await page.locator('input[data-sid="partial"][data-field="A"]').first().fill('');
        page.once('dialog', dialog => dialog.accept('5'));
        await field('A').evaluate(input => input.closest('table').querySelector('.gk2-entry-type-quickfill').click());
        assert.equal((await record()).details.A, 12.1);
        assert.equal(await field('A').getAttribute('placeholder'), '保留原分');
        assert.equal(await page.evaluate(() => app.store.getScore('partial', 'fixture-exam').details.A), 22.5);
        console.log('PASS three-mode round trips preserve scores, including scores without whole-question equivalents.');

        await menu();
        const heights = await page.locator('#gk2-exam-operations > .gk2-action-menu-body > button, #gk2-exam-operations .gk2-entry-quickfill-menu-control, #gk2-exam-operations .gk2-entry-mode-control').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
        assert(heights.length >= 6); assert(heights.every(height => height === 42), JSON.stringify(heights));
        await page.getByRole('button', { name: '设置默认录入模式', exact: true }).click();
        const localBefore = await data();
        await page.locator('input[name="gk2-entry-mode-default"][value="wrong"]').check();
        assert.equal(await data(), localBefore);
        assert.equal(await page.evaluate(() => localStorage.getItem('gk2_entry_mode_default_v1')), 'wrong');
        await page.reload(); await ready(page);
        assert.equal(await field('A').getAttribute('data-count-mode'), 'wrong');
        const other = await open();
        assert.equal(await other.evaluate(() => localStorage.getItem('gk2_entry_mode_default_v1')), null);
        assert.equal(await other.locator('input[data-sid="zero"][data-field="A"]').first().getAttribute('data-count-mode'), 'count');
        console.log('PASS menu row heights match, defaults survive reload, and a second browser keeps its own mode.');
        }
        if (process.env.ENTRY_UI_ONLY) {
            await page.evaluate(() => app.ui.toggleExamEntryMode('fixture-exam', 'wrong'));
            const labels = page.locator('.gk2-count-labels').first();
            assert.equal(await labels.textContent(), '答错题数折算分');
            assert.equal(await field('A').getAttribute('placeholder'), '');
            assert.equal(await field('B').getAttribute('placeholder'), '');
            const gears = await page.evaluate(() => ['.gk2-entry-mode-settings-toggle svg', '.gk2-entry-quickfill-settings-toggle svg'].map(selector => document.querySelector(selector).outerHTML));
            assert.equal(gears[0], gears[1]);
            await page.evaluate(() => app.ui.toggleExamEntryMode('fixture-exam', 'count'));
            assert.equal(await labels.textContent(), '答对题数折算分');
            assert.equal(await field('A').getAttribute('placeholder'), '');
            await page.evaluate(() => app.ui.toggleExamEntryMode('fixture-exam', 'wrong'));
            console.log('PASS count headers follow the mode, ordinary inputs stay blank, and both gear icons match.');
        }
        if (process.env.ENTRY_SCREENSHOT) {
            await menu(); await page.locator('#gk2-entry-mode-toggle').click();
            await page.screenshot({ path: process.env.ENTRY_SCREENSHOT });
            await page.setViewportSize({ width: 390, height: 844 });
            await page.locator('#gk2-exam-operations > summary').scrollIntoViewIfNeeded();
            await menu();
            const bounds = await page.locator('#gk2-exam-operations > .gk2-action-menu-body').boundingBox();
            const contentLeft = await page.locator('.main-content').evaluate(node => node.getBoundingClientRect().left);
            assert(bounds.x >= contentLeft && bounds.x + bounds.width <= 390, JSON.stringify(bounds));
            await page.getByRole('button', { name: '设置默认录入模式', exact: true }).click();
            await page.screenshot({ path: process.env.ENTRY_SCREENSHOT.replace('.png', '-mobile.png') });
            console.log('PASS mobile menu fits the viewport and exposes local default settings.');
        }
        const templatePage = await open();
        await templatePage.evaluate(() => app.ui.openExamModal());
        await templatePage.locator('#m-campuses-container input').first().check();
        await templatePage.locator('#m-class-scope input').first().check();
        await templatePage.locator('#m-ename').fill('新建后自动选中的考试');
        await templatePage.getByRole('button',{name:'确定创建'}).click();
        await templatePage.waitForFunction(()=>{
            const id=app.store.state.data.exams.find(exam=>exam.name==='新建后自动选中的考试')?.id;
            const card=id && document.getElementById('e-card-'+id);
            return card && !card.hidden && document.getElementById('global-exam').value===id &&
                card.querySelector('input.score-input[data-eid="'+id+'"][data-field="听力"]')?.value==='';
        },null,{timeout:7000});
        const createdId = await templatePage.locator('#global-exam').inputValue();
        await templatePage.locator('#gk2-current-exam-trigger').click();
        await templatePage.locator('[role="option"][data-value="fixture-exam"]').click();
        await templatePage.locator('#e-card-fixture-exam').waitFor({state:'visible'});
        await templatePage.evaluate(id=>document.getElementById('e-card-'+id).remove(),createdId);
        await templatePage.locator('#gk2-current-exam-trigger').click();
        await templatePage.locator(`[role="option"][data-value="${createdId}"]`).click();
        await templatePage.locator(`#e-card-${createdId} input.score-input[data-eid="${createdId}"]`).first().waitFor({state:'visible'});
        assert.equal(await templatePage.locator('#e-card-fixture-exam').isVisible(),false);
        await templatePage.evaluate(() => {
            const {campus,grade,teachingClass} = app.store.state.data.students[0];
            const info = {id:'template-class',campus,grade,teachingClass,teachingCategory:'gaokao'};
            const teacher = {mode:'teacher',sharedDirectory:true,teacherId:'template-teacher',campus,grade,classId:teachingClass};
            window.templateTestIdentity = teacher;
            window.__gakutenAuth.getAuth = app.ui._getAuth = () => window.templateTestIdentity;
            gk2TeacherAccounts.classInfo = () => [info];
            gk2TeacherAccounts.directoryRequest = async route => route==='roster'
                ? {classes:{fixture:{info}}}
                : {templates:[],defaults:{},version:0};
            app.ui.openExamModal();
        });
        const picker = templatePage.locator('#m-template-select');
        assert.equal(await templatePage.locator('#m-class-scope input:checked').count(),0);
        assert.equal(await picker.inputValue(),'gaokao-standard');
        assert.equal(await templatePage.locator('#q-list .q-row').count(),6);
        await templatePage.evaluate(() => {
            app.ui.submitTeacherExamChange = payload => { window.templateTestPayload = payload; };
            document.getElementById('m-ename').value='模板测试考试';
            app.ui.doCreateExam();
        });
        const submitted = () => templatePage.evaluate(() => window.templateTestPayload.exam);
        assert.equal((await submitted()).scopeClassId,'template-class');
        assert.deepEqual((await submitted()).classIds,[]);
        await templatePage.locator('#m-class-scope input').check();
        await templatePage.evaluate(() => app.ui.doCreateExam());
        assert.deepEqual((await submitted()).classIds,['template-class']);
        await templatePage.locator('#modal-exam button[onclick*="loadExamTemplate"]').click();
        assert.equal(await templatePage.locator('#q-list .q-row').count(),6);
        await templatePage.evaluate(() => app.ui.openExamTemplateManager());
        const manager = templatePage.getByRole('dialog',{name:'校区模板管理'});
        await manager.getByRole('status').waitFor();
        assert.equal(await manager.getByRole('button',{name:'保存模板'}).isDisabled(),true);
        await manager.getByRole('button',{name:'关闭'}).click();
        await templatePage.evaluate(() => {
            document.getElementById('modal-exam').close();
            window.templateTestIdentity = {mode:'admin',cloudAdmin:true};
            const libraries = new Map();
            gk2TeacherAccounts.directoryRequest = async (route, body) => {
                if (route==='roster') return {classes:{}};
                const kind = new URLSearchParams(route.split('?')[1]).get('kind');
                if (body) libraries.set(route,{...body,version:body.version+1});
                return {templateScope:kind,...(libraries.get(route) || {templates:[],defaults:{},version:0})};
            };
            app.ui.openExamTemplateManager();
        });
        const adminManager = templatePage.getByRole('dialog',{name:'系统通用模板管理'});
        await adminManager.locator('[data-questions] .q-row').waitFor();
        await adminManager.getByRole('button',{name:'从旧模板复制'}).click();
        await adminManager.getByLabel('选择源模板').selectOption('gaokao-standard');
        await adminManager.locator('[data-name]').fill('高二期中卷');
        await adminManager.locator('[data-stage]').selectOption('高二');
        const manual = adminManager.locator('[data-questions] .q-manual').first();
        await manual.check();
        await manual.uncheck();
        await adminManager.locator('[data-default]').check();
        await adminManager.getByRole('button',{name:'保存模板'}).click();
        await adminManager.getByText('已保存。更改适用于之后新建的考试。').waitFor();
        assert.ok(await adminManager.locator('[data-default]').isChecked());
        await templatePage.setViewportSize({width:390,height:844});
        assert.equal(await adminManager.evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth),true);
        console.log('PASS teacher loads the 6-section Gaokao template on the legacy API, and the admin saves a stage default.');
        assert.deepEqual(errors, []);
    } finally { await browser.close(); await new Promise(r => web.close(r)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
