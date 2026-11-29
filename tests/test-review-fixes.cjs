/* Actual release page + existing SQLite backend, fictional fixture only.
 * One in-memory database and two isolated browsers; all external traffic blocked.
 * NODE_PATH=<bundled node_modules> node tests/test-aliyun-sync.cjs <built site> <backend repo>
 */
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright');
const site = path.resolve(process.argv[2]);
const { createApp } = require(path.resolve(process.argv[3], 'src/server.js'));
const group = 'gakuten_prod_stable_v1';
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/statistics.json')));
fixture.groupId = group;
fixture.deleted.examTemplates ||= {};
fixture.globalFocus = { campuses: [], grades: [], phases: [], tClasses: [], tags: [] };
fixture.currentExamId = 'fixture-exam';
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE kv_items(key TEXT PRIMARY KEY,value BLOB NOT NULL,expiration INTEGER,metadata_json TEXT);' +
    'CREATE TABLE gakuten_rooms(group_id TEXT PRIMARY KEY,revision INTEGER NOT NULL,mirrored_revision INTEGER NOT NULL);' +
    'CREATE TABLE gakuten_snapshots(group_id TEXT NOT NULL,revision INTEGER NOT NULL,snapshot_json TEXT NOT NULL,PRIMARY KEY(group_id,revision));');
const api = createApp(db);
const web = http.createServer((req, res) => {
    const file = path.resolve(site, '.' + new URL(req.url, 'http://local').pathname);
    if (!file.startsWith(site + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.png') ? 'image/png' : 'text/html');
    res.end(fs.readFileSync(file));
});
let hold = false, dropAck = false, gates = [], traffic = [], errors = [], networkDown = [false, false];
const contexts = [], pages = [];
const listen = app => new Promise(r => app.listen(0, '127.0.0.1', r));
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 10000) {
    const end = Date.now() + ms;
    while (!await fn()) { if (Date.now() > end) throw Error('Timed out: ' + fn); await wait(30); }
}
function seed() {
    db.exec('DELETE FROM gakuten_snapshots; DELETE FROM gakuten_rooms; DELETE FROM kv_items;');
    db.prepare('INSERT INTO gakuten_rooms VALUES(?,?,?)').run(group, 1, 1);
    db.prepare('INSERT INTO gakuten_snapshots VALUES(?,?,?)').run(group, 1, JSON.stringify(fixture));
}
const cloud = () => JSON.parse(db.prepare('SELECT snapshot_json FROM gakuten_snapshots ORDER BY revision DESC LIMIT 1').get().snapshot_json);
const score = (s, id = 'zero') => s.data.scores.find(r => r.studentId === id && r.examId === 'fixture-exam');
async function reset() {
    await until(async () => (await Promise.all(pages.map(p => p.evaluate(() => !app.sync.isPushing && !app.sync.isPulling)))).every(Boolean));
    seed(); traffic = []; hold = false; dropAck = false; gates = [];
    for (const p of pages) await p.evaluate(f => {
        const s = app.store, y = app.sync;
        clearTimeout(s.saveTimeout); clearTimeout(y._uploadTimer); clearTimeout(y.pollTimer);
        s.state = structuredClone(f); s.pendingDelta = null; s._syncInFlight = null;
        s.state.localSync = { format: 1, deviceId: s.deviceId, pending: null, inFlight: null };
        s.ensureSyncShape(); s.rebuildScoreIndex(); s.lastLocalDataSnapshot = s.cloneSyncState();
        s.state.syncMeta.lastCloudRevision = 1; s.state.syncMeta.lastError = ''; s.hasUnsavedChanges = false;
        s.writeLocalState();
        Object.assign(y, { _responseRevision: 1, _uploadStartedAt: 0, _retryAt: 0, _uploadFailures: 0, _firstDirtyAt: 0, pendingPush: false, _lampState: 'healthy' });
        app.ui.refresh(); gk2.navigate('exams'); y.startAutoSync();
    }, fixture);
}
const edit = (p, id, field, value) => p.evaluate(({ id, field, value }) => app.ui.saveVal(id, 'fixture-exam', field, String(value)), { id, field, value });
const push = p => p.evaluate(() => app.sync.manualSync());
const clean = p => p.evaluate(() => !app.store.hasPendingDelta() && !app.store._syncInFlight && !app.sync.isPushing && !app.store.state.syncMeta.lastError);
async function concurrent(left, right) {
    hold = true;
    await left(); await right();
    const a = push(pages[0]), b = push(pages[1]);
    await until(() => gates.length === 2);
    hold = false;
    gates[1](); await b; gates[0](); await a;
    assert(await clean(pages[0])); assert(await clean(pages[1]));
    await Promise.all(pages.map(p => p.evaluate(() => app.sync.pull({ silent: true }))));
}
(async () => {
    seed(); await listen(api); await listen(web);
    const origin = 'http://127.0.0.1:' + web.address().port;
    const apiOrigin = 'http://127.0.0.1:' + api.address().port;
    const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
    try {
        for (let i = 0; i < 2; i++) {
            const context = await browser.newContext(); contexts.push(context);
            await context.route('**/*', async route => {
                const req = route.request(), url = new URL(req.url());
                if (url.origin === origin) return route.continue();
                if (url.hostname !== 'sync.nekosensei.cn' || url.pathname !== '/gakuten-all') return route.abort();
                if (networkDown[i]) return route.abort('failed');
                traffic.push({ device: i, method: req.method(), mode: url.searchParams.get('mode'), at: Date.now() });
                if (hold && req.method() === 'POST') await new Promise(resolve => gates.push(resolve));
                const response = await fetch(apiOrigin + url.pathname + url.search, {
                    method: req.method(), ...(req.postData() ? { headers: { 'Content-Type': 'application/json' }, body: req.postData() } : {})
                });
                const body = await response.text();
                if (dropAck && req.method() === 'POST') { dropAck = false; return route.abort('failed'); }
                await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body });
            });
            await context.addInitScript(f => {
                for (const prefix of ['', 'gk2_live_v1:']) {
                    if (!localStorage.getItem(prefix + 'gakuten_data_v1')) localStorage.setItem(prefix + 'gakuten_data_v1', JSON.stringify(f));
                    localStorage.setItem(prefix + 'gakuten_auth', JSON.stringify({ mode: 'admin' }));
                }
                window.alert = () => {}; window.confirm = () => true;
            }, fixture);
            const p = await context.newPage(); pages.push(p); p.on('pageerror', e => errors.push(e.message));
            await p.goto(origin + '/Gakuten-2.0.html');
            await p.waitForFunction(() => window.app?.ui && !document.getElementById('gk2-startup'));
            await until(() => clean(p));
        }

        if(!process.env.REVIEW_WORKFLOWS_ONLY){
        await reset();
        await pages[0].evaluate(()=>{const row=app.store.getScore('zero','fixture-exam');Object.assign(row,{details:{A:30,B:40},total:70});delete row._totalMode;app.store.markAsUnsaved();});await push(pages[0]);
        await edit(pages[0],'zero','A',35);await push(pages[0]);
        assert.equal(score(cloud()).total,75);await pages[1].evaluate(()=>app.sync.pull({silent:true}));assert.equal(await pages[1].evaluate(()=>app.store.getScore('zero','fixture-exam').total),75);
        console.log('PASS legacy manual 70 -> detail sum 75, cloud reread and second device 75');
        await pages[0].evaluate(()=>{gk2.navigate('exams');app.ui.renderExamTables('fixture-exam');app.ui.chooseScoreTotal('zero','fixture-exam');});
        await pages[0].locator('[data-mode]').selectOption('manual-v1');await pages[0].locator('[data-total]').fill('70');await pages[0].locator('[data-save]').click();await push(pages[0]);await edit(pages[0],'zero','A',40);await push(pages[0]);assert.equal(score(cloud()).total,70);assert.equal(score(cloud())._totalMode,'manual-v1');
        await pages[1].evaluate(()=>app.sync.pull({silent:true}));assert.equal(await pages[1].evaluate(()=>app.store.getScore('zero','fixture-exam').total),70);
        console.log('PASS intentional manual total preserved with detail changes and second-device reread');
        await reset();await pages[0].evaluate(()=>{const row=app.store.getScore('zero','fixture-exam');Object.assign(row,{details:{A:30,B:40},total:70,_totalMode:'details-v1'});app.store.markAsUnsaved();gk2.navigate('exams');app.ui.renderExamTables('fixture-exam');});await push(pages[0]);
        const XLSX=require(path.join(site,'assets/xlsx.full.min.js'));
        function spreadsheet(rows){const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),'虚构成绩');return {name:'虚构验收.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(book,{type:'buffer',bookType:'xlsx'}))};}
        const input=()=>pages[0].locator('#file-import-exam-fixture-exam');
        const base=[['姓名','A(50)','B(50)'],['虚构学生1',35,'']];
        await input().setInputFiles(spreadsheet(base));await pages[0].waitForSelector('#gk2-import-preview[open]');assert.match(await pages[0].locator('#gk2-import-preview').innerText(),/A：30 → 35/);await pages[0].locator('[data-cancel]').click();assert.equal(await pages[0].evaluate(()=>app.store.getScore('zero','fixture-exam').total),70);assert.equal(score(cloud()).total,70);
        await input().setInputFiles(spreadsheet(base));await pages[0].locator('[data-commit]').click();await push(pages[0]);assert.deepEqual(score(cloud()).details,{A:35,B:40});assert.equal(score(cloud()).total,75);
        await input().setInputFiles(spreadsheet([['姓名','A(50)'],['虚构学生1',0]]));await pages[0].locator('[data-commit]').click();await push(pages[0]);assert.deepEqual(score(cloud()).details,{A:0,B:40});assert.equal(score(cloud()).total,40);
        for(const cell of ['缺考','无效文字']){await input().setInputFiles(spreadsheet([['姓名','A(50)','B(50)'],['虚构学生1',cell,40]]));assert(await pages[0].locator('[data-commit]').isDisabled());assert.match(await pages[0].locator('#gk2-import-preview').innerText(),/第 2 行/);await pages[0].locator('[data-cancel]').click();}
        assert.equal(score(cloud()).total,40);
        console.log('PASS same XLSX: preview/cancel, blank and missing columns preserve, explicit zero, single-subject absence and text blocked; cloud reread');
        await pages[0].evaluate(()=>{const e=app.store.state.data.exams.find(e=>e.id==='fixture-exam');e.name='虚构周测';app.store.state.data.exams.push({...structuredClone(e),id:'repeat-exam',date:'2025-12-01'});app.store.markAsUnsaved();document.getElementById('modal-import-exam').showModal();for(const [id,value] of [['mi-ename','虚构周测'],['mi-edate','2025-12-02'],['mi-campus','虚构校区'],['mi-grade','2024级']]){const el=document.getElementById(id);if(el.tagName==='SELECT'&&![...el.options].some(o=>o.value===value))el.add(new Option(value,value));el.value=value;}});
        await pages[0].locator('#mi-file').setInputFiles(spreadsheet([['姓名','A(50)'],['虚构学生1',10]]));await pages[0].evaluate(()=>app.ui.doImportExamFromExcel());await pages[0].waitForSelector('#gk2-import-preview[open]');assert.equal(await pages[0].locator('[data-target] option').count(),1);assert.match(await pages[0].locator('[data-target]').innerText(),/新建/);await pages[0].locator('[data-cancel]').click();assert.equal(await pages[0].evaluate(()=>app.store.state.data.exams.length),2);await pages[0].evaluate(()=>document.getElementById('modal-import-exam').close());
        console.log('PASS duplicate names on other dates cannot auto-merge; cancel creates no exam');
        const payload=await pages[0].evaluate(()=>app.ui._buildAISummaryPrompt('隐私姓名',{exam:{name:'敏感考试',date:'2025-01-01',maxTotal:100,types:[{name:'含姓名题型',max:50}]},studentScore:{studentId:'secret-id',total:40,details:{'含姓名题型':40}},gradeAvgScores:{'含姓名题型':30},classAvgScores:{'含姓名题型':20},rank:2,totalStudents:5,prevExamData:{name:'敏感前考',total:30,maxTotal:100}}));
        for(const secret of ['隐私姓名','敏感考试','2025-01-01','含姓名题型','secret-id','敏感前考'])assert(!payload.includes(secret));
        assert(payload.includes('40'));console.log('PASS inspected anonymized AI request construction; no AI request sent');
        await pages[0].evaluate(async()=>{await gk2Dependencies.ensure('comparison');});
        const result=await pages[0].evaluate(()=>{const data=structuredClone(app.store.state.data),e=data.exams[0];e.classScope=[JSON.stringify(['虚构校区','虚构A班'])];data.students.push({...data.students[0],id:'other-class',teachingClass:'乙班',classHistory:[{campus:'虚构校区',teachingClass:'乙班',from:'2024-01-01',to:null}]});const rows=gk2Comparison.model(data,{mode:'admin'}).roster(e);return rows.some(r=>r.student.id==='other-class');});assert.equal(result,false);
        const collision=await pages[0].evaluate(()=>{const state={data:{students:[{id:'a_b'},{id:'a'}],exams:[{id:'c'},{id:'b_c'}],scores:[]},deleted:{scores:{a_b_c:100}}};try{gk2NormalizeScoreKeys(state);return false;}catch(e){return /对应多个/.test(e.message);}});assert(collision);
        }
        await pages[0].evaluate(()=>{gk2.navigate('details');const row=app.store.getScore('zero','fixture-exam');row.aiComment='<img src=x onerror="window.__reviewXss=1">\n第二行';app.ui.openStudentProfile('zero');});
        assert.equal(await pages[0].locator('#ai-summary-content img').count(),0);assert.match(await pages[0].locator('#ai-summary-content').innerText(),/<img/);assert.equal(await pages[0].evaluate(()=>window.__reviewXss),undefined);
        await pages[0].evaluate(async()=>{const original=app.ui._generateAISummaryComment;app.ui._generateAISummaryComment=async()=>{throw Error('<img src=x>\n虚构服务错误');};await app.ui.generateAISummary('zero');app.ui._generateAISummaryComment=original;});
        assert.equal(await pages[0].locator('#ai-summary-content img').count(),0);assert.match(await pages[0].locator('#ai-summary-content').innerText(),/虚构服务错误/);await pages[0].evaluate(()=>document.getElementById('modal-student-profile').close());
        console.log('PASS AI comments and provider errors displayed as plain text with line breaks');
        const templateSource=fs.readFileSync(path.join(site,'src/shared-exam-templates.js'),'utf8');
        const templates=await pages[0].evaluate(async source=>{const calls=[];let fail=true;__gakutenAuth.saveAuth({mode:'teacher',sharedDirectory:true,teacherId:'mock-teacher',campus:'虚构校区',grade:'2024级',classId:'虚构A班'});window.gk2TeacherAccounts={validateSession:value=>value,classInfo:()=>[{campus:'虚构校区',grade:'2024级',teachingClass:'虚构A班',teachingCategory:'gaokao'}],directoryRequest:async path=>{calls.push(path);if(path.includes('kind=campus')&&fail)throw Error('虚构校区读取失败');return {templateScope:path.includes('kind=campus')?'campus':'system',defaults:{},templates:[{id:path.includes('kind=campus')?'campus-ok':'system-ok',name:'可用模板',types:[{name:'听力',max:50}]}]};}};new Function('UI',source)(app.ui.constructor);await app.ui.refreshScopedExamTemplates();const retained=!!document.querySelector('#m-template-select option[value="system-ok"]');document.getElementById('m-template-select').value='system-ok';fail=false;await app.ui.refreshScopedExamTemplates();return {retained,selected:document.getElementById('m-template-select').value,calls};},templateSource);
        assert(templates.retained);assert.equal(templates.selected,'system-ok');assert.equal(templates.calls.filter(path=>path.includes('kind=system')).length,1);assert.equal(templates.calls.filter(path=>path.includes('kind=campus')).length,2);console.log('PASS independent system/campus templates, retained choice, retry only failed source');
        const accountState=await pages[0].evaluate(()=>{window.gk2TeacherGradeSyncStatus=()=>({state:'pending',held:3,pending:1});gk2OpenAccount();const account=document.querySelector('[data-account-status]').textContent;document.getElementById('gk2-account-dialog').close();gk2OpenSyncStatus();const detail=document.getElementById('gk2-sync-dialog').textContent;document.getElementById('gk2-sync-dialog').close();return {account,detail};});assert.match(accountState.account,/有 3 项仅存本机/);assert.match(accountState.detail,/有 3 项仅存本机/);assert(!accountState.account.includes('已同步'));console.log('PASS account and sync details agree on held and pending operations');
        await pages[0].evaluate(()=>{__gakutenAuth.saveAuth({mode:'admin'});});await pages[0].reload();await pages[0].waitForFunction(()=>window.app?.ui&&!document.getElementById('gk2-startup'));await until(()=>clean(pages[0]));
        const rosterSource=fs.readFileSync(path.join(site,'src/shared-roster-ui.js'),'utf8');
        const prepareRecovery=async fail=>pages[0].evaluate(({source,fail})=>{window.__reviewRosterSubmitCount ||= 0;const rows=app.store.state.data.students.filter(s=>s.campus==='虚构校区'&&s.grade==='2024级');const state={revision:200,epochs:{},user:{id:'admin',role:'admin'},classes:{c:{info:{id:'c',campus:'虚构校区',grade:'2024级',teachingClass:'虚构A班',teachingCategory:'gaokao'},students:Object.fromEntries(rows.map(s=>[s.id,{...s,gakutenId:s.id,name:s.id==='zero'?'虚构已保存姓名':s.name}]))}}};const original=window.gk2SharedRoster;window.gk2SharedRoster={...original,submit:async()=>{window.__reviewRosterSubmitCount++;return state;},project:(...args)=>{if(fail&&window.__reviewRosterSubmitCount>0)throw Error('虚构成绩系统第二步失败');return original.project(...args);}};window.gk2TeacherAccounts={validateSession:value=>value,sharedDirectoryAvailable:()=>true,directoryRequest:async()=>state};app.sync.isEnabled=()=>true;app.sync.pull=async()=>{app.store.state.syncMeta.lastPulledAt=Date.now()+Math.random();};app.sync.manualSync=async()=>{};app.store.hasPendingDelta=()=>false;app.store.state.syncMeta.lastError='';new Function('UI','Utils',source)(app.ui.constructor,{msg:(...args)=>{window.__reviewRosterMessages||=[];window.__reviewRosterMessages.push(args);}});return true;},{source:rosterSource,fail});
        await prepareRecovery(true);await pages[0].evaluate(()=>app.ui.submitSharedRosterBulkEdit(['zero'],{name:'虚构已保存姓名'},false));assert.equal(await pages[0].evaluate(()=>window.__reviewRosterSubmitCount),1,await pages[0].evaluate(()=>JSON.stringify(window.__reviewRosterMessages)));assert(await pages[0].evaluate(()=>!!app.store.state.sharedRosterRecovery));assert.match(await pages[0].evaluate(()=>JSON.stringify(window.__reviewRosterMessages)),/共享名单已保存/);
        await pages[0].reload();await pages[0].waitForFunction(()=>window.app?.ui&&!document.getElementById('gk2-startup'));assert(await pages[0].evaluate(()=>!!app.store.state.sharedRosterRecovery));await prepareRecovery(false);await pages[0].evaluate(()=>app.ui.retrySharedRosterCompletion());assert.equal(await pages[0].evaluate(()=>!!app.store.state.sharedRosterRecovery),false);assert.equal(await pages[0].evaluate(()=>window.__reviewRosterSubmitCount),0);assert.equal(await pages[0].evaluate(()=>app.store.state.data.students.find(s=>s.id==='zero').name),'虚构已保存姓名');console.log('PASS roster second-step failure survives actual reload; retry completes projection without resubmitting roster mutation');
        assert.deepEqual(errors,[]);console.log('PASS published HTML comparison loads new scope policy; ambiguous legacy tombstone blocked; no page errors');
    } finally {
        hold=false;for(const resolve of gates)resolve();await browser.close();await new Promise(r=>web.close(r));await new Promise(r=>api.close(r));db.close();
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
