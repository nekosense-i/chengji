(() => {
  const $ = (s, r = document) => r.querySelector(s),
    $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const btn = (act, label, cl = '') =>
    '<button class="tt-btn ' + cl + '" data-tt="' + esc(act) + '">' + label + '</button>';
  const fmt = (n) => (n == null || !Number.isFinite(Number(n)) ? '—' : (+Number(n).toFixed(1)).toString()),
    signed = (n) => (n == null ? '—' : (n > 0 ? '+' : '') + fmt(n)),
    avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  const store = () => app.store,
    data = () => store().state.data,
    rec = (s, e) =>
      gk2Policy.studentForExam(s, e) && gk2Statistics.isStudentInExam(s, e) ? store().getScore(s.id, e.id) : null,
    valid = (r, e) => r && gk2Statistics.inspect(r, e).included;
  const exam = () =>
    data().exams.find((e) => e.id === (gk2.page === 'exams' ? gk2.entryExamId : store().state.currentExamId));
  const roster = (e) =>
      app.ui
        ._getExamRosterStudents(e)
        .filter((s) => gk2Policy.studentForExam(s, e) && gk2Statistics.isStudentInExam(s, e)),
    status = (s, e) => gk2.scoreState(rec(s, e), e);
  const contextStamp = () =>
    JSON.stringify([gk2Policy.auth(), store().state.currentExamId, store().state.globalFocus]);
  let openedFor;
  const dialog = document.createElement('dialog');
  dialog.id = 'tt-dialog';
  document.body.append(dialog);
  function modal(title, body, foot = '', small = false) {
    openedFor = contextStamp();
    dialog.className = small ? 'tt-small' : '';
    dialog.innerHTML =
      '<header><h2>' +
      esc(title) +
      '</h2>' +
      btn('close', gk2IconMarkup('close'), 'tt-close') +
      '</header><section>' +
      body +
      '</section>' +
      (foot ? '<footer>' + foot + '</footer>' : '');
    $('.tt-close', dialog).setAttribute('aria-label', '关闭');
    if (!dialog.open) dialog.showModal();
    $('section', dialog).scrollTop = 0;
  }
  const table = (heads, rows) =>
    '<div class="tt-scroll"><table><thead><tr>' +
    heads.map((h) => '<th>' + esc(h) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map((r) => '<tr>' + r.map((v) => '<td>' + v + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
  const empty = (s) => '<p class="tt-empty">' + s + '</p>',
    note = (s) => '<p class="tt-note">' + s + '</p>';
  const name = (s) => btn('profile:' + s.id, esc(s.name), 'tt-link');
  const bar = document.createElement('div');
  bar.id = 'tt-bar';
  bar.innerHTML =
    '<b>教学工具</b>' +
    btn('check', '录入检查', 'tt-check') +
    btn('focus', '重点关注') +
    btn('forecast', '估分复盘') +
    btn('reports', '教学报告') +
    btn('guide', '使用引导');
  function mount({ root, body }, assistant) {
    root.id = 'tt-menu';
    const trigger = $('summary', root);
    trigger.setAttribute('aria-label', '教学工具');
    trigger.setAttribute('aria-controls', bar.id);
    trigger.title = '教学工具';
    trigger.innerHTML = gk2IconMarkup('book');
    bar.className = body.className;
    body.replaceWith(bar);
    assistant.before(root);
    root.addEventListener('toggle', () => { if (root.open) sync(); });
  }
  const key = () => 'gk2_follow_v1:' + JSON.stringify([gk2Policy.auth()?.mode, gk2Policy.auth()?.teacherId]);
  let selected = new Set(),
    filter = '全部',
    report = '班级讲评',
    student = '',
    guideIndex = 0;
  const readSelection = () => new Set(JSON.parse(localStorage.getItem(key()) || '[]'));
  const classLabel = (s, e) => {
    const c = gk2Policy.classAtExam(s, e);
    return [c.campus, c.teachingClass].filter(Boolean).join(' · ');
  };
  const focus = () => store().state.globalFocus;
  const view = $('#view-exams');
  const shortcut = document.createElement('button');
  shortcut.id = 'p-check';
  shortcut.type = 'button';
  shortcut.dataset.tt = 'check';
  shortcut.title = '录入检查';
  shortcut.hidden = true;
  $('.tt-check', bar).insertAdjacentHTML('afterend', btn('targets', '显示教师目标分'));
  $('[data-tt="targets"]', bar).id = 'p-target';
  const narrow = matchMedia('(max-width:700px)');
  function placeShortcut() {
    const anchor = narrow.matches ? $('.gk2-current-exam-wrap') : $('#gk2-header-context');
    if (!anchor) return;
    if (narrow.matches) {
      if (shortcut.parentElement !== anchor) anchor.append(shortcut);
    } else if (shortcut.nextElementSibling !== anchor) anchor.before(shortcut);
  }
  narrow.addEventListener('change', placeShortcut);
  const missingStudents = e => roster(e).filter(s => !['已录入','有效零分','缺考'].includes(status(s,e)));
  const strip = document.createElement('div');
  strip.id = 'p-strip';
  let sequence = null;
  function stopSequence() {
    if (!sequence) return;
    const group = sequence.group;
    sequence = null;
    view.classList.remove('p-seq');
    strip.remove();
    shortcut.hidden = false;
    group.classList.remove('p-current');
    if (group.isConnected) applyFilter(group,'全部');
  }
  function nextEntry() {
    const e = exam();
    if (!e || gk2.page !== 'exams') return;
    const available = missingStudents(e).map(s => s.id);
    const ids = sequence?.ids || available;
    const start = sequence ? ids.indexOf(sequence.student) + 1 : 0;
    const student = ids.slice(start).concat(ids.slice(0,start)).find(id => available.includes(id));
    stopSequence();
    if (!student) return sync();
    const card = document.getElementById('e-card-' + e.id);
    const row = card && rowsInGroup(card).find(r => r.dataset.gk2EntryStudent === student);
    if (!row) return locate(student);
    const group = row.closest('.gk2-entry-class-group');
    sequence = { ids, student, group, scope: contextStamp() };
    strip.innerHTML = '<b>连续补录</b><progress max="'+ids.length+'"></progress><span aria-live="polite"></span>'+
      btn('stopEntry','退出')+btn('nextEntry','下一位 →','p-primary');
    group.before(strip);
    group.classList.add('p-current');
    view.classList.add('p-seq');
    applyFilter(group,'定位',student);
    sync();
    document.activeElement.closest('.score-cell')?.scrollIntoView({block:'nearest',inline:'nearest'});
    strip.scrollIntoView({block:'nearest'});
  }
  view.addEventListener('focusin', event => {
    if (!event.target.matches('.score-input')) return;
    const cell = event.target.closest('td');
    const shell = cell.closest('.gk2-sticky-table-shell') || cell.closest('table');
    for (const head of $$('thead', shell)) head.rows[0]?.cells[cell.cellIndex]?.classList.add('p-col');
  });
  view.addEventListener('focusout', () => $$('.p-col',view).forEach(el=>el.classList.remove('p-col')));
  function sync() {
    if (!window.app?.ui || !window.gk2Policy?.auth()) return;
    let e = exam();
    if (sequence && (gk2.page !== 'exams' || sequence.scope !== contextStamp() || !sequence.group.isConnected)) stopSequence();
    shortcut.hidden = !e || !!sequence;
    if (!e) {
      bar.parentElement?.classList.remove('tt-pending');
      $('.tt-check', bar).textContent = '录入检查';
      return;
    }
    if (gk2.page === 'exams' && !$('.tt-entry-note', bar))
      bar.insertAdjacentHTML(
        'beforeend',
        '<span class="tt-entry-note">点击姓名旁圆点标记缺考 · 空白未录，0 为有效分</span>',
      );
    if (gk2.page !== 'exams') $('.tt-entry-note', bar)?.remove();
    const jlpt = !!gk2JLPT.ruleForExam(e);
    for (const action of ['focus', 'forecast', 'reports'])
      bar.querySelector('[data-tt="' + action + '"]').hidden = jlpt;
    const missing = missingStudents(e), n = missing.length;
    $('#tt-menu summary')?.setAttribute('data-count', n);
    if (gk2.page === 'exams') {
      placeShortcut();
      shortcut.textContent = n ? '待补录 ' + n + ' 人' : '录入检查 ✓';
      if (sequence) {
        const count = sequence.ids.length;
        const remaining = new Set(missing.map(s => s.id));
        const completed = sequence.ids.filter(id => !remaining.has(id)).length;
        $('progress', strip).value = completed;
        $('span', strip).textContent = '已完成 ' + completed + ' / ' + count;
        $('[data-tt="nextEntry"]', strip).textContent = completed === count ? '完成' : '下一位 →';
      }
    }
    bar.parentElement?.classList.toggle('tt-pending', n > 0);
    $('.tt-check', bar).textContent = '录入检查' + (n ? ' · ' + n : ' ✓');
  }
  function history(e) {
    return data()
      .exams.filter(
        (x) =>
          x.grade === e.grade &&
          x.date &&
          x.date < e.date &&
          x.maxTotal > 0 &&
          !x.archivedAt &&
          !gk2JLPT.ruleForExam(x) &&
          roster(x).length,
      )
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-4);
  }
  function model(e, students = roster(e)) {
    const past = history(e);
    return students.map((s) => {
      let r = rec(s, e),
        ok = valid(r, e),
        score = ok ? Number(r.total) : null,
        rate = ok ? (100 * score) / e.maxTotal : null;
      const rates = past.map((x) => {
          let q = rec(s, x);
          return valid(q, x) ? (100 * q.total) / x.maxTotal : null;
        }),
        comparable = rates.filter((x) => x != null);
      const delta = ok && rates.at(-1) != null ? rate - rates.at(-1) : null;
      const parts = ok
        ? e.types
            .filter((t) => t.max > 0 && gk2Statistics.typeValue(r, e, t).valid)
            .map((t) => ({ name: t.name, v: (r.details[t.name] / t.max) * 100 }))
            .sort((a, b) => a.v - b.v)
        : [];
      const tags = [],
        trend = [...rates.slice(-2), rate];
      if (ok) {
        if (score < e.maxTotal * 0.6 && score >= e.maxTotal * 0.53) tags.push('冲刺及格');
        if (score < e.maxTotal * 0.8 && score >= e.maxTotal * 0.73) tags.push('冲刺优秀');
        if (trend.length === 3 && trend.every((v) => v != null)) {
          if (trend[0] > trend[1] && trend[1] > rate) tags.push('连续退步');
          if (trend[0] < trend[1] && trend[1] < rate) tags.push('持续进步');
        }
        if (parts.length && parts.at(-1).v - parts[0].v >= 20) tags.push('题型偏弱');
        if (comparable.length >= 2 && Math.max(...comparable, rate) - Math.min(...comparable, rate) >= 15)
          tags.push('成绩波动');
      }
      return { s, r, ok, score, rate, parts, tags, delta, comparable };
    });
  }
  function context(e) {
    return note(
      esc(e.name) +
        '　·　' +
        esc([...(focus().campuses || []), ...(focus().tClasses || [])].join(' · ') || '当前全部班级') +
        '　·　满分 ' +
        esc(e.maxTotal),
    );
  }
  function rowsInGroup(g) {
    return $$('tr[data-gk2-entry-student]', g);
  }
  function applyFilter(g, value, id) {
    const e = exam();
    g.open = true;
    g.dataset.ttFilter = value;
    let first;
    for (const row of rowsInGroup(g)) {
      const sid = row.dataset.gk2EntryStudent;
      const show = id ? sid === id : value === '全部' || gk2.scoreState(store().getScore(sid, e.id), e) === value;
      row.classList.toggle('tt-hide', !show);
      if (show && !first) first = row;
    }
    $$('[data-tt-state]', g).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ttState === value)));
    $('.tt-return', g)?.remove();
    if (value !== '全部') $('summary', g).insertAdjacentHTML('beforeend', btn('all', '显示全部', 'tt-return'));
    const absent = $('.gk2-entry-absent-toggle', g);
    if (absent && value === '缺考' && absent.getAttribute('aria-expanded') !== 'true') absent.click();
    if (absent && value !== '缺考' && absent.getAttribute('aria-expanded') === 'true') absent.click();
    $('.gk2-entry-stats', g)?.classList.toggle('tt-stats-hidden', value !== '全部');
    if (first) {
      first.scrollIntoView({ block: 'nearest' });
      let input = $$('input.score-input:not([disabled])', first).find(
        (i) => i.dataset.type !== 'estimated' && !i.value,
      );
      if (input && value !== '全部') input.focus({ preventScroll: true });
    }
  }
  function revealSearchMatch(row) {
    if (sequence) stopSequence();
    const group = row.closest('details.gk2-entry-class-group');
    if (group && row.classList.contains('tt-hide')) applyFilter(group, '全部');
  }
  function locate(id) {
    stopSequence();
    dialog.close();
    if (gk2.page !== 'exams') gk2.navigate('exams');
    let attempts = 0;
    function find() {
      let row = $$('#view-exams tr[data-gk2-entry-student]').find(
        (r) =>
          r.dataset.gk2EntryStudent === id && r.closest('[id^="e-card-"]')?.id === 'e-card-' + gk2.entryExamId,
      );
      if (row) applyFilter(row.closest('details.gk2-entry-class-group'), '定位', id);
      else if (++attempts < 30) requestAnimationFrame(find);
      else modal('未找到学生', note('请检查录入页的考试、班级与搜索条件。'), btn('close', '关闭'), true);
    }
    find();
  }
  function check() {
    const e = exam(),
      list = roster(e),
      issues = [], reminders = [];
    let complete = 0,
      absent = 0,
      pending = 0;
    for (const s of list) {
      const r = rec(s, e),
        st = status(s, e);
      if (st === '缺考') {
        absent++;
        continue;
      }
      let msg = [];
      if (valid(r, e)) complete++;
      else {
        pending++;
        msg.push(
          st === '部分录入'
            ? '缺少' +
                e.types
                  .filter((t) => !gk2Statistics.typeValue(r, e, t).valid)
                  .map((t) => t.name)
                  .join('、')
            : st,
        );
      }
      if (st === '有效零分') msg.push('有效零分，请核对');
      if (!r?.estimatedTotal && !gk2JLPT.ruleForExam(e)) msg.push('未设目标');
      if (
        r &&
        e.types.every((t) => gk2Statistics.typeValue(r, e, t).valid) &&
        Math.abs(e.types.reduce((n, t) => n + Number(r.details[t.name]), 0) - r.total) > 0.11
      )
        msg.push('合计与总分不符');
      if (msg.length)
        (valid(r,e) ? reminders : issues).push([
          name(s),
          esc(classLabel(s, e)),
          esc(msg.join(' · ')),
          btn('locate:' + s.id, valid(r, e) ? '核对' : '去补录', valid(r, e) ? 'tt-link p-check' : 'tt-link'),
        ]);
    }
    modal(
      '录入检查',
      context(e) +
        metrics([
          ['应考', list.length],
          ['完整录入', complete],
          ['缺考', absent],
          ['待补录', pending],
        ]) +
        note('完整录入包含有效零分。未设目标仅作提示，不影响实考统计。') +
        (issues.length ? '<h3>待补录 · '+issues.length+'</h3>'+table(['姓名','班级','缺失项目','操作'], issues) : empty('本次成绩已录入完整。'))+
        (reminders.length ? '<h3>建议核对 · '+reminders.length+'</h3>'+table(['姓名','班级','提示','操作'],reminders) : ''),
      btn('analysis', '查看分析')+(pending?'<button class="tt-btn tt-primary" id="p-start" data-tt="startEntry">连续补录 · '+pending+' 人 →</button>':''),
    );
  }
  function metrics(items) {
    return (
      '<div class="tt-metrics">' +
      items.map(([k, v]) => '<div>' + esc(k) + '<strong>' + esc(v) + '</strong></div>').join('') +
      '</div>'
    );
  }
  const tabs = (items, current, act) =>
    '<div class="tt-tabs">' +
    items.map((k) => btn(act + ':' + k, k, k === current ? 'tt-on' : '')).join('') +
    '</div>';
  function watch() {
    const e = exam(),
      all = model(e).filter((x) => x.ok),
      list = all.filter((x) =>
        filter === '已关注' ? selected.has(x.s.id) : filter === '全部' ? x.tags.length : x.tags.includes(filter),
      );
    modal(
      '重点关注',
      context(e) +
        tabs(
          ['全部', '冲刺及格', '冲刺优秀', '连续退步', '题型偏弱', '成绩波动', '持续进步', '已关注'],
          filter,
          'tag',
        ) +
        note(
          '关注标记保存在本机当前账号。冲刺范围为达线前 7 个百分点。连续变化看最近三次，题型差距达 20 个百分点、历次波动达 15 个百分点时提示。',
        ) +
        (list.length
          ? table(
              ['姓名', '实考', '较上次（百分点）', '关注原因', '跟进'],
              list.map((x) => [
                name(x.s),
                fmt(x.score),
                signed(x.delta),
                esc(
                  x.tags.map((t) => (t === '题型偏弱' ? x.parts[0].name + '偏弱' : t)).join(' · ') || '手动关注',
                ),
                btn(
                  'mark:' + x.s.id,
                  selected.has(x.s.id) ? '已关注' : '＋ 关注',
                  selected.has(x.s.id) ? 'tt-on' : '',
                ),
              ]),
            )
          : empty('本组暂无学生。')),
      btn('tutor', '生成辅导名单', 'tt-primary'),
    );
  }
  let forecastFilter = '全部';
  let reviewRecords = new Map(),
    reviewNote = '';
  async function review(e) {
    modal('估分复盘', note('正在核对考前记录…'));
    const pending = $('section', dialog).firstChild;
    let result;
    try {
      result = await app.ui.readStudyForecastReview();
    } catch (error) {
      if (dialog.open && pending.isConnected)
        modal('估分复盘', note('无法读取考前记录。' + esc(error.message)), btn('forecast', '重试'), true);
      return;
    }
    if (!dialog.open || !pending.isConnected) return;
    if (!result || openedFor !== contextStamp() || exam()?.id !== e.id) {
      dialog.close();
      return;
    }
    reviewNote = result.note;
    reviewRecords = new Map(result.pairs.filter((p) => p.exam === e.id).map((p) => [p.id, p.band]));
    feedback();
  }
  function feedback() {
    const e = exam(),
      all = model(e).map((x) => {
        const [lo, hi] = reviewRecords.get(x.s.id) || [];
        const verdict = !x.ok
          ? '待实考'
          : lo == null
            ? '无考前记录'
            : x.score < lo
              ? '低于区间'
              : x.score > hi
                ? '超出区间'
                : '区间内';
        return { ...x, lo, hi, verdict };
      }),
      sample = all.filter((x) => x.ok && x.lo != null),
      n = (v) => sample.filter((x) => x.verdict === v).length;
    const list = all.filter((x) => forecastFilter === '全部' || x.verdict === forecastFilter);
    modal(
      '估分复盘',
      context(e) +
        metrics([
          ['可比学生', sample.length],
          ['区间命中率', sample.length ? fmt((n('区间内') / sample.length) * 100) + '%' : '—'],
          ['超出区间', n('超出区间')],
          ['低于区间', n('低于区间')],
        ]) +
        note(esc(reviewNote) + ' 仅计入本场考试前已保存且同卷型的匹配记录。') +
        tabs(['全部', '低于区间', '区间内', '超出区间', '无考前记录', '待实考'], forecastFilter, 'verdict') +
        (list.length
          ? table(
              ['姓名', '教师目标', '考前参考区间', '实际得分', '复盘结果'],
              list.map((x) => [
                name(x.s),
                esc(x.r?.estimatedTotal || '—'),
                x.lo == null ? '—' : esc(x.lo) + ' – ' + esc(x.hi),
                fmt(x.score),
                '<strong class="' +
                  (x.verdict === '低于区间' ? 'tt-down' : x.verdict === '超出区间' ? 'tt-up' : '') +
                  '">' +
                  x.verdict +
                  '</strong>',
              ]),
            )
          : empty('当前范围没有符合条件的学生。')),
      btn('focus', '查看重点关注', 'tt-primary'),
    );
  }
  function typeRates(e, list) {
    return e.types
      .map((t) => {
        const rows = list.filter((x) => gk2Statistics.typeValue(x.r, e, t).valid);
        return { t, rows, v: avg(rows.map((x) => (x.r.details[t.name] / t.max) * 100)) };
      })
      .filter((x) => x.v != null)
      .sort((a, b) => a.v - b.v);
  }
  function reports() {
    const e = exam(),
      list = model(e).filter((x) => x.ok),
      rates = typeRates(e, list);
    let html = '',
      pick = '';
    if (!list.length) html = empty('暂无完整实考成绩。');
    else if (report === '班级讲评') {
      html =
        metrics([
          ['有效实考', list.length + ' 人'],
          ['平均分', fmt(avg(list.map((x) => x.score)))],
          ['及格率', fmt((list.filter((x) => x.rate >= 60).length / list.length) * 100) + '%'],
          ['优秀率', fmt((list.filter((x) => x.rate >= 80).length / list.length) * 100) + '%'],
        ]) +
        '<h3>题型表现</h3>' +
        table(
          ['题型', '满分', '平均得分率', '有效人数'],
          rates.map((x) => [esc(x.t.name), esc(x.t.max), fmt(x.v) + '%', x.rows.length]),
        ) +
        note(
          '按完整实考统计。' +
            (rates.length ? '优先讲评' + esc(rates[0].t.name) + '，可结合典型失分题安排订正。' : ''),
        );
    } else if (report === '辅导名单') {
      const group = list
        .filter((x) => selected.has(x.s.id) || x.tags.length)
        .sort((a, b) => Number(selected.has(b.s.id)) - Number(selected.has(a.s.id)));
      html =
        note('已手动关注的学生排在前面，随后列出符合关注条件的学生。') +
        table(
          ['姓名', '班级', '实考', '关注原因', '建议复习'],
          group.map((x) => [
            esc(x.s.name),
            esc(classLabel(x.s, e)),
            x.score,
            esc((selected.has(x.s.id) ? '已关注 · ' : '') + x.tags.join('、')),
            esc(x.parts[0]?.name || '—'),
          ]),
        );
    } else {
      const x = list.find((x) => x.s.id === student) || list[0];
      student = x.s.id;
      pick =
        '<select id="tt-student" aria-label="选择个人报告学生">' +
        list
          .map(
            (y) =>
              '<option value="' +
              esc(y.s.id) +
              '" ' +
              (y === x ? 'selected' : '') +
              '>' +
              esc(y.s.name + ' · ' + classLabel(y.s, e)) +
              '</option>',
          )
          .join('') +
        '</select>';
      html =
        '<h3>' +
        esc(x.s.name) +
        '　' +
        esc(classLabel(x.s, e)) +
        '</h3>' +
        metrics([
          ['实际得分', x.score],
          ['教师目标', x.r.estimatedTotal || '—'],
          ['距目标', x.r.estimatedTotal ? signed(x.score - x.r.estimatedTotal) : '—'],
          ['较上次（百分点）', signed(x.delta)],
        ]) +
        table(
          ['题型', '得分', '得分率'],
          x.parts.map((t) => [esc(t.name), esc(x.r.details[t.name]), fmt(t.v) + '%']),
        ) +
        note('历次得分率　' + [...x.comparable, x.rate].map((v) => fmt(v) + '%').join(' → ')) +
        note(x.parts.length ? '建议优先复习' + esc(x.parts[0].name) + '，整理本次错题并完成订正。' : '');
    }
    modal(
      '教学报告',
      tabs(['班级讲评', '辅导名单', '个人报告'], report, 'report') +
        pick +
        '<article id="tt-paper"><h2>' +
        report +
        '</h2>' +
        context(e) +
        html +
        '</article>',
      list.length ? btn('print', '打印 / 存为 PDF', 'tt-primary') : '',
    );
  }
  function insight(x, e) {
    const t = e.types.find((t) => x.title === '关注' + t.name + '表现'),
      pass = /及格线|合格分/.test(x.title),
      list = model(e, x.rows),
      byChange = x.title.includes('变化');
    if (t) list.sort((a, b) => a.r.details[t.name] - b.r.details[t.name]);
    else if (pass)
      list.sort((a, b) => Math.abs(a.score - e.maxTotal * 0.6) - Math.abs(b.score - e.maxTotal * 0.6));
    else if (byChange) list.sort((a, b) => (a.delta ?? Infinity) - (b.delta ?? Infinity));
    else list.sort((a, b) => a.score - b.score);
    const col = t ? t.name + ' / ' + t.max : pass ? '距及格线' : byChange ? '变化（百分点）' : '得分率';
    const reason = t
      ? '按' + t.name + '得分从低到高'
      : pass
        ? '按与及格线的距离从近到远'
        : byChange
          ? '按得分率变化从低到高'
          : '按总分从低到高';
    modal(
      x.title,
      note(esc(e.name) + ' · ' + esc(reason) + '，点击姓名查看档案。') +
        table(
          ['学生', '班级', col, '总分', ...e.types.filter((k) => k !== t).map((k) => k.name)],
          list.map((a) => [
            name(a.s),
            esc(classLabel(a.s, e)),
            '<strong class="tt-key">' +
              (t
                ? fmt(a.r.details[t.name])
                : pass
                  ? signed(a.score - e.maxTotal * 0.6)
                  : byChange
                    ? signed(a.delta)
                    : fmt(a.rate) + '%') +
              '</strong>',
            fmt(a.score),
            ...e.types.filter((k) => k !== t).map((k) => fmt(a.r?.details?.[k.name])),
          ]),
        ),
      btn('focus', '重点关注', 'tt-primary'),
    );
  }
  function dashboard(hist, eligible) {
    const snap = gk2.snapshot;
    $$('.tt-card').forEach((n) => n.remove());
    if (!snap) return;
    const { exam: e, all } = snap,
      one = new Set(all.map((s) => classLabel(s, e))).size === 1;
    sync();
    if (!one || gk2JLPT.ruleForExam(e)) return;
    const full = model(e, all),
      list = full.filter((x) => x.ok),
      sorted = list.filter((x) => x.delta != null).sort((a, b) => b.delta - a.delta),
      rates = typeRates(
        e,
        full.filter((x) => x.r && !x.r.examAbsent && !x.r.isEstimated),
      );
    const add = (id, title, link, label, body, foot) => {
      const n = document.createElement('div');
      n.className = 'tt-card';
      n.innerHTML =
        '<div class="tt-title"><b>' +
        title +
        '</b>' +
        btn(link, label + ' →', 'tt-link') +
        '</div><div class="tt-rows">' +
        body +
        '</div><small>' +
        foot +
        '</small>';
      $('#ov-card-' + id).append(n);
    };
    const top = [
      ...sorted.filter((x) => x.delta > 0).slice(0, 2),
      ...sorted
        .filter((x) => x.delta < 0)
        .slice(-2)
        .reverse(),
    ];
    add(
      'avg',
      '学生进退步',
      'changes',
      '全部变化',
      top
        .map(
          (x) =>
            '<div>' +
            name(x.s) +
            '<span>' +
            fmt(x.score) +
            ' 分</span><strong class="' +
            (x.delta >= 0 ? 'tt-up' : 'tt-down') +
            '">' +
            signed(x.delta) +
            '</strong></div>',
        )
        .join('') || empty('暂无可比变化'),
      '较上次得分率变化 · 单位为百分点',
    );
    const last = hist.filter((x) => x.date < e.date).at(-1),
      past = last ? eligible(last).map((s) => ({ rate: (100 * s.rec.total) / last.maxTotal })) : [];
    const bands = [
      ['优秀', 80, 101, '#6498d0'],
      ['良好', 60, 80, '#62b99d'],
      ['待提高', 40, 60, '#f2b748'],
      ['困难', 0, 40, '#e88983'],
    ];
    add(
      'dist',
      '成绩分段',
      'bands',
      '分段明细',
      bands
        .map(([label, lo, hi, color], i) => {
          const count = (l) => l.filter((x) => x.rate >= lo && x.rate < hi).length,
            v = count(list);
          return (
            '<div>' +
            btn('band:' + i, label, 'tt-link') +
            '<i><em style="background:' +
            color +
            ';width:' +
            (v / Math.max(list.length, 1)) * 100 +
            '%"></em></i><b>' +
            v +
            ' 人</b><span>' +
            (past.length ? signed(v - count(past)) : '—') +
            '</span></div>'
          );
        })
        .join(''),
      '右列为较上次人数变化 · 按满分比例划分',
    );
    add(
      'heatmap',
      '题型强弱',
      'weak',
      '薄弱项',
      rates
        .map(
          ({ t, v }, i) =>
            '<div>' +
            btn('type:' + e.types.indexOf(t), esc(t.name), 'tt-link') +
            '<i><em style="background:' +
            ['#e6a045', '#80a4d4', '#6a93cd', '#48af99'][Math.min(i, 3)] +
            ';width:' +
            v +
            '%"></em></i><b>' +
            fmt(v) +
            '%</b></div>',
        )
        .join('') || empty('暂无有效题型成绩'),
      '按得分率升序 · 点击题型查看学生',
    );
    const chart = echarts.getInstanceByDom($('#chart-ov-trend'));
    if (chart && list.length) {
      const series = chart.getOption().series;
      if (series.length > 1) {
        const targets = hist.map((x) =>
          avg(
            eligible(x)
              .map((s) => s.rec)
              .filter((r) => valid(r, x) && r.estimatedTotal > 0)
              .map((r) => (100 * r.estimatedTotal) / x.maxTotal),
          ),
        );
        const actual = hist.map((x) =>
          avg(
            eligible(x)
              .map((s) => s.rec)
              .filter((r) => valid(r, x))
              .map((r) => (100 * r.total) / x.maxTotal),
          ),
        );
        if (series[0].data.length === hist.length)
          chart.setOption(
            {
              tooltip: {
                formatter: (points) =>
                  esc(points[0]?.axisValue) +
                  '<br>' +
                  points
                    .map(
                      (p) =>
                        esc(p.seriesName) + '　' + (p.value == null || p.value === '-' ? '—' : esc(p.value) + '%'),
                    )
                    .join('<br>'),
              },
              series: [
                {
                  name: '本班得分率',
                  type: 'line',
                  data: actual.map((v) => (v == null ? null : +v.toFixed(1))),
                  smooth: 0.22,
                  itemStyle: { color: '#547ec1' },
                  lineStyle: { width: 3, type: 'solid', color: '#547ec1' },
                },
                {
                  name: '教师目标',
                  type: 'line',
                  data: targets.map((v) => (v == null ? null : +v.toFixed(1))),
                  smooth: 0.22,
                  itemStyle: { color: '#db982d' },
                  lineStyle: { width: 2, type: 'dashed', color: '#db982d' },
                },
              ],
              yAxis: { min: 0, max: 100, axisLabel: { formatter: '{value}%' } },
            },
            { replaceMerge: ['series'] },
          );
      }
    }
  }
  const guides = [
    [
      '选择班级',
      '用顶部校区、年级和班级筛选查看任教范围。选中一个班级可查看学生进退步，选择多个班级可对比班级表现。',
      'workbench',
    ],
    ['新建考试', '进入录入，点击顶部加号设置考试、满分和题型。已有考试可以直接选择。', 'exams'],
    [
      '录入与补录',
      '点击状态标签筛选学生，点击姓名旁圆点切换缺考。Enter 或 Tab 连续录入，Excel 粘贴先预览。空白表示未录入，0 是有效分数。',
      'exams',
    ],
    [
      '查看分析',
      '在考情中点击题型或数据依据定位学生，再用重点关注、估分复盘和教学报告安排后续辅导。',
      'workbench',
    ],
  ];
  function guide() {
    let [title, txt] = guides[guideIndex];
    modal(
      '使用引导　' + (guideIndex + 1) + ' / 4',
      '<h3>' + title + '</h3>' + note(txt),
      btn('close', '跳过') +
        (guideIndex ? btn('back', '上一步') : '') +
        btn('next', guideIndex === 3 ? '回到考情' : '下一步', 'tt-primary'),
      true,
    );
  }
  function action(raw, el) {
    const [a, ...rest] = raw.split(':');
    const id = rest.join(':');
    const e = exam();
    if (!gk2Policy.auth() || (dialog.open && openedFor !== contextStamp())) {
      dialog.close();
      return;
    }
    if (e && gk2JLPT.ruleForExam(e) && ['reports', 'focus', 'forecast'].includes(a)) return;
    if (!e && ['check', 'focus', 'forecast', 'reports', 'clear', 'import'].includes(a)) {
      modal('暂无考试', note('请先选择或新建考试。'), btn('close', '知道了'), true);
      return;
    }
    switch (a) {
      case 'close':
        dialog.close();
        break;
      case 'all':
        applyFilter(el.closest('details'), '全部');
        break;
      case 'targets':
        el.textContent = view.classList.toggle('p-target') ? '收起教师目标分' : '显示教师目标分';
        window.dispatchEvent(new Event('resize'));
        break;
      case 'startEntry':
        dialog.close();
        if (gk2.page !== 'exams') gk2.navigate('exams');
        requestAnimationFrame(nextEntry);
        break;
      case 'nextEntry':
        nextEntry();
        break;
      case 'stopEntry':
        stopSequence();
        sync();
        break;
      case 'check':
        stopSequence();
        check();
        break;
      case 'locate':
        locate(id);
        break;
      case 'profile':
        dialog.close();
        app.ui.openStudentProfile(id, el);
        break;
      case 'analysis':
        dialog.close();
        gk2.navigate('analysis');
        break;
      case 'focus':
        selected = readSelection();
        filter = '全部';
        watch();
        break;
      case 'tag':
        filter = id;
        watch();
        break;
      case 'mark':
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        localStorage.setItem(key(), JSON.stringify([...selected]));
        watch();
        break;
      case 'forecast':
        forecastFilter = '全部';
        review(e);
        break;
      case 'verdict':
        forecastFilter = id;
        feedback();
        break;
      case 'reports':
      case 'tutor':
      case 'report':
        selected = readSelection();
        report = id || (a === 'tutor' ? '辅导名单' : '班级讲评');
        reports();
        break;
      case 'print':
        window.print();
        break;
      case 'changes':
        insight({ title: '得分率变化', rows: roster(e).filter((s) => valid(rec(s, e), e)) }, e);
        break;
      case 'weak':
      case 'type': {
        const rates = typeRates(
          e,
          model(e).filter((x) => x.r && !x.r.examAbsent && !x.r.isEstimated),
        );
        const v = id ? rates.find((x) => x.t === e.types[id]) : rates[0];
        if (v) insight({ title: '关注' + v.t.name + '表现', rows: v.rows.map((x) => x.s) }, e);
        else modal('题型表现', empty('暂无题型数据'));
        break;
      }
      case 'bands':
      case 'band': {
        let list = model(e).filter((x) => x.ok);
        if (id) list = list.filter((x) => x.rate >= [80, 60, 40, 0][id] && x.rate < [101, 80, 60, 40][id]);
        insight(
          { title: id ? ['优秀', '良好', '待提高', '困难'][id] + '分段' : '分段明细', rows: list.map((x) => x.s) },
          e,
        );
        break;
      }
      case 'import':
        modal(
          '导入成绩',
          note('选择导入到当前考试，或新建、合并考试。') +
            btn('upload', '更新当前考试', 'tt-primary') +
            btn('merge', '新建 / 合并考试'),
          '',
          true,
        );
        break;
      case 'upload':
        dialog.close();
        document.getElementById('file-import-exam-' + e.id).click();
        break;
      case 'merge':
        dialog.close();
        app.ui.openImportExamModal();
        break;
      case 'clear': {
        const groups = $$('.gk2-entry-class-group', document.getElementById('e-card-' + e.id));
        modal(
          '选择要清空的班级',
          note('即将清空「' + esc(e.name) + '」中所选班级的成绩，请核对班级。') +
            groups
              .map((g) => btn('clearGroup:' + g.id, esc(g.dataset.campus + ' · ' + g.dataset.teachingClass)))
              .join(''),
          '',
          true,
        );
        break;
      }
      case 'clearGroup':
        dialog.close();
        document.getElementById(id)?.querySelector('.gk2-entry-class-clear')?.click();
        break;
      case 'guide':
        guideIndex = 0;
        guide();
        break;
      case 'back':
      case 'next':
        guideIndex += a === 'next' ? 1 : -1;
        dialog.close();
        gk2.navigate(guides[guideIndex]?.[2] || 'workbench');
        if (guideIndex < 4) guide();
        else localStorage.setItem('gk2_tools_guide_v1', '1');
        break;
    }
  }
  document.addEventListener(
    'click',
    (ev) => {
      const b = ev.target.closest('[data-tt],[data-tt-state]');
      if (!b) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (bar.contains(b)) gk2Disclosure.setMenu(bar.closest('details'), false);
      if (sequence && b.dataset.ttState) return;
      if (b.dataset.ttState)
        applyFilter(b.closest('details'), b.getAttribute('aria-pressed') === 'true' ? '全部' : b.dataset.ttState);
      else action(b.dataset.tt, b);
    },
    true,
  );
  document.addEventListener('keydown', (ev) => {
    if (ev.target.matches('[data-tt-state]') && ['Enter', ' '].includes(ev.key)) {
      ev.preventDefault();
      ev.target.click();
    }
  });
  dialog.addEventListener('change', (ev) => {
    if (ev.target.id === 'tt-student') {
      student = ev.target.value;
      reports();
    }
  });
  window.gk2TeacherTools = { action, insight, dashboard, sync, mount, revealSearchMatch };
  document.addEventListener('input', (ev) => {
    if (ev.target.matches('#view-exams input.score-input')) {
      clearTimeout(window.gk2ToolsTimer);
      window.gk2ToolsTimer = setTimeout(sync, 450);
    }
  });

  window.addEventListener('load', () => {
    setTimeout(() => {
      sync();
      if (!localStorage.getItem('gk2_tools_guide_v1')) {
        $('[data-tt=guide]', bar).classList.add('tt-on');
        localStorage.setItem('gk2_tools_guide_v1', '1');
      }
    }, 500);
  });
})();
