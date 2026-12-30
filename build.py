"""Build the verified production baseline and its focused local feature updates."""
from pathlib import Path
import argparse
import hashlib
import re
import shutil
from release_review import core_fixes, comparison_fixes

ROOT = Path(__file__).resolve().parent


def teacher_tools(core, features):
    # Keep the immutable release bundles intact. Connect the tools to the existing
    # overview scope and the original guarded exam actions at build time.
    def once(text, old, new):
        if text.count(old) != 1:
            raise RuntimeError('Teacher tools anchor changed: ' + old[:80])
        return text.replace(old, new, 1)

    core = core.replace('考前预估总分', '教师目标分').replace('预估/目标分数', '教师目标分')
    core = core.replace('填写预估分。', '填写教师目标分。').replace('>目标分数<', '>教师目标分<')
    core = once(core, '</strong><span class="auto-calc-badge">共 ${students.length} 人',
                '</strong><span class="auto-calc-badge" tabindex="0" role="button" data-tt-state="全部">共 ${students.length} 人')
    core = once(core, '<span class="gk2-target-status-label">',
                '<span style="color:${statusColor};background:${bgColor}" class="gk2-target-status-label">')
    core = once(core, '${safeStudentName}${transferMark}</td>',
                '${safeStudentName}${transferMark}<small class="p-mobile">${safeStudentCampus} · ${safeStudentAdminClass}</small></td>')
    core = once(core, '<table class="gk2-entry-score-table" style="min-width:',
                '<table class="gk2-entry-score-table" style="--entry-width:calc(${250 + exam.types.reduce((sum,t)=>sum+(t.name.length>3?104:88),0)}px + var(--entry-extra,0px));min-width:')
    core = once(core, '<th><div class="gk2-entry-type-header">',
                '<th style="--detail-width:${t.name.length>3?104:88}px"><div class="gk2-entry-type-header">')
    core = once(core, '<td class="score-cell${countMode ?', '<td style="--detail-width:${t.name.length>3?104:88}px" class="score-cell${countMode ?')
    features = once(features, "boxBtn.className='gk2-link';boxBtn.textContent='箱线图';",
                    "boxBtn.className='gk2-link p-chart';boxBtn.textContent='切换为箱线图';")
    features = once(features, "boxBtn.textContent=box?'均分图':'箱线图';",
                    "boxBtn.textContent=box?'切换为均分图':'切换为箱线图';")
    features = features.replace("s.delta==null?'暂无可比历史':`${s.delta>0?", "s.delta==null?'暂无可比历史':Math.abs(s.delta)<.05?'与上次持平':`${s.delta>0?")
    core = once(core, '<span class="gk2-entry-type-heading">${Utils.escapeHTML(typeSummary)}</span><button class="secondary btn--tiny gk2-entry-type-quickfill"',
                '<span class="gk2-entry-type-heading" title="${Utils.escapeHTML(typeSummary)}"><span>${Utils.escapeHTML(t.name)}</span><small>${Utils.escapeHTML(typeSummary.slice(t.name.length+1))}</small></span><button title="${Utils.escapeHTML(t.name)} · 快速填充${quickFillLabel}" aria-label="${Utils.escapeHTML(t.name)} · 快速填充${quickFillLabel}" class="secondary btn--tiny gk2-entry-type-quickfill"')
    core = once(core, '})">快速填充${quickFillLabel}</button></div></th>',
                """})"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14M12 8v12m-5-5 5 5 5-5"/></svg></button></div>${countMode ? `<span class="gk2-count-labels"><span>${this._getExamEntryMode(exam) === 'wrong' ? '答错题数' : '答对题数'}</span><span>折算分</span></span>` : ''}</th>""")
    # The column heading supplies the score unit. Keep it in accessible labels.
    core = once(core, 'this._formatCountEntryScorePreview(previewScore)', 'Number(previewScore).toFixed(1)')
    core = once(core, 'output.textContent = this._formatCountEntryScorePreview(target);', 'output.textContent = Number(target).toFixed(1);')
    core = once(core, """                    const unit = document.createElement('span');
                    unit.className = 'gk2-count-score-unit';
                    unit.textContent = '分';
                    unit.setAttribute('aria-hidden', 'true');
                    fragment.appendChild(unit);""", '')
    # Clipboard row positions must match the roster, including blank scores.
    number = r'normalized.match(/[+-]?\d+(?:\.\d+)?/)'
    if core.count(number) != 3:
        raise RuntimeError('Single-cell, preview or confirmed score parsing changed')
    core = core.replace(number, r'normalized.match(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)/)')
    core = once(core, r"raw.split(/\r\n|\n|\r/).filter(r => r.length > 0)",
                r"raw.replace(/(?:\r\n|\n|\r)$/, '').split(/\r\n|\n|\r/)")
    core = once(core, "if (rows.length === 1 && maxCols === 1) {",
                """if (!rows.length) return;
                            if (!headerMap && rows.length === 1 && maxCols === 1) {""")
    core = once(core, "let targetCellIndex = startTd.cellIndex + c;",
                "let targetCellIndex = headerMap ? -9999 : startTd.cellIndex + c;")
    core = once(core, "const tci = startTd.cellIndex + c;",
                "const tci = headerMap ? -1 : startTd.cellIndex + c;")
    core = once(core, "if (pi.dataset.entryKind !== 'count' || !String(pi.value || '').trim()) return false;",
                "if (!pi.dataset.sid || Number(pi.dataset.targetCell) < 0 || pi.dataset.entryKind !== 'count' || !pi.value.trim() || isAbsentToken(pi.value)) return false;")
    core = once(core, "detailInputs.length > 0 && detailInputs.every(pi => pi.dataset.scoreAbsentToken === '1')",
                """exam.types.length && exam.types.every(type => detailInputs.some(pi =>
                                        pi.dataset.sid && pi.dataset.field === type.name && isAbsentToken(pi.value)))""")
    core = once(core, "this.toggleExamAbsent(statusDot.dataset.sid, statusDot.dataset.eid || eid, true);",
                "// Apply absences after scores because marking absent rebuilds the table.")
    core = once(core, """                                cleanup();
                            };

                            const onCancel""", """                                for (const index of absentRows) {
                                    const dot = allRows[index].querySelector('.score-status-dot');
                                    this.toggleExamAbsent(dot.dataset.sid, eid, true);
                                }
                                cleanup();
                            };

                            const onCancel""")
    core = once(core, "previewBody.addEventListener('input', (ev) => {", "const onPreviewInput = (ev) => {")
    # A preview cell keeps its own edit history when its destination changes.
    preview_key = '${pi.dataset.targetRow}-${pi.dataset.targetCell}-${pi.dataset.eid}'
    if core.count(preview_key) != 2:
        raise RuntimeError('Paste preview undo keys changed')
    core = core.replace(preview_key, '${pi.dataset.targetRow}-${pi.closest("td").cellIndex}')
    core = once(core, """                            });

                            // undo last change""", """                            };
                            previewBody.addEventListener('input', onPreviewInput);

                            // undo last change""")
    core = once(core, "undoBtn.removeEventListener('click', undoLast);",
                "undoBtn.removeEventListener('click', undoLast); previewBody.removeEventListener('input', onPreviewInput);")
    # Filtered-out rows must never receive pasted values or bulk edits.
    for name in ('allRows', 'rows'):
        core = once(core, f"const {name} = Array.from(tbody.querySelectorAll('tr'));",
                    f"const {name} = Array.from(tbody.querySelectorAll('tr:not(.tt-hide)'));")
    core = core.replace("wrapper.querySelectorAll('tr[data-gk2-entry-student]')",
                        "wrapper.querySelectorAll('tr[data-gk2-entry-student]:not(.tt-hide)')")
    core = once(core, "if (String(input.value || '').trim() !== '') return;",
                """if (input.closest('tr.tt-hide') || String(input.value || '').trim() !== '') return;
                        // A score without an exact whole-question equivalent has a blank count input.
                        if (isCount && this.store.getScore(input.dataset.sid, eid)?.details?.[field] != null) return;""")
    # Only the edited section is confirmed. Teacher targets are independent.
    for anchor in ('this._syncCorrectCountFromScore(r,exam?.types?.find(t=>t.name===tn));',
                   'r.details[tn] = Math.round((score + Number.EPSILON) * 100) / 100;\n                    }'):
        core = once(core, anchor, anchor + """
                    if (r.isEstimated) window.gk2Import.confirmDetails(r, [tn]);""")
    core = once(core, 'rec.total = 0;', "rec.total = 0; rec._totalMode = 'details-v1'; rec._fieldTs.__total = Date.now();")
    core = once(core, 'rec.examAbsent = isAbsent;', '''rec.examAbsent = isAbsent;
                        if (isAbsent && rec.isEstimated) { rec.isEstimated = false; delete rec.estimatedFields; }''')
    # Keep the flag independent from unrelated edits in the local delta and merge.
    stamp = "['examAbsent','__examAbsent']"
    if core.count(stamp) != 2:
        raise RuntimeError('Score version fields changed')
    core = core.replace(stamp, stamp + ",['isEstimated','__isEstimated'],['estimatedFields','__estimatedFields']")
    features = once(features, 'rec.estimatedTotal=0;rec.examAbsent=false;rec.isEstimated=false;',
                    "rec.estimatedTotal=0;rec.examAbsent=false;rec.isEstimated=false;delete rec.estimatedFields;rec._totalMode='details-v1';")
    core = once(core, '为【${field}】所有空单元格填充', '为【${field}】当前显示的空单元格填充')
    core = once(core, 'studentForExam(s,exam){return !!exam&&Utils.canReadStudent(s,exam);},',
                'classAtExam:Utils.getClassForExam, studentForExam(s,exam){return !!exam&&Utils.canReadStudent(s,exam);},')
    features = once(features, 'class="gk2-entry-status-chip ${modifier}"',
                    'class="gk2-entry-status-chip ${modifier}" role="button" tabindex="0" data-tt-state="${state}" aria-pressed="${group.dataset.ttFilter===state}"')
    features = once(features, 'window.gk2EntryAbsences?.reveal(row);',
                    'gk2TeacherTools.revealSearchMatch(row);window.gk2EntryAbsences?.reveal(row);')
    features = once(features, 'G.drill(x.title,x.rows,exam,x.text);',
                    'if(jlptRule||x.title.includes("班级表现")) G.drill(x.title,x.rows,exam,x.text);else gk2TeacherTools.insight(x,exam);')
    features = once(features, 'const groups={};valid.forEach',
                    'queueMicrotask(()=>gk2TeacherTools.dashboard(history,eligible));const groups={};valid.forEach')
    features = once(features, 'G.entryProgress=function(){', 'G.entryProgress=function(){window.gk2TeacherTools?.sync();')
    features = once(features, 'G.page=page;document.body.dataset.gk2Page=page;',
                    'G.page=page;document.body.dataset.gk2Page=page;queueMicrotask(()=>gk2TeacherTools.sync());')
    start = features.index(",remove=makeEntryIconAction('gk2-entry-delete-exam'")
    end = features.index('group.append(create,remove,search);', start) + len('group.append(create,remove,search);')
    features = features[:start] + ";group.append(create,search);" + features[end:]
    features = once(features, "$('#gk2-entry-delete-exam').disabled=!selected;", "")
    features = once(features, "$('#gk2-entry-quick-actions')?.append(more.root);",
                    "$('#tt-menu').after(more.root);")
    features = once(features, 'more.body.append(format);', """more.body.append(format);
    more.body.append(button('清空指定班级成绩…',()=>gk2TeacherTools.action('clear')),button('删除本场考试…',()=>ui.deleteExam(gk2.entryExamId)));""")
    features = once(features, 'assistantActions.append(scope,assistantToggle);',
                    """assistantActions.append(scope,assistantToggle);
  gk2TeacherTools.mount(menu('教学工具'),assistantToggle);""")
    features += '\n;' + (ROOT / 'src/teacher-tools.js').read_text()
    return core, features


def add_disclosure_core(core):
    anchor = '            return { Store, Sync, UI };'
    old = "const isOpen = panel.style.display !== 'none';\n                    panel.style.display = isOpen ? 'none' : 'flex';"
    if core.count(anchor) != 1 or core.count(old) != 1:
        raise RuntimeError('Production disclosure core anchor changed')
    core = core.replace(anchor, (ROOT / 'src/disclosure-motion.js').read_text() + '\n' + anchor, 1)
    return core.replace(old, "const isOpen = window.gk2Disclosure.isOpen(panel);\n                    window.gk2Disclosure.set(panel, !isOpen, { display: 'flex' });", 1)


def add_disclosure_features(features):
    replacements = [
        ("String(d.open)));bindHoverExpand(d,d,()=>{d.open=true;},()=>{d.open=false;});s.addEventListener('click',event=>{if(d.open&&event.detail>0&&d.matches(':hover'))event.preventDefault();});",
         "String(window.gk2Disclosure.menuOpen(d))));bindHoverExpand(d,d,()=>window.gk2Disclosure.setMenu(d,true),()=>window.gk2Disclosure.setMenu(d,false));s.addEventListener('click',event=>{event.preventDefault();const open=window.gk2Disclosure.menuOpen(d);if(open&&event.detail>0&&d.matches(':hover'))return;window.gk2Disclosure.setMenu(d,!open);});", 1),
        ("b.closest('details').open=false;", "window.gk2Disclosure.setMenu(b.closest('details'),false);", 1),
        ("open.forEach(m=>m.open=false)", "open.forEach(m=>window.gk2Disclosure.setMenu(m,false))", 1),
        ("quickFillSettings.hidden=!quickFillSettings.hidden;quickFillSettingsToggle.setAttribute('aria-expanded',String(!quickFillSettings.hidden));",
         "const open=!window.gk2Disclosure.isOpen(quickFillSettings);window.gk2Disclosure.set(quickFillSettings,open);quickFillSettingsToggle.setAttribute('aria-expanded',String(open));", 1),
        ("quickFillSettings.hidden=true;quickFillSettingsToggle.setAttribute('aria-expanded','false');",
         "window.gk2Disclosure.set(quickFillSettings,false,{immediate:true});quickFillSettingsToggle.setAttribute('aria-expanded','false');", 1),
        ("$('#compare-advanced-panel').style.display!=='none'", "window.gk2Disclosure.isOpen($('#compare-advanced-panel'))", 3),
        ("const selector = '#view-students details.tree-level, #view-exams details.gk2-entry-class-group';",
         "const selector = '#view-students details.tree-level, #view-exams details.gk2-entry-class-group, details.gk2-chart-data, .gk2-drill details';", 1),
        ("const disclosureEasing = 'cubic-bezier(.3, .05, .7, .95)';", "const disclosureEasing = 'cubic-bezier(.22, 1, .36, 1)';", 1),
        ("const duration = Math.round(baseDuration / 1.3 / 1.3);", "const duration = Math.round(baseDuration);", 1),
        ("function suspended() { return document.hidden; }", "function suspended() { return document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches; }", 1),
    ]
    for old, new, expected in replacements:
        if features.count(old) != expected:
            raise RuntimeError('Production disclosure feature anchor changed: ' + old[:80])
        features = features.replace(old, new)
    return features


def add_jlpt_analysis_export(core):
    start = core.index('                exportDetailTableExcel() {')
    end = core.index('                _setAnalysisTableFillMode(', start)
    export = core[start:end]
    replacements = [
        (
            'const exam = this.analysisCache.exam;',
            '''const exam = this.analysisCache.exam;
                    const jlptRule = window.gk2JLPT.ruleForExam(exam);
                    const jlptLabel = jlptRule?.kind === 'jlpt-official' ? '官方合格' : '模拟参考达线';''',
        ),
        (
            '<table class="score-table">`;',
            '''${jlptRule ? `<p class="meta">JLPT ${esc(jlptRule.level)} ${jlptLabel}须满足总分 ≥ ${jlptRule.passTotal}，且各成绩项均达基准。</p>` : ''}
                    <table class="score-table">`;''',
        ),
        (
            '// 填充学生行数据（并应用颜色判据）',
            '''let jlptPassCount = 0;
                    // 填充学生行数据（并应用颜色判据）''',
        ),
        (
            "if (d.total >= excLine) { status = '优秀'; statusClass = 'status-excellent'; }",
            '''if (jlptRule) {
                            const result = window.gk2JLPT.evaluate(this.store.getScore(d.id, exam.id) || d, exam);
                            status = result.status;
                            statusClass = result.passed ? 'status-pass' : result.complete ? 'status-risk' : 'muted';
                            if (result.passed) jlptPassCount++;
                        } else if (d.total >= excLine) { status = '优秀'; statusClass = 'status-excellent'; }''',
        ),
        (
            'const overallStatus = targetDiffAvgNum === null',
            'const overallStatus = jlptRule ? `${jlptPassCount}/${pool.length} 人${jlptLabel}` : targetDiffAvgNum === null',
        ),
        (
            "const overallStatusClass = targetDiffAvgNum === null",
            "const overallStatusClass = jlptRule ? '' : targetDiffAvgNum === null",
        ),
    ]
    for old, new in replacements:
        if export.count(old) != 1:
            raise RuntimeError('JLPT analysis export anchor changed: ' + old[:70])
        export = export.replace(old, new)
    return core[:start] + export + core[end:]


def build(destination):
    html = (ROOT / 'src/release/Gakuten-2.0.base.html').read_text()
    generated = {}
    environment_path = re.search(r'assets/app/environment\.bf17fc814be52ccf\.js', html)[0]
    environment = (ROOT / environment_path).read_text()
    environment = environment.replace(",prefix='gk2_live_v1:';", ''';
 const testMode = new URLSearchParams(location.search).get('mode') === 'test';
 const prefix = testMode ? 'gk2_release_test_v1:' : 'gk2_live_v1:';
 window.gk2ReleaseTest = testMode;
 if (!testMode && (location.hostname === 'chengji.nekosensei.cn' || location.protocol === 'file:')) {
  try {
   const identity = JSON.parse(nativeLocal.getItem(prefix+'gakuten_auth') || 'null');
   if (identity?.sharedDirectory && identity.teacherId) window.gk2TeacherWorkspaceId = identity.teacherId;
  } catch {}
  window.gk2SharedTeacherGradesReady = true;
 }''', 1)
    environment = environment.replace("window.gk2LegacySeed=nativeLocal.getItem", "window.gk2LegacySeed=testMode || window.gk2TeacherWorkspaceId ? null : nativeLocal.getItem", 1)
    environment = environment.replace(' function scoped(storage)', (ROOT / 'src/teacher-preference-storage.js').read_text() + '\n function scoped(storage)',1)
    environment = environment.replace('storage.getItem(prefix+k),setItem:(k,v)=>storage.setItem(prefix+k,String(v))',
                                      'storage.getItem(preferenceKey(storage,k)),setItem:(k,v)=>writePreference(storage,k,v)',1)
    environment = environment.replace('getItem:k=>storage.getItem(preferenceKey(storage,k))', "getItem:k=>testMode && k==='gakuten_cloud_sync_disabled' ? '1' : storage.getItem(preferenceKey(storage,k))", 1)
    environment = environment.replace('window.fetch=async(input,options={})=>{', "window.fetch=async(input,options={})=>{\n  if(testMode) throw new DOMException('测试模式仅使用本机数据', 'SecurityError');", 1)
    environment = environment.replace(
        "const url=new URL(typeof input==='string'?input:input.url),method=String(options.method||input?.method||'GET').toUpperCase();",
        r'''const url=new URL(typeof input==='string'?input:input.url,location.href),method=String(options.method||input?.method||'GET').toUpperCase();
  const query=url.searchParams;
  const templateKind=query.get('kind'), templateCampus=query.get('campus');
  const scopedTemplate = !url.username && !url.password && ['GET','POST'].includes(method) &&
      ['gaokao','study-abroad'].includes(query.get('category')) && (
        templateKind==='system' && query.size===2 ||
        templateKind==='campus' && query.size===3 && templateCampus?.trim() && templateCampus.length<=80
      );
  if (location.protocol==='file:' && url.origin==='https://gakupo.nekosensei.cn' &&
      !url.username && !url.password && !url.hash &&
      (!url.search || url.search==='?scope=gakuten-roster' && /^\/api\/(session|roster|roster-import)$/.test(url.pathname) ||
       ['?scope=gakuten-class-edit','?scope=study-evidence','?scope=study-forecast'].includes(url.search) && url.pathname==='/api/roster' && method==='POST' ||
       scopedTemplate && url.pathname==='/api/gakuten-templates') &&
      (/^\/api\/(roster|roster-import|teachers|gakuten-templates|gakuten-preferences)$/.test(url.pathname) && ['GET','POST'].includes(method) ||
       url.pathname==='/api/session' && ['POST','DELETE'].includes(method))) {
    return nativeFetch(input,{...options,redirect:'error',credentials:'omit'});
  }
  const teacherGrades = url.pathname==='/gakuten-teacher-grades' && !url.hash && (
      !url.search && ['GET','POST'].includes(method) || url.search==='?mode=comparison' && method==='GET');
  if (location.protocol==='file:' && url.origin==='https://chengji.nekosensei.cn' &&
      !url.username && !url.password && teacherGrades) return nativeFetch(input,{...options,redirect:'error',credentials:'omit'});
  if (url.origin===location.origin && location.hostname==='chengji.nekosensei.cn' && teacherGrades)
    return nativeFetch(input,{...options,redirect:'error',credentials:'same-origin'});
  if (url.origin===location.origin && location.hostname==='chengji.nekosensei.cn' && !url.hash &&
      (!url.search || url.search==='?scope=gakuten-roster' && /^\/gakupo-directory\/(session|roster|roster-import)$/.test(url.pathname) ||
       ['?scope=gakuten-class-edit','?scope=study-evidence','?scope=study-forecast'].includes(url.search) && url.pathname==='/gakupo-directory/roster' && method==='POST' ||
       scopedTemplate && url.pathname==='/gakupo-directory/gakuten-templates') && (
      /^\/gakupo-directory\/(session|roster|roster-import|teachers|gakuten-templates|gakuten-preferences)$/.test(url.pathname) &&
          (['GET','POST'].includes(method) || method==='DELETE' && url.pathname.endsWith('/session'))
  )) return nativeFetch(input,{...options,redirect:'error',credentials:'same-origin'});''',1)
    environment = environment.replace("  if (url.origin===location.origin", '''  if (url.origin==='https://chengji.nekosensei.cn' && url.pathname==='/gakuten-admin-grades' &&
      (location.protocol==='file:' || url.origin===location.origin) && ['GET','POST'].includes(method)) {
    return nativeFetch(input,{...options,redirect:'error',credentials:location.protocol==='file:'?'omit':'same-origin'});
  }
  if (url.origin===location.origin''',1)
    environment = environment.replace("isolated:false,mode:'original-cloud'", "isolated:testMode,mode:testMode?'release-test':'original-cloud'", 1)
    environment = environment.replace("if(v.startsWith('demo-'))", "if(!window.gk2ReleaseTest && v.startsWith('demo-'))", 1)
    environment += '\nif (window.gk2ReleaseTest) {\n' + (ROOT / 'src/demo.js').read_text() + '\n}\n'

    environment += "\nif (window.gk2TeacherWorkspaceId && window.gk2Migration) window.gk2Migration.key += ':' + window.gk2TeacherWorkspaceId;\n"

    foundation_path = re.search(r'assets/app/foundation\.[a-f0-9]+\.js', html)[0]
    foundation = (ROOT / foundation_path).read_text()
    foundation = foundation.replace("btn.classList.toggle('is-loading', loading);\n                    btn.disabled = loading;",
                                    "btn.classList.remove('is-loading');\n                    btn.disabled = false;", 1)
    foundation = foundation.replace("if (text) text.textContent = ready ?", "if (text) text.textContent = true ?", 1)
    foundation = foundation.replace('return parsed;', 'return window.gk2TeacherAccounts ? window.gk2TeacherAccounts.validateSession(parsed) : parsed;', 1)
    foundation = foundation.replace("if (!window.pinyinPro && !await window.__gakutenLoadPinyin())", "if (false)", 1)
    foundation = foundation.replace("const auth = resolveAuthByPassword(input ? input.value : '');", """let auth;
                if (!input?.value.trim()) { setErrorVisible(true, '请输入教师 ID 或管理员密码。'); return false; }
                try {
                    auth = await window.gk2TeacherAccounts.signIn(input.value);
                } catch (error) {
                    setErrorVisible(true, error.message);
                    return false;
                }""", 1)
    foundation = foundation.replace("setErrorVisible(true, '账号或密码错误（请注意大小写）');", "setErrorVisible(true, '教师 ID 或管理员密码不正确。');", 1)
    auth_start = foundation.index('            const buildAuthCandidates =')
    auth_end = foundation.index('            const setErrorVisible =', auth_start)
    foundation = foundation[:auth_start] + foundation[auth_end:]
    foundation = foundation.replace('clearAuth, resolveAuthByPassword,', 'clearAuth,', 1)
    foundation = re.sub(r"                if \(false\) \{.*?\n                \}\n", '', foundation, count=1, flags=re.S)
    foundation = foundation.replace('const doLogout = () => {', "const doLogout = async () => {\n                    await window.gk2TeacherAccounts?.disconnectDirectory().catch(() => {});\n                    if (window.gk2ReleaseTest) sessionStorage.setItem('gk2_logged_out', '1');", 1)
    foundation = foundation.replace(
        '            window.__gakutenLogin = login;',
        '''            document.addEventListener('DOMContentLoaded', async () => {
                try {
                    const identity = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
                    if (identity?.mode === 'admin' && identity.cloudAdmin && window.gk2TeacherAccounts.sharedDirectoryAvailable()) {
                        if (!await window.gk2TeacherAccounts.restoreAdminSession() &&
                            localStorage.getItem(AUTH_KEY) === JSON.stringify(identity)) {
                            clearAuth();
                            applyAuthToUI();
                        }
                        return;
                    }
                    if (!identity?.sharedDirectory) return;
                    const auth = await window.gk2TeacherAccounts.restoreSharedSession(identity);
                    const stored = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
                    if (!stored?.sharedDirectory || stored.teacherId !== identity.teacherId) return;
                    if (auth) saveAuth(auth);
                    else {
                        clearAuth();
                        location.reload();
                        return;
                    }
                    applyAuthToUI();
                    window.app?.ui?.refresh?.();
                    window.gk2SynchronizeTeacherGrades?.();
                } catch (error) {
                    setErrorVisible(true, '暂时无法连接云端教师账号，请重试。');
                }
            });
            window.__gakutenLogin = login;''', 1)
    foundation = foundation.replace("                saveAuth(auth);\n                setErrorVisible(false);",
                                    "                saveAuth(auth);\n                if (auth.sharedDirectory) { location.reload(); return true; }\n                setErrorVisible(false);",1)
    foundation += '\n' + (ROOT / 'src/release-teachers.js').read_text()

    core_path = re.search(r'assets/app/core\.[a-f0-9]+\.js', html)[0]
    core = (ROOT / core_path).read_text()
    core = add_jlpt_analysis_export(core)
    start = core.index('                _buildScoreExportFilename(')
    end = core.index('                _setAnalysisTableFillMode(', start)
    export = core[start:end].replace("}.xls`", "}.xlsx`")
    for method, source, title in [('exportClassScoreListExcel', 'html', '成绩速报'),
                                  ('exportDetailTableExcel', 'htmlStr', '成绩分析表')]:
        export = export.replace(f' {method}() {{', f' async {method}() {{')
        old = f"const blob = new Blob([{source}], {{ type: 'application/vnd.ms-excel' }});"
        if export.count(old) != 1:
            raise RuntimeError('Score workbook anchor changed: ' + method)
        name = re.search(r"\.download = (this\._buildScoreExportFilename\('" + title + r"'.*?\));", export)[1]
        export = export.replace(name, 'filename')
        export = export.replace(old, f"""const filename = {name};
                    if (!await window.gk2Dependencies.ensure('xlsx')) return;
                    const blob = buildScoreWorkbook({source}, '{title}');""")
    export = export.replace('this.exportDetailTableExcel();', 'return this.exportDetailTableExcel();')
    export = export.replace('// 6. 通过 Blob 将 HTML 推送下载为 .xls 文件', '// 6. 导出 XLSX 工作簿')
    core = core[:start] + export + core[end:] + '\n' + (ROOT / 'src/score-workbook.js').read_text()
    local_write_start = core.index(' Store.prototype.writeLocalState=function(){')
    local_write_end = core.index(' // hasUnsavedChanges also spans', local_write_start)
    core = core[:local_write_start] + (ROOT / 'src/cross-tab-save.js').read_text() + core[local_write_end:]
    environment = environment.replace(
        'M.encode({...slot,state:slot.previous,previous:slot.state})',
        'M.encode({...slot,generation:crypto.randomUUID(),state:slot.previous,previous:slot.state})', 1)
    environment = environment.replace(
        'M.encode({...slot,state,previous:clone(slot.state)})',
        'M.encode({...slot,generation:crypto.randomUUID(),state,previous:clone(slot.state)})', 1)
    environment = environment.replace(
        "window.alert?.('副本已被其他页面修改，本页不能继续保存。请先返回迁移入口，再重新进入。');throw Error('副本已被其他页面修改，请先重新加载');",
        "throw Error('本机保存冲突：本页录入仍保留，请先导出备份，再重新加载。');", 1)
    core = core.replace(
        "s.stagePendingDeltaFromCurrent();s.writeLocalState();d=s.consumePendingDelta();",
        "await s.withLocalWriteLock(()=>{s.stagePendingDeltaFromCurrent();s.writeLocalState();d=s.consumePendingDelta();if(!d)return;", 1)
    core = core.replace(
        "this.setDot('unsaved','正在同步；修改已保存在本机');",
        "this.setDot('unsaved','正在同步；修改已保存在本机');});if(!d)return;", 1)
    core = core.replace(
        "s.stagePendingDeltaFromCurrent();this.merge(merged);s.state.syncMeta.lastCloudTs",
        "await s.withLocalWriteLock(()=>{s.stagePendingDeltaFromCurrent();this.merge(merged);s.state.syncMeta.lastCloudTs", 1)
    core = core.replace("s._syncInFlight=null;s.writeLocalState();success=true;",
                        "s._syncInFlight=null;s.writeLocalState();});success=true;", 1)
    core = core.replace(
        "s.stagePendingDeltaFromCurrent();s.writeLocalState();const remote=await this.fetchCloud();",
        "await s.withLocalWriteLock(()=>s.writeLocalState());const remote=await this.fetchCloud();", 1)
    core = core.replace(
        "s.stagePendingDeltaFromCurrent();changed=this.merge(remote);",
        "await s.withLocalWriteLock(()=>{s.stagePendingDeltaFromCurrent();changed=this.merge(remote);", 1)
    core = core.replace(
        "s.state.syncMeta.lastError='';s.writeLocalState();\n   const ui",
        "s.state.syncMeta.lastError='';s.writeLocalState();});\n   const ui", 1)
    core = core.replace(
        "let d=null,success=false;this.isPushing=true;",
        "let d=null,success=false,errorStage='read';this.isPushing=true;", 1)
    core = core.replace("const remote=await this.fetchCloud();checkIdentity();",
                        "errorStage='read';const remote=await this.fetchCloud();checkIdentity();", 1)
    core = core.replace(
        "s._syncInFlight=null;s.state.syncMeta.lastError=e.message||'同步失败';try{s.writeLocalState();}catch(saveError){s._syncLocalError=saveError.message;s.state.syncMeta.lastError=saveError.message;}",
        "s._syncInFlight=null;if(!e.gk2LocalSave){s.state.syncMeta.lastError=e.message||'同步失败';this._cloudErrorStage=errorStage;}try{await s.withLocalWriteLock(()=>s.writeLocalState());}catch(saveError){s._syncLocalError=saveError.message;}", 1)
    core = core.replace("s.state.syncMeta.lastError=e.message||'读取失败';this.setDot('error',s.state.syncMeta.lastError);",
                        "if(!e.gk2LocalSave){s.state.syncMeta.lastError=e.message||'读取失败';this._cloudErrorStage='read';}this.setDot('error',s._syncLocalError||s.state.syncMeta.lastError);", 1)

    core = core.replace("this.KEY = 'gakuten_data_v1';",
                        "this.KEY = window.gk2TeacherWorkspaceId ? 'gakuten_teacher_data:'+window.gk2TeacherWorkspaceId : 'gakuten_data_v1';",1)
    core = core.replace("try { return localStorage.getItem(this.disabledKey) !== '1'; }", "try { return !window.gk2TeacherWorkspaceId && (!window.gk2TeacherAccounts?.sharedDirectoryAvailable() || window.__gakutenAuth?.getAuth()?.cloudAdmin) && !window.__gakutenAuth?.getAuth()?.teacherId && localStorage.getItem(this.disabledKey) !== '1'; }", 1)
    core = core.replace("try{return localStorage.getItem(this.disabledKey)!=='1';}",
                        "try{return !window.gk2TeacherWorkspaceId && (!window.gk2TeacherAccounts?.sharedDirectoryAvailable() || window.__gakutenAuth?.getAuth()?.cloudAdmin) && !window.__gakutenAuth?.getAuth()?.teacherId && localStorage.getItem(this.disabledKey)!=='1';}",1)
    core = core.replace('if (barEl) barEl.style.width = `${pct.toFixed(1)}%`;', "if (barEl) { barEl.style.width = `${pct.toFixed(1)}%`; barEl.dataset.level = pct > 90 ? 'high' : pct >= 70 ? 'warning' : 'normal'; }", 1)
    core = core.replace("() => {\n                            this._archiveRosterStudents([id]);",
                        "async () => {\n                            if (await this._archiveRosterStudents([id]) === false) return;")
    core = core.replace("() => {\n                            this._archiveRosterStudents(ids);",
                        "async () => {\n                            if (await this._archiveRosterStudents(ids) === false) return;")
    for anchor, original in (
        ("UI.prototype.delStu=function(id){", "deleteStudent.call(this,id)"),
        ("UI.prototype.bulkDeleteStudents=function(...args){", "bulkDelete.apply(this,args)"),
    ):
        if core.count(anchor) != 1:
            raise RuntimeError('Teacher roster removal guard changed: ' + anchor)
        core = core.replace(anchor, anchor + "\n  if(P.auth()?.sharedDirectory)return " + original + ";", 1)
    for field in ('campus', 'grade', 'teachingClass'):
        field_anchor = f"""onchange="window.app.ui.updStu('${{s.id}}','{field}',this.value)""" + '"'
        if core.count(field_anchor) != 1:
            raise RuntimeError('Teacher roster scope field changed: ' + field)
        hint = '请点击编辑修改日语班' if field == 'teachingClass' else '校区和年级由管理员维护'
        core = core.replace(field_anchor,
                            "${sharedScopes ? 'readonly title=\"" + hint + "\"' : ''} " + field_anchor, 1)
    bulk_start = core.index("                openBulkEditStudents()")
    bulk_end = core.index("                editStudentGroup(kind, oldValue, campus",bulk_start)
    bulk = core[bulk_start:bulk_end]
    bulk = bulk.replace("addEventListener('click', () => {\n                        const changes",
                        "addEventListener('click', async () => {\n                        const changes",1)
    bulk = bulk.replace("                        this.store.pushSnapshot();",'''                        const shared = this.submitSharedRosterBulkEdit?.(ids,changes,tagChange);
                        if (shared) {
                            if (await shared) close();
                            return;
                        }
                        this.store.pushSnapshot();''',1)
    bulk_guard = "if(this.store.state.data.students.filter(st=>ids.includes(st.id)).some"
    if bulk.count(bulk_guard) != 1:
        raise RuntimeError('Teacher roster bulk edit guard changed')
    bulk = bulk.replace(bulk_guard,
                        "if(!this._getAuth()?.sharedDirectory && this.store.state.data.students.filter(st=>ids.includes(st.id)).some", 1)
    bulk = bulk.replace("['adminClass', '原行政班', 'dl-aclass']\n                    ];",
                        "['adminClass', '原行政班', 'dl-aclass']\n                    ].filter(([field])=>!this._getAuth()?.sharedDirectory || field==='adminClass');", 1)
    core = core[:bulk_start] + bulk + core[bulk_end:]
    group_start = core.index("                editStudentGroup(kind, oldValue, campus")
    group_end = core.index("                bulkDeleteStudents()", group_start)
    group = core[group_start:group_end]
    group = group.replace("addEventListener('click', () => {\n                        const nextValue",
                          "addEventListener('click', async () => {\n                        const nextValue", 1)
    group = group.replace("                        const duplicate = students.some", '''                        const shared = this.submitSharedGroupRename?.(kind,oldValue,nextValue,campus,grade);
                        if (shared) {
                            if (await shared) close();
                            return;
                        }
                        const duplicate = students.some''', 1)
    if group.count('                        if (nextValue === oldValue) return close();') != 1:
        raise RuntimeError('Teaching category save anchor changed')
    group = group.replace('                        if (nextValue === oldValue) return close();', '''                        const categorySave = this.submitTeachingCategory?.(dialog,campus,grade,oldValue,nextValue);
                        if (categorySave) {
                            if (await categorySave) close();
                            return;
                        }
                        if (nextValue === oldValue) return close();''',1)
    group = group.replace('                    const affected = students.filter(matches);', '''                    const cloudRoom = this.canEditEmptyRosterClass?.(kind,campus,grade,oldValue);
                    const affected = students.filter(student => matches(student) && (!cloudRoom || student.rosterMembership?.archivedAt == null));''',1)
    group = group.replace('if (!affected.length) return', 'if (!affected.length && !cloudRoom) return',1)
    group = group.replace('将同时更新该分组中的 ${affected.length} 名学生。',
                          "${cloudRoom && !affected.length ? '该班暂无学生。' : `将同时更新该分组中的 ${affected.length} 名学生。`}",1)
    group = group.replace('分组改名会同步更新对应的学生归属与相关考试范围；班级历史中的已结束记录会保留。',
                          "${cloudRoom && !affected.length ? '班级名称将同步到共享名单。' : '分组改名会同步更新对应的学生归属与相关考试范围；班级历史中的已结束记录会保留。'}",1)
    group = group.replace('                    dialog.showModal();', '''                    dialog.showModal();
                    this.addTeachingCategoryField?.(dialog,kind,campus,grade,oldValue);''',1)
    core = core[:group_start] + group + core[group_end:]
    import_anchor = "                        if (this._rosterImporting) return;"
    if core.count(import_anchor) != 1:
        raise RuntimeError('Shared roster import anchor changed')
    core = core.replace(import_anchor, '''                        const sharedImport = this.submitSharedRosterImport?.(dataRows.map(row=>({
                            name:val(row,'name'),campus:val(row,'campus'),grade:val(row,'grade'),
                            teachingClass:val(row,'teachingClass') || '未分日语班',adminClass:val(row,'adminClass') || '-'
                        })));
                        if (sharedImport) {
                            if (await sharedImport) { cleanup(); dialog.close(); }
                            return;
                        }
                        if (this._rosterImporting) return;''', 1)
    core = core.replace(
        "const dataRows = rows.slice(1).filter(row => row.some(cell => String(cell || '').trim() !== ''));\n                            this.showStudentImportPreview(headers, dataRows, e.target);",
        """const numberedRows = rows.slice(1).map((row,index)=>({row,number:index+2}))
                                .filter(({row})=>row.some(cell=>String(cell ?? '').trim() !== ''));
                            this.showStudentImportPreview(headers,numberedRows.map(item=>item.row),e.target,numberedRows.map(item=>item.number));""",
        1)
    core = core.replace("                        focus.tClasses = [auth.classId];", "                        if (!auth.sharedDirectory) focus.tClasses = [auth.classId];", 1)
    filters_start = core.index('                initGlobalFilters()')
    filters_end = core.index('                applyAuthAccessControl(', filters_start)
    filters = core[filters_start:filters_end]
    filters = filters.replace('const focus = this.store.state.globalFocus;', '''const rosterFocus = this.getTeacherRosterFocus?.();
                    const focus = rosterFocus || this.store.state.globalFocus;''',1)
    filters = filters.replace('const students = this.store.state.data.students;', '''const currentRoster = this.cur === 'students' && this.currentRosterStudents;
                    const students = currentRoster ? this.currentRosterStudents() : this.store.state.data.students;''',1)
    filters = filters.replace("                    if (auth && auth.mode === 'teacher') {", """                    const rosterClasses = rosterFocus ? window.gk2TeacherAccounts.classInfo(auth) :
                        currentRoster ? this.sharedAdminRoster?.classes || [] : [];
                    if (auth && auth.mode === 'teacher' && !rosterFocus) {""",1)
    filters = filters.replace('students.map(s => s.campus)', '[...students, ...rosterClasses].map(s => s.campus)',1)
    filters = filters.replace("&& focus.campuses.length === 0", "&& !rosterFocus && focus.campuses.length === 0",1)
    filters = filters.replace('const availableGrades = [...new Set(poolGrd.map(s => s.grade)',
                              'const availableGrades = [...new Set([...poolGrd, ...rosterClasses.filter(room => !selectedCampuses.length || selectedCampuses.includes(room.campus))].map(s => s.grade)',1)
    filters = filters.replace("const availableClassesBase = [...new Set(poolPha.map(s => s.teachingClass)", """const availableClassesBase = [...new Set([...poolPha, ...rosterClasses.filter(room =>
                        (!selectedCampuses.length || selectedCampuses.includes(room.campus)) &&
                        (!selectedGrades.length || selectedGrades.includes(room.grade)))].map(s => s.teachingClass)""",1)
    filters = filters.replace('const preservedClasses = (focus.tClasses || []).filter(Boolean);',
                              'const preservedClasses = currentRoster ? [] : (focus.tClasses || []).filter(Boolean);',1)
    filters = filters.replace("if (auth && auth.mode === 'teacher' && auth.classId) preservedClasses.push(auth.classId);",
                              "if (!currentRoster && auth && auth.mode === 'teacher' && auth.classId) preservedClasses.push(auth.classId);",1)
    filters = filters.replace('focus.tClasses = (focus.tClasses || []).filter(Boolean);',
                              'focus.tClasses = (focus.tClasses || []).filter(name => name && (!currentRoster || availableClasses.includes(name)));',1)
    filters = filters.replace('                    try { this.store.silentSave(); } catch(e) {}',
                              '                    if (!rosterFocus) try { this.store.silentSave(); } catch(e) {}',1)
    core = core[:filters_start] + filters + core[filters_end:]
    core = core.replace("if (storedValues && storedValues.length > 0) {",
                        "if (storedValues && (storedValues.length > 0 || isSidebar && this.cur==='students' && this.currentRosterStudents)) {",1)
    core = core.replace('JSON.stringify(currentOptions) !== JSON.stringify(optionsValues) || singleSelectChanged;',
                        'JSON.stringify(currentOptions) !== JSON.stringify(optionsValues) || singleSelectChanged || panel.dataset.filterCallback !== callbackStr;',1)
    core = core.replace('panel.dataset.singleSelect = String(!!singleSelect);',
                        'panel.dataset.singleSelect = String(!!singleSelect);\n                        panel.dataset.filterCallback = callbackStr;',1)
    core = core.replace('const focus = { ...(this.store.state.globalFocus || {}), ...partial };',
                        'const rosterFocus = this.getTeacherRosterFocus?.();\n                    const focus = { ...(rosterFocus || this.store.state.globalFocus || {}), ...partial };',1)
    core = core.replace('return (this.store.state.data.students || []).filter(s => {\n                        if (focus.campuses',
                        "const students = this.cur==='students' && this.currentRosterStudents ? this.currentRosterStudents() : this.store.state.data.students;\n                    return students.filter(s => {\n                        if (focus.campuses",1)
    core = core.replace('this._countStudentsForFilter({ [key]: this.store.state.globalFocus[key] || [] })',
                        'this._countStudentsForFilter({ [key]: (this.getTeacherRosterFocus?.() || this.store.state.globalFocus)[key] || [] })',1)
    core = core.replace("                onGlobalFilterChange(changedKey = '') {",
                        "                onGlobalFilterChange(changedKey = '') {\n                    if (this.applyTeacherRosterFilter?.(changedKey)) return;",1)
    core = core.replace('                resetGlobalFocus() {',
                        "                resetGlobalFocus() {\n                    if (this.applyTeacherRosterFilter?.('reset')) return;",1)
    access_anchor = "                    const focus = this.store.state.globalFocus || { campuses: [], grades: [], phases: [], tClasses: [], tags: [] };"
    access_start = core.index('                applyAuthAccessControl(auth = null) {')
    access_end = core.index('                _readSidebarFocusFromDom(', access_start)
    access = core[access_start:access_end]
    if access.count(access_anchor) != 1:
        raise RuntimeError('Teacher access control anchor changed')
    access = access.replace(access_anchor, "                    if (currentAuth.sharedDirectory) return;\n" + access_anchor, 1)
    core = core[:access_start] + access + core[access_end:]
    class_filter = "                    this._decorateSidebarFilterFeedback();"
    if core.count(class_filter) != 1:
        raise RuntimeError('Teacher class filter anchor changed')
    core = core.replace(class_filter, class_filter + '''
                    if (auth?.sharedDirectory && this.cur === 'students') {
                        window.gk2TeacherAccounts.renderClasses(document.getElementById('sb-cls-panel'),auth,true);
                    }''',1)
    core = core.replace("""<td><button class="secondary btn--danger-outline" onclick="window.app.ui.delStu('""",
                        """<td style="white-space:nowrap">${sharedScopes ? `<button type="button" class="secondary btn--inline-sm" onclick="window.app.ui.editTeacherStudent(this.closest('tr').querySelector('.stu-checkbox').value)">编辑</button> ` : ''}<button class="secondary btn--inline-sm" onclick="window.app.ui.toggleStudentLeave('${s.id}')">${s.leaveStatus==='long'?'长期请假 · 恢复返校':'长期请假'}</button> <button class="secondary btn--danger-outline" onclick="window.app.ui.delStu('""",1)
    roster_start = core.index('                renderStudents()')
    roster_end = core.index('                    let html =',roster_start)
    roster = core[roster_start:roster_end]
    roster = roster.replace('const focus = this.store.state.globalFocus;', 'const focus = this.getTeacherRosterFocus?.() || this.store.state.globalFocus;',1)
    roster = roster.replace('this.store.state.data.students.forEach(s => {',
                            '(this.currentRosterStudents?.() || this.store.state.data.students).forEach(s => {',1)
    roster = roster.replace('                    const tree = {};','''                    const identity = this._getAuth();
                    const sharedScopes = identity?.sharedDirectory
                        ? window.gk2TeacherAccounts.classScopes(identity) : null;
                    if (sharedScopes) window.gk2TeacherAccounts.renderClasses(document.getElementById('sb-cls-panel'),identity,true);
                    const tree = Object.create(null);
                    const studentsForClass = (campus,grade,teachingClass) => {
                        const grades = tree[campus] ??= Object.create(null);
                        const classes = grades[grade] ??= Object.create(null);
                        return classes[teachingClass] ??= [];
                    };''',1)
    roster = roster.replace('                        if (focus.campuses.length > 0', '''                        if (sharedScopes) {
                            const scope = JSON.stringify([cam,grd,tCls]);
                            if (!sharedScopes.includes(scope) || !this.matchesTeacherRosterScope(scope,focus)) return;
                            if (focus.tags.length && !focus.tags.some(tag => s.tags?.includes(tag))) return;
                        } else {
                        if (focus.campuses.length > 0''',1)
    roster = roster.replace('''                        if(!tree[cam]) tree[cam] = {};
                        if(!tree[cam][grd]) tree[cam][grd] = {};
                        if(!tree[cam][grd][tCls]) tree[cam][grd][tCls] = [];
                        tree[cam][grd][tCls].push(s);
                    });''','''                        }
                        studentsForClass(cam,grd,tCls).push(s);
                    });
                    for (const scope of sharedScopes || []) {
                        if (this.matchesTeacherRosterScope(scope,focus) && !focus.tags.length) {
                            studentsForClass(...JSON.parse(scope));
                        }
                    }''',1)
    roster += '''                    if (!sharedScopes) for (const room of this.sharedAdminRoster?.classes || []) {
                        const {campus,grade,teachingClass} = room;
                        if (focus.campuses.length && !focus.campuses.includes(campus)) continue;
                        if (focus.grades.length && !focus.grades.includes(grade)) continue;
                        if (focus.tClasses.length && !focus.tClasses.includes(teachingClass)) continue;
                        studentsForClass(campus,grade,teachingClass);
                    }
'''
    core = core[:roster_start]+roster+core[roster_end:]
    search_source = '(this.store.state.data.students || [])\n                            .filter(student=>Utils.canReadStudent(student))'
    if core.count(search_source) != 1:
        raise RuntimeError('Student search roster anchor changed')
    core = core.replace(search_source,
        '(this.currentRosterStudents?.() || this.store.state.data.students || [])\n                            .filter(student=>Utils.canReadStudent(student))',1)
    class_table = '                                const wrapId = `table-wrap-${idCls}`;'
    if core.count(class_table) != 1:
        raise RuntimeError('Roster class table anchor changed')
    core = core.replace(class_table, '''                                if (students.length === 0) {
                                    html += '<div class="tree-content">该班暂无学生</div></details>';
                                    continue;
                                }
''' + class_table, 1)
    anchor = '            return { Store, Sync, UI };'
    if core.count(anchor) != 1:
        raise RuntimeError('Production AppCore anchor changed')
    grade_aggregate_replacements = [
        (
            'gradeStudentIds.includes(s.studentId) && Utils.isActualScore(s)',
            'gradeStudentIds.includes(s.studentId) && Utils.isValidGradeAggregateScore(s, exam)',
            2,
        ),
        (
            'gradeStus.includes(s.studentId) && Utils.isActualScore(s)).sort((a,b)=>b.total - a.total);',
            'gradeStus.includes(s.studentId) && Utils.isValidGradeAggregateScore(s, ex)).sort((a,b)=>b.total - a.total);',
            1,
        ),
    ]
    for old, new, expected in grade_aggregate_replacements:
        if core.count(old) != expected:
            raise RuntimeError('Production grade aggregate anchor changed: ' + old[:80])
        core = core.replace(old, new)
    core = core.replace(
        anchor,
        (ROOT / 'src/gakuten-sync-optimization.js').read_text()
        + '\n'
        + (ROOT / 'src/grade-statistics-optimization.js').read_text()
        + '\n'
        + (ROOT / 'src/exam-entry-modes.js').read_text()
        + '\n'
        + (ROOT / 'src/jlpt-mock-rules.js').read_text()
        + '\n'
        + (ROOT / 'src/jlpt-score-entry.js').read_text()
        + '\n'
        + (ROOT / 'src/exam-class-scope.js').read_text()
        + '\n'
        + (ROOT / 'src/exam-dialog.js').read_text()
        + '\n'
        + anchor,
    )
    entry_replacements = [
        ('window.app.ui.saveCorrectCount', 'window.app.ui.saveEntryCount'),
        ('if (isCount) this.saveCorrectCount(', 'if (isCount) this.saveEntryCount('),
        ('${t.name} 正确题数（共', '${t.name} ${this._getCountEntryLabel(exam)}（共'),
        ("? '保留原分' : '题数') : ''}", "? '保留原分' : '') : ''}"),
        ('data-entry-kind="${entryKind}" data-field=', 'data-entry-kind="${entryKind}" data-count-mode="${this._getExamEntryMode(exam)}" data-field='),
        ('this._getCountEntryScorePreview(inputValue, t.max, t.questionCount)', 'this._getCountEntryScorePreview(inputValue, t.max, t.questionCount, this._getExamEntryMode(exam))'),
        ('this._getCountEntryScorePreview(input.value, input.dataset.scoreMax, input.dataset.questionCount)', 'this._getCountEntryScorePreview(input.value, input.dataset.scoreMax, input.dataset.questionCount, input.dataset.countMode)'),
        ("countInput?record?.questionCounts?.[input.dataset.field]", "countInput?this._getSavedEntryInputValue(input,record)"),
        ("${isCount ? '正确题数' : '分数'}", "${isCount ? this._getCountEntryLabel(this.store.state.data.exams.find(e=>e.id===eid)) : '分数'}"),
    ]
    for old, new in entry_replacements:
        if old not in core:
            raise RuntimeError('Production entry anchor changed: ' + old[:80])
        core = core.replace(old, new)
    core = core.replace(
        'cloudSyncToggle.checked = window.app.sync.isEnabled();',
        'cloudSyncToggle.checked = window.gk2CloudSyncEnabled?.() ?? window.app.sync.isEnabled();',
        1,
    )
    cloud_warning = 'window.app?.sync?.isEnabled && window.app.sync.isEnabled()'
    if core.count(cloud_warning) != 2:
        raise RuntimeError('Production cloud warning anchors changed')
    core = core.replace(cloud_warning,
        '(window.gk2CloudSyncEnabled?.() ?? (window.app?.sync?.isEnabled && window.app.sync.isEnabled()))')
    core = core.replace(
        "const syncEnabled = !(localStorage.getItem('gakuten_cloud_sync_disabled') === '1');",
        "const syncEnabled = window.gk2CloudSyncEnabled?.() ?? !(localStorage.getItem('gakuten_cloud_sync_disabled') === '1');",
        1,
    )
    old_restore_warning = "localStorage.getItem('gakuten_cloud_sync_disabled') === '1' ? '' :"
    if core.count(old_restore_warning) != 1:
        raise RuntimeError('Production backup restore warning anchor changed')
    core = core.replace(old_restore_warning,
        "!(window.gk2CloudSyncEnabled?.() ?? (localStorage.getItem('gakuten_cloud_sync_disabled') !== '1')) ? '' :", 1)
    for old, new in [
        ('如需演示清空，请先关闭云同步。', '如需测试清空，请进入隔离测试模式。'),
        ('如只是本机测试，请先关闭云同步。', '如只是本机测试，请进入隔离测试模式。'),
    ]:
        if core.count(old) != 1:
            raise RuntimeError('Production cloud guidance anchor changed: ' + old)
        core = core.replace(old, new, 1)
    core = core.replace('let existingExam = this.store.state.data.exams.find(e => e.name === n && e.grade === g);',
        "const classScope = this._readExamClassScope('m');\n                    if (!classScope.length) return Utils.msg('请至少勾选一个参与日语班', 'error');\n                    let existingExam = null;")
    core = core.replace('e.id !== eid && e.name === n && e.grade === g', 'e.id !== eid && e.name === n && e.grade === g && !e.classScope && !currentExam.classScope && !classScope')
    core = core.replace('const targetExam = this.store.state.data.exams.find', '''const chosenClasses = this._readExamClassScope('me');
                    const classScope = this._getAuth()?.mode === 'teacher' ? currentExam.classScope : chosenClasses.length ? chosenClasses : currentExam.classScope;
                    const targetExam = this.store.state.data.exams.find''')
    core = core.replace("if (forceLatest && validExams.length > 0)", "if (this._getAuth()?.sharedDirectory && this._teacherHomeScope !== JSON.stringify([this._getAuth().campus,this._getAuth().grade,this._getAuth().classId]) && validExams.length) {\n        this._teacherHomeScope=JSON.stringify([this._getAuth().campus,this._getAuth().grade,this._getAuth().classId]);\n        sel.value=validExams[0].id;\n    } else if (forceLatest && validExams.length > 0)",1)
    core = core.replace('!focus.grades.includes(student.grade)) return false;',
                        '!focus.grades.includes(classAtExam.grade || student.grade)) return false;',1)
    dropdown_start = core.index("                initGlobalExamsDropdown(")
    dropdown_end = core.index("                onGlobalExamChange()",dropdown_start)
    dropdown = core[dropdown_start:dropdown_end]
    dropdown = dropdown.replace('        const examCampuses = this._getExamCampuses(e);', '''        const auth = this._getAuth();
        const sharedSource = auth?.sharedDirectory && e.teacherSources?.find(info=>info.campus===auth.campus &&
            info.grade===auth.grade && info.teachingClass===auth.classId);
        if (sharedSource) return !focus.tClasses.length || Object.values(e.teacherParticipants || {})
            .some(place=>focus.tClasses.includes(place.teachingClass) &&
                place.campus===(sharedSource.examCampus || auth.campus) &&
                place.teachingCategory===sharedSource.teachingCategory);
        const examCampuses = this._getExamCampuses(e);''',1)
    core = core[:dropdown_start]+dropdown+core[dropdown_end:]
    workflow_start = core.index('                renderExamsWorkflow() {')
    workflow_end = core.index('                    validExams.sort(', workflow_start)
    filter_start = core.index('                    let validExams =', workflow_start, workflow_end)
    core = core[:filter_start] + '''                    const available = new Set(Array.from(document.getElementById('global-exam').options, option=>option.value));
                    const validExams = this.store.state.data.exams.filter(exam=>available.has(exam.id));

''' + core[workflow_end:]
    merge_anchor = 'const ack=await this.postCloud(merged,d);'
    if core.count(merge_anchor) != 1:
        raise RuntimeError('Sync merge anchor changed')
    core = core.replace(merge_anchor,'''const dataUnchanged=kinds.every(k=>
      JSON.stringify(merged.data[k])===JSON.stringify(remote.data[k]) &&
      JSON.stringify(merged.deleted[k]||{})===JSON.stringify(remote.deleted[k]||{}));
    const ack=dataUnchanged ? remote : await this.postCloud(merged,d);''',1)
    if 'if(cache.pool)cache.pool=cache.pool.filter(row=>P.student(row));' in core:
        core = core.replace('row=>P.student(row));','row=>cache.exam?.teacherParticipants ? P.studentForExam(row,cache.exam) : P.student(row));',3)
    core = core.replace("const ack=dataUnchanged ? remote : await this.postCloud(merged,d);",
                        "if(!dataUnchanged)errorStage='upload';const ack=dataUnchanged ? remote : await this.postCloud(merged,d);", 1)
    core = core.replace('currentExam.grade = g;', 'currentExam.grade = g;\n                        if (classScope) currentExam.classScope = classScope;')
    core = core.replace('let exam = this.store.state.data.exams.find(e => e.name === n && e.grade === g);',
        'let exam = this.store.state.data.exams.find(e => e.name === n && e.grade === g && !e.classScope && !e.assessmentRule && this._getAuth()?.mode !== \'teacher\');')
    core = core.replace('types: types, grade: g, campuses: [c] };', """types: types, grade: g, campuses: [c] };
                                const importer = this._getAuth();
                                if (importer?.mode === 'teacher') exam.classScope = [JSON.stringify([importer.campus, importer.classId])];""")
    core = core.replace('!Utils.isStudentInExam(s, {id:newExamId})', '!Utils.canReadStudent(s, exam)')
    core = core.replace("const focusKey = kind === 'campus' ?", """for (const exam of this.store.state.data.exams) {
                            if (!exam.classScope) continue;
                            const nextScope = exam.classScope.map(encoded => {
                                const [site, name] = JSON.parse(encoded);
                                if (kind === 'campus' && site === oldValue) return JSON.stringify([nextValue, name]);
                                if (kind === 'teachingClass' && site === campus && exam.grade === grade && name === oldValue) return JSON.stringify([site, nextValue]);
                                return encoded;
                            });
                            if (nextScope.some((value, i) => value !== exam.classScope[i])) {
                                exam.classScope = [...new Set(nextScope)];
                                exam._ts = now;
                            }
                        }
                        const focusKey = kind === 'campus' ?""")
    core = re.sub(r'this\.store\.state\.data\.exams\.filter\((e|ex) => \{', lambda m: m[0] + '\n                        if (!this._examVisible(' + m[1] + ')) return false;', core)
    core = core.replace("if (nextValue === oldValue) return close();", """if (nextValue === oldValue) {
                            if (this._saveClassTemplate(dialog, affected, campus, grade, oldValue)) {
                                this.store.save();
                                this.refresh();
                            }
                            return close();
                        }""", 1)
    core = core.replace("const focusKey = kind === 'campus' ?", """this._saveClassTemplate(dialog, affected, campus, grade, nextValue);
                        const focusKey = kind === 'campus' ?""", 1)
    create_start = core.index("                openExamModal() {")
    core = core[:create_start] + re.sub(r"const defaultTemplate = this.getDefaultExamTemplate\(\);\s+if \(defaultTemplate\) \{.*?\} else \{(.*?)\n[ \t]*\}(?=\s+document.getElementById\('modal-exam'\).showModal)", r"\1", core[create_start:], count=1, flags=re.S)
    core = core.replace("const anchor = badge && badge.getClientRects().length ? badge : title;", "const anchor = summary.querySelector('[data-class-template-badge]') || (badge && badge.getClientRects().length ? badge : title);")
    # Format displayed JLPT maxima without rounding validation or scoring inputs.
    jlpt_display_max = "${window.gk2JLPT.ruleForExam(exam) ? Number(t.max).toFixed(1) : t.max}"
    core = core.replace("${t.name}：${t.max}分", "${t.name}：" + jlpt_display_max + "分")
    core = core.replace("${t.name} 分数（满分 ${t.max}）", "${t.name} 分数（满分 " + jlpt_display_max + "）")
    exam_create_anchor = '                        this.store.state.data.exams.push({ id: newId, _ts: Date.now(), name: n, date: d, maxTotal: max, types: qs, grade: g, campuses: selectedCampuses, entryMode });'
    if core.count(exam_create_anchor) != 1:
        raise RuntimeError('Production exam creation anchor changed')
    core = core.replace(
        exam_create_anchor,
        '                        const assessmentRule = window.gk2JLPT.templateFor(document.getElementById("m-template-select")?.value)?.assessmentRule;\n'
        '                        let participants;\n'
        '                        try { participants = this.sharedExamParticipants?.(g,classScope); }\n'
        '                        catch (error) { return Utils.msg(error.message,"error"); }\n'
        '                        this.store.state.data.exams.push({ id: newId, _ts: Date.now(), name: n, date: d, maxTotal: max, types: qs, grade: g, campuses: selectedCampuses, classScope, entryMode, ...(participants ? {sharedParticipants:participants} : {}), ...(assessmentRule ? { assessmentRule: JSON.parse(JSON.stringify(assessmentRule)) } : {}) });\n'
        '                        this.excludeLeaveStudents(this.store.state.data.exams.at(-1));\n'
        '                        this.store.markAsUnsaved();\n'
        '                        document.getElementById("modal-exam").close();\n'
        '                        this.refresh();\n'
        '                        this.selectCreatedExam(newId);\n'
        '                        return Utils.msg("已成功创建考试。");',
        1,
    )
    core = core.replace('                        Utils.msg("已成功创建考试。");\n', '', 1)
    # Count validation applies to both correct and incorrect question counts.
    start, end = core.index('                renderExamTables(eid) {'), core.index('                saveVal(sid, eid, tn, val, tid, max = 0, inputEl) {')
    core = core[:start] + core[start:end].replace('正确题数', '题数') + core[end:]
    core = core.replace("Number(row.querySelector('.qs')?.value)", "this._readExamQuestionMax(row.querySelector('.qs'))")
    core = core.replace("row.querySelector('.q-count')?.value || ''", "row.querySelector('.q-count')?.dataset.manualCount || row.querySelector('.q-count')?.value || ''")
    class_header_anchor = '                    const isSingleClassRoster = sortedGroups.length === 1;'
    if core.count(class_header_anchor) != 1:
        raise RuntimeError('Production class header score availability anchor changed')
    core = core.replace(class_header_anchor, '''                    const studentsById = new Map(this.store.state.data.students.map(student => [student.id, student]));
                    const classesWithScores = new Set();
                    this.store.state.data.scores.forEach(record => {
                        if (record.examId !== eid) return;
                        const student = studentsById.get(record.studentId);
                        if (!student) return;
                        const position = Utils.getClassForExam(student, exam);
                        classesWithScores.add(`${position.campus} - ${position.teachingClass}`);
                    });
''' + class_header_anchor, 1)
    class_students_anchor = '                        const students = groupData.students;'
    if core.count(class_students_anchor) != 1:
        raise RuntimeError('Production class header roster anchor changed')
    core = core.replace(class_students_anchor, class_students_anchor + '\n                        const hasClearableData = classesWithScores.has(clsKey);', 1)
    old_clear_button = '''<button class="danger btn--danger-outline" onclick="event.preventDefault(); window.app.ui.deleteExamClass('${eid}', '${Utils.escapeHTML(campus)}', '${Utils.escapeHTML(cls)}')">清空本班数据</button>'''
    new_clear_button = '''<span class="gk2-entry-clear-wrap" title="${hasClearableData ? '' : '当前暂无可清空的数据'}"><button type="button" class="gk2-entry-class-clear" ${hasClearableData ? '' : 'disabled'} onclick="event.preventDefault(); window.app.ui.deleteExamClass('${eid}', '${Utils.escapeHTML(campus)}', '${Utils.escapeHTML(cls)}')">${window.gk2IconMarkup('trash')}<span>清空本班数据</span></button></span>'''
    if core.count(old_clear_button) != 1:
        raise RuntimeError('Production class clear button anchor changed')
    core = core.replace(old_clear_button, new_clear_button, 1)
    core = add_disclosure_core(core)
    core = core.replace('window.gk2JLPT.templateFor(document.getElementById("m-template-select")?.value)?.assessmentRule',
                        'this.examTemplateRule(document.getElementById("m-template-select")?.value)', 1)
    core = core.replace(
        '            return { Store, Sync, UI };',
        '\n'.join((ROOT / 'src' / name).read_text() for name in (
            'study-forecast.js', 'release-total-choice.js', 'release-import.js', 'release-score-keys.js', 'interaction-optimizations.js', 'shared-roster.js', 'shared-roster-ui.js', 'shared-teacher-grades.js', 'personal-exam-templates.js', 'shared-exam-templates.js'
        )) + '\n            return { Store, Sync, UI };',
        1,
    )
    match_pattern = re.compile(r'(?P<indent>[ \t]*)const targetStudent = this\.store\.state\.data\.students\.find\(s => \{(?P<body>[\s\S]*?)\n(?P=indent)\}\);')
    core, match_count = match_pattern.subn(
        lambda match: f"{match.group('indent')}const targetMatches = this.store.state.data.students.filter(s => {{{match.group('body')}\n{match.group('indent')}}});\n{match.group('indent')}const targetStudent = targetMatches.length === 1 ? targetMatches[0] : null;",
        core,
    )
    if match_count != 2:
        raise RuntimeError(f'Production score import student match anchors changed: {match_count}')
    tab_anchor = """                        if (event.key === 'Tab') {
                            event.preventDefault();
                            const moved = moveHorizontal(event.shiftKey ? -1 : 1);
                            if (!moved) moveVertical(event.shiftKey ? -1 : 1);
                        }"""
    tab_replacement = """                        if (event.key === 'Tab') {
                            const direction = event.shiftKey ? -1 : 1;
                            const moved = moveHorizontal(direction);
                            if (moved) {
                                event.preventDefault();
                                return;
                            }
                            const row = target.closest('tr');
                            const rows = Array.from(wrapper.querySelectorAll('tr[data-gk2-entry-student]'));
                            const rowIndex = rows.indexOf(row);
                            const nextRow = rows[rowIndex + direction];
                            const nextInputs = nextRow ? Array.from(nextRow.querySelectorAll('.score-input:not(:disabled)')) : [];
                            const nextInput = direction > 0 ? nextInputs[0] : nextInputs[nextInputs.length - 1];
                            if (nextInput && focusAndSelect(nextInput)) event.preventDefault();
                        }"""
    if core.count(tab_anchor) != 1:
        raise RuntimeError('Production score entry Tab anchor changed')
    core = core.replace(tab_anchor, tab_replacement, 1)
    total_anchor = '  out._ts=Math.max(time(a._ts),time(b._ts),...Object.values(out._fieldTs));'
    if core.count(total_anchor) != 1:
        raise RuntimeError('Production field merge anchor changed')
    core = core.replace(total_anchor, '  this._mergeDerivedTotal(a,b,out);\n' + total_anchor, 1)
    features_path = re.search(r'assets/app/features\.[a-f0-9]+\.js', html)[0]
    features = (ROOT / features_path).read_text()
    roster_scope = 'const scope=ui.store.state.globalFocus||{},scopeFields='
    if features.count(roster_scope) != 1:
        raise RuntimeError('Teacher roster toolbar scope anchor changed')
    features = features.replace(roster_scope,
        'const scope=ui.getTeacherRosterFocus?.()||ui.store.state.globalFocus||{},scopeFields=', 1)
    import_start=features.index('/* Stage an existing-exam import before changing data.')
    import_end=features.index('\n})();',import_start)+len('\n})();')
    old_import=features[import_start:import_end]
    if features.count(old_import) != 1:
        raise RuntimeError('Production import module anchor changed')
    features = features.replace(old_import, '', 1)

    class_labels = "interval:0,hideOverlap:false,...(isBox?{formatter:value=>value==='年级整体'?value:String(value).replace(' · ','\\n')}:{})"
    if features.count(class_labels) != 1:
        raise RuntimeError('Class comparison label anchor changed')
    features = features.replace(class_labels,
        "interval:0,hideOverlap:true,formatter:value=>String(value).replace(' · ','\\n')", 1)
    features = re.sub(
        r"(if\(id==='chart-ov-avg'\)c\.setOption\([^\n]*?axisLabel:\{[^\n]*?)hideOverlap:false",
        r"\g<1>hideOverlap:true", features,
    )
    entry_switch = "if(this.cur==='exams'){G.entryExamId=this.store.state.currentExamId;G.entry(true);}G.syncShell();"
    if features.count(entry_switch) != 1:
        raise RuntimeError('Exam entry switch anchor changed')
    features = features.replace(entry_switch, "if(this.cur==='exams')this.renderExamsWorkflow();G.syncShell();", 1)
    entry_labels_anchor = "const labels=[['已录入','已录入','is-entered']"
    if features.count(entry_labels_anchor) != 1:
        raise RuntimeError('Production class clear state anchor changed')
    features = features.replace(entry_labels_anchor, '''const studentsById=new Map(ui.store.state.data.students.map(student=>[student.id,student])),clearableClasses=new Set();ui.store.state.data.scores.forEach(record=>{if(record.examId!==ex.id)return;const student=studentsById.get(record.studentId);if(!student)return;const position=classAt(student,ex);clearableClasses.add(JSON.stringify([String(position.campus??''),String(position.teachingClass??'')]))});''' + entry_labels_anchor, 1)
    old_entry_status_update = "const counts=byClass.get(JSON.stringify([group.dataset.campus||'',group.dataset.teachingClass||'']))||{},status=group.querySelector('[data-gk2-entry-class-stats]');if(!status)return;"
    new_entry_status_update = "const key=JSON.stringify([group.dataset.campus||'',group.dataset.teachingClass||'']),counts=byClass.get(key)||{},status=group.querySelector('[data-gk2-entry-class-stats]'),clearButton=group.querySelector('.gk2-entry-class-clear'),clearWrap=group.querySelector('.gk2-entry-clear-wrap'),hasClearableData=clearableClasses.has(key);if(clearButton)clearButton.disabled=!hasClearableData;if(clearWrap)clearWrap.title=hasClearableData?'':'当前暂无可清空的数据';if(!status)return;"
    if features.count(old_entry_status_update) != 1:
        raise RuntimeError('Production class clear status update anchor changed')
    features = features.replace(old_entry_status_update, new_entry_status_update, 1)
    teacher_match = "const teacherMatch=s=>{const a=auth();return a?.mode!=='teacher'||(s.campus===a.campus&&s.grade===a.grade&&s.teachingClass===a.classId);};"
    if features.count(teacher_match) != 1:
        raise RuntimeError('Teacher detail scope anchor changed')
    features = features.replace(teacher_match, "const teacherMatch=s=>{const a=auth();if(a?.sharedDirectory){const ui=window.app?.ui,exam=ui?.store.state.data.exams.find(e=>e.id===ui.store.state.currentExamId);return !!exam&&window.gk2Policy.studentForExam(s,exam);}return a?.mode!=='teacher'||(s.campus===a.campus&&s.grade===a.grade&&s.teachingClass===a.classId);};", 1)
    detail_scope = "if(auth?.mode==='teacher'&&(student.campus!==auth.campus||student.grade!==auth.grade||(position.teachingClass!==auth.classId&&student.teachingClass!==auth.classId)))return false;"
    if features.count(detail_scope) != 1:
        raise RuntimeError('Exam information scope anchor changed')
    features = features.replace(detail_scope, "if(auth?.sharedDirectory ? !window.gk2Policy.studentForExam(student,exam) : auth?.mode==='teacher'&&(student.campus!==auth.campus||student.grade!==auth.grade||(position.teachingClass!==auth.classId&&student.teachingClass!==auth.classId)))return false;", 1)
    teacher_overview = "const roster=ex=>scopedStudents(ex).filter(teacherMatch);"
    if features.count(teacher_overview) != 1:
        raise RuntimeError('Overview teacher scope anchor changed')
    features = features.replace(teacher_overview, "const roster=ex=>scopedStudents(ex).filter(s=>auth()?.sharedDirectory ? window.gk2Policy.studentForExam(s,ex) : teacherMatch(s));", 1)
    grade_scope = "s.grade!==exam.grade||!teacherMatch(s)||!window.gk2Policy.studentForExam(s,exam)"
    if features.count(grade_scope) != 1:
        raise RuntimeError('Overview grade scope anchor changed')
    features = features.replace(grade_scope, "s.grade!==exam.grade||(!auth()?.sharedDirectory&&!teacherMatch(s))||!window.gk2Policy.studentForExam(s,exam)", 1)
    callback_anchor = "  if(callback==='window.app.ui.runAnalysis()')return ui.runAnalysis();"
    if features.count(callback_anchor) != 1:
        raise RuntimeError('Teacher filter callback anchor changed')
    features = features.replace(callback_anchor, "  if(callback===\"window.app.ui.changeTeacherGroup('campus')\")return ui.changeTeacherGroup('campus');\n  if(callback===\"window.app.ui.changeTeacherGroup('grade')\")return ui.changeTeacherGroup('grade');\n" + callback_anchor, 1)
    replacements = {
        "const state=!sync.isEnabled()?'paused':navigator.onLine===false?'error':sync._lampActive?'busy':sync._lampState||'busy';": "const state=sync.connectionStatus().state;",
        "const toggle=button(sync.isEnabled()?": "const toggle=window.gk2ReleaseTest || window.__gakutenAuth?.getAuth()?.teacherId ? null : button(sync.isEnabled()?",
        "const text={paused:": "const text={pending:'已保存到本机，等待云端确认；点击查看同步详情',paused:",
        "if(!sync.isEnabled()){window.gk2OpenSyncStatus();return;}await sync.pull({manual:true});": "if(!sync.isEnabled()||['pending','error'].includes(sync.connectionStatus().state)){window.gk2OpenSyncStatus();return;}await sync.manualSync();",
        "if(sync.isEnabled()&&!sync._lampActive)sync.pull({manual:true});": "if(sync.isEnabled()&&!sync._lampActive)sync.pullIfDue();",
        "'云同步正常'+(meta.lastPulledAt?": "(sync.connectionStatus().state==='pending'?'已保存到本机，等待云端同步':'云端已确认')+(meta.lastPulledAt?",
        "云端确认表示本次响应匹配；免费 KV 不保证并发事务或立即一致。多设备同时录同一学生时请分工，并保存后同步核对。": "本机修改立即保存；停顿约 2 秒后上传，连续录入约 8 秒一批。页面打开时每 12 秒检查更新；同一字段的冲突沿用现有版本规则，可在核对记录中查看。",
        "if(store.hasPendingDelta())await sync._push();else await sync.pull({manual:true});": "await sync.manualSync();",
    }
    for old, new in replacements.items():
        if features.count(old) != 1:
            raise RuntimeError('Production sync UI anchor changed: ' + old[:80])
        features = features.replace(old, new, 1)
    mode_menu = [line for line in features.splitlines() if line.startswith('    if(hasCountTypes){')]
    if len(mode_menu) != 1:
        raise RuntimeError('Production entry mode menu anchor changed')
    features = features.replace(mode_menu[0], '    if(hasCountTypes)more.body.append(ui.createExamEntryModeControl(activeExam));\n    if(activeExam && !activeExam.archivedAt && !activeExam.entryClosed)more.body.append(button("临时参试",()=>ui.openTemporaryStudents(activeExam.id)));', 1)
    for old, new in [
        ('function configureEntryMenu(more){', 'function configureEntryMenu(more){\n  window.app.ui.configureExamEntryMenu(more.root);'),
        ("countInput?record?.questionCounts?.[input.dataset.field]", "countInput?ui._getSavedEntryInputValue(input,record)"),
        ("if(input&&/^\\d+$/.test(String(value??''))&&Number(value)>=0)input.value=String(value);", "if(input&&ret!==false)input.value=ui._getSavedEntryInputValue(input,ui.store.getScore(args[0],args[1]));"),
    ]:
        if features.count(old) != 1:
            raise RuntimeError('Production count display anchor changed: ' + old[:80])
        features = features.replace(old, new, 1)
    features = features.replace("auth.mode==='admin'||auth.mode==='teacher'&&e.grade===auth.grade", "ui._examVisible(e)")
    features = features.replace("entryMode:e.entryMode})).sort", "entryMode:e.entryMode,classScope:e.classScope,assessmentRule:e.assessmentRule})).sort")
    features = features.replace("const position=atExam(student),campus=position.campus||student.campus;", "if (exam.classScope && !window.gk2Policy.examParticipant(student,exam)) return false;\n   const position=atExam(student),campus=position.campus||student.campus;")
    features = add_disclosure_features(features)
    overview_replacements = [
        (
            'const avg=mean(values),pass=max*.6,excellent=max*.8;',
            'const jlptRule=window.gk2JLPT.ruleForExam(exam),avg=mean(values),pass=jlptRule?jlptRule.passTotal:max*.6,excellent=jlptRule?null:max*.8;',
        ),
        (
            'const passRows=valid.filter(s=>s.rec.total>=pass),excellentRows=valid.filter(s=>s.rec.total>=excellent);',
            'const sectionPassRows=jlptRule?valid.filter(s=>window.gk2JLPT.evaluate(s.rec,exam).sectionPass):[],passRows=valid.filter(s=>jlptRule?window.gk2JLPT.evaluate(s.rec,exam).passed:s.rec.total>=pass),excellentRows=jlptRule?sectionPassRows:valid.filter(s=>s.rec.total>=excellent);',
        ),
        (
            'const history=ui.store.state.data.exams.filter(e=>e.grade===exam.grade&&e.date<=exam.date&&eligible(e).length&&e.maxTotal>0).sort((a,b)=>a.date.localeCompare(b.date));',
            "const history=ui.store.state.data.exams.filter(e=>e.grade===exam.grade&&e.date<=exam.date&&eligible(e).length&&e.maxTotal>0&&(jlptRule?(e.assessmentRule?.kind===jlptRule.kind&&e.assessmentRule.level===jlptRule.level):!window.gk2JLPT.ruleForExam(e))).sort((a,b)=>a.date.localeCompare(b.date));",
        ),
        (
            'G.snapshot={exam,all,valid,max,avg,passRate,excRate,zero:zero.length,absent:absent.length,missing:missing.length,partial:partial.length,delta,statistics};',
            'G.snapshot={exam,all,valid,max,avg,passRate,excRate,zero:zero.length,absent:absent.length,missing:missing.length,partial:partial.length,delta,statistics,passRows,sectionPassRows};',
        ),
        (
            'passCount:passRows.length,excellentCount:excellentRows.length,absent:absent.length,missing:missing.length,partial:partial.length,targetTotal:',
            'passCount:passRows.length,excellentCount:jlptRule?sectionPassRows.length:excellentRows.length,assessmentRule:jlptRule,sectionPassCount:sectionPassRows.length,absent:absent.length,missing:missing.length,partial:partial.length,targetTotal:',
        ),
        (
            'title:`${boundary.length} 名学生接近及格线`,metric:String(boundary.length),unit:"人",metricLabel:"位于及格线附近"',
            'title:jlptRule?`${boundary.length} 名学生接近总合格分`:`${boundary.length} 名学生接近及格线`,metric:String(boundary.length),unit:"人",metricLabel:jlptRule?"位于 JLPT 总合格分附近":"位于及格线附近"',
        ),
    ]
    for old, new in overview_replacements:
        if features.count(old) != 1:
            raise RuntimeError('Production JLPT overview anchor changed: ' + old[:90])
        features = features.replace(old, new, 1)
    features = features.replace("settings.before(lamp);", "settings.after(lamp);")
    features = features.replace("lamp.className='gk2-cloud-lamp';", "lamp.className='gk2-cloud-lamp gk2-account-avatar';")
    features = features.replace("lamp.onclick=async()=>{if(sync._lampActive||sync.isPulling||sync.isPushing)return;if(!sync.isEnabled()||['pending','error'].includes(sync.connectionStatus().state)){window.gk2OpenSyncStatus();return;}await sync.manualSync();};", "lamp.onclick=window.gk2OpenAccount;")
    features = features.replace("lamp.setAttribute('aria-label','数据保存与同步状态')", "lamp.setAttribute('aria-label','账号与云同步')")
    features = features.replace("tooltip.textContent=text;", "tooltip.textContent=window.gk2ReleaseTest ? '测试模式 · 仅保存到本机' : (window.gk2SyncStatusText?.() || text);", 1)
    features = features.replace("$('.sidebar-logout-link').addEventListener", "$('.sidebar-logout-link')?.addEventListener", 1)
    features = features.replace("const active = container.querySelector('.analysis-tab.active');",
                                """const active = container.querySelector(container.matches('.gk2-roster-switch') ? '[aria-pressed="true"]' : '.analysis-tab.active');""", 1)
    sync_start = features.index('window.gk2OpenSyncStatus=function(){')
    sync_end = features.index("window.addEventListener('load',()=>{", sync_start)
    features = features[:sync_start] + (ROOT / 'src/release-sync-dialog.js').read_text() + '\n' + features[sync_end:]
    old_status = "const update=()=>{const meta=window.app.store.state.syncMeta;status.textContent=!sync.isEnabled()?'云同步已关闭，数据保存在本机。':meta.lastError?'同步异常：'+meta.lastError:sync._lampActive?'正在读取或写入云端数据…':'云同步正常'+(meta.lastPulledAt?' · 最近读取 '+new Date(meta.lastPulledAt).toLocaleString():'');};"
    old_status = old_status.replace("'云同步正常'+(meta.lastPulledAt?", "(sync.connectionStatus().state==='pending'?'已保存到本机，等待云端同步':'云端已确认')+(meta.lastPulledAt?")
    new_status = "const update=()=>{const meta=window.app.store.state.syncMeta,teacher=window.__gakutenAuth?.getAuth()?.teacherId&&window.gk2TeacherGradeSyncStatus?.(),enabled=window.gk2CloudSyncEnabled?.()??sync.isEnabled(),state=teacher?.state||sync.connectionStatus().state,error=teacher?teacher.error:meta.lastError,pending=teacher?teacher.pending>0:state==='pending',busy=teacher?.busy||sync._lampActive,summary=!enabled?'云同步已关闭，数据保存在本机。':error?'同步异常：'+error:busy?'正在同步云端…':pending?'本机修改待上传':'云同步已开启，暂无待上传修改';status.dataset.state=state;status.textContent=window.gk2SyncStatusText?.() || summary;};"
    if features.count(old_status) != 1:
        raise RuntimeError('Production cloud settings status anchor changed')
    features = features.replace(old_status, new_status, 1)
    features = features.replace(
        'const syncEnabled=!!window.app.sync?.isEnabled?.(),syncNote=',
        'const syncEnabled=!!(window.gk2CloudSyncEnabled?.()??window.app.sync?.isEnabled?.()),syncNote=',
        1,
    )
    features += '\n' + (ROOT / 'src/jlpt-score-overview.js').read_text()
    features = features.replace("if(head){head.style.pointerEvents=teacher?'none':'';head.style.opacity=teacher?'.68':'';head.setAttribute('aria-disabled',String(teacher));}",
                                "if(head){const locked=teacher&&!auth()?.sharedDirectory;head.style.pointerEvents=locked?'none':'';head.style.opacity=locked?'.68':'';head.setAttribute('aria-disabled',String(locked));}",1)
    features = features.replace("const state=sync.connectionStatus().state;",
                                "const state=window.__gakutenAuth?.getAuth()?.sharedDirectory ? window.gk2TeacherGradeSyncStatus?.().state || 'busy' : sync.connectionStatus().state;",1)
    features += '\n' + (ROOT / 'src/release-account.js').read_text()
    features += '\n' + (ROOT / 'src/teacher-preferences.js').read_text()
    styles_path = re.search(r'assets/app/styles\.[a-f0-9]+\.css', html)[0]
    styles = (ROOT / styles_path).read_text()
    idle_scope_shadow = 'box-shadow:0 1px 2px rgba(49,91,145,.055);'
    if styles.count(idle_scope_shadow) != 1:
        raise RuntimeError('Production idle scope shadow anchor changed')
    styles = styles.replace(idle_scope_shadow, 'box-shadow:none;', 1)
    styles += '\n' + (ROOT / 'src/exam-entry-modes.css').read_text()
    styles += '\n' + (ROOT / 'src/disclosure-motion.css').read_text()
    styles = re.sub(r'#modal-settings (?=\.gk2-settings-(?:header|close)|\.dialog-title)', ':is(#modal-settings, #modal-exam, #modal-edit-exam) ', styles)
    styles += '\n' + (ROOT / 'src/exam-dialog.css').read_text()
    styles += '\n' + (ROOT / 'src/release-account.css').read_text()
    styles += '\n' + (ROOT / 'src/release-settings.css').read_text()
    styles += '\n' + (ROOT / 'src/release-teachers.css').read_text()
    styles += '\n' + (ROOT / 'src/study-forecast.css').read_text()
    anchor = "   slot.append(analysis);"
    if features.count(anchor) != 1:
        raise RuntimeError('Analysis tab anchor changed')
    features = features.replace(anchor, anchor + '''
   const estimate = document.createElement('button');
   estimate.type='button'; estimate.className='analysis-tab'; estimate.textContent='系统估分';
   estimate.onclick=()=>window.app.ui.openStudyForecast();
   analysis.querySelector('[data-type="target"]').after(estimate);''', 1)
    core=core_fixes(core)
    core, features = teacher_tools(core, features)
    styles = styles.replace('#gk2-entry-quick-actions #gk2-exam-operations',
                            '#gk2-header-assistant-actions #gk2-exam-operations')
    styles += '\n' + (ROOT / 'src/teacher-tools.css').read_text()

    environment=environment.replace("function id(v,p,map){if(!text(v)||! /^[A-Za-z0-9_-]+$/.test(v))", "function id(v,p,map){if(!text(v)||!(map===students?/^(?:gakupo:)?[A-Za-z0-9_-]+$/:/^[A-Za-z0-9_-]+$/).test(v))")
    environment=environment.replace('`${s.studentId}_${s.examId}`','JSON.stringify([s.studentId,s.examId])')
    environment=environment.replace("if(typeof v==='string'&&/[<>]/.test(v))", "if(typeof v==='string'&&/[<>]/.test(v)&&!((depth===4&&/^快照\\.data\\.scores\\.\\d+\\.aiComment$/.test(p))||(depth===5&&/^快照\\.localSync\\.(pending|inFlight)\\.scores\\.[^.]+\\.aiComment$/.test(p))||(depth===3&&/^快照\\.sharedTeacherBaseline\\.\\d+\\.aiComment$/.test(p))))")
    environment=environment.replace("const p=`成绩[${i+1}]`;if(!plain(s))", "if(s?.aiComment!==undefined&&typeof s.aiComment!=='string')add('成绩评语','必须为纯文本');const p=`成绩[${i+1}]`;if(!plain(s))")

    statistics_path='assets/app/environment.fa7cd4ee2d656c53.js'
    statistics_original=(ROOT/statistics_path).read_text()
    statistics=(ROOT/'src/release-statistics.js').read_text()+statistics_original[statistics_original.index('})(globalThis);')+len('})(globalThis);'):]
    statistics_new=f'assets/app/environment.{hashlib.sha256(statistics.encode()).hexdigest()[:16]}.js'
    html=html.replace(statistics_path,statistics_new)
    generated[statistics_new]=statistics
    environment = (ROOT / 'src/browser-compat.js').read_text() + '\n' + environment
    core = core.replace('structuredClone(', 'window.gk2CloneRecord(')
    styles += '\n' + (ROOT / 'src/browser-compat.css').read_text()
    comparison_path=re.search(r'assets/app/comparison\.[a-f0-9]+\.js',html)[0]
    comparison=comparison_fixes((ROOT/comparison_path).read_text())
    comparison_new=f'assets/app/comparison.{hashlib.sha256(comparison.encode()).hexdigest()[:16]}.js'
    html=html.replace(comparison_path,comparison_new)
    generated[comparison_new]=comparison
    for old, content in [(environment_path, environment), (foundation_path, foundation), (core_path, core), (features_path, features), (styles_path, styles)]:
        label = old.split('/')[-1].split('.')[0]
        new = f'assets/app/{label}.{hashlib.sha256(content.encode()).hexdigest()[:16]}{Path(old).suffix}'
        html = html.replace(old, new)
        generated[new] = content
    destination.mkdir(parents=True, exist_ok=True)
    for asset in set(re.findall(r'(?:src|href)="(assets/[^"?#]+)', html)):
        target = destination / asset
        target.parent.mkdir(parents=True, exist_ok=True)
        if asset not in generated and target.resolve() != (ROOT / asset).resolve():
            shutil.copy2(ROOT / asset, target)
    if destination != ROOT:
        shutil.copytree(ROOT / 'assets/cat-motion', destination / 'assets/cat-motion', dirs_exist_ok=True)
    for asset, content in generated.items():
        (destination / asset).write_text(content)
    (destination / 'Gakuten-2.0.html').write_text(html)
    print('Built:', ', '.join(generated))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', type=Path, default=ROOT)
    build(parser.parse_args().output_dir.resolve())
