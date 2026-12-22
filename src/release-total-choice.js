/* Only an explicit confirmation changes the selected student's adopted total. */
(() => {
 const manualMode = 'manual-v1';
 UI.prototype.chooseScoreTotal = function(studentId, examId) {
  const {data} = this.store.state;
  const exam = data.exams.find(e => e.id === examId);
  const examSnapshot = JSON.stringify(exam);
  const table = document.getElementById('e-tables-' + examId);
  if (!exam || !table) return;
  const students = new Map(data.students.map(s => [s.id,s]));
  const dialog = document.createElement('dialog');
  dialog.className = 'gk2-drill gk2-total-dialog';
  dialog.setAttribute('aria-label','调整人工总分');
  dialog.innerHTML = `<header><h3>调整人工总分</h3><button type="button" data-close>取消</button></header>
   <div class="gk2-drill-body">
    <label>学生<select data-student><option value="">请选择学生</option></select></label>
    <p data-explanation></p>
    <label>计算方式<select data-mode><option value="details-v1">使用分项合计</option><option value="manual-v1">指定人工总分</option></select></label>
    <label hidden>人工总分<input type="number" min="0" step="0.01" data-total></label>
    <p data-tip hidden>统计和排名将采用人工总分。修改分项时，人工总分保持不变。</p>
    <p role="status"></p><button type="button" data-save>确认当前学生总分</button>
   </div>`;
  const find = selector => dialog.querySelector(selector);
  const picker = find('[data-student]'), mode = find('[data-mode]'), input = find('[data-total]');
  const save = find('[data-save]'), status = find('[role=status]');
  const auth = JSON.stringify(window.__gakutenAuth.getAuth());
  let original;
  for (const row of table.querySelectorAll('tr[data-gk2-entry-student]:not(.tt-hide)')) {
   const id = row.dataset.gk2EntryStudent, student = students.get(id);
   const score = this.store.getScore(id,examId);
   if (!student || !score || score.examAbsent || !window.gk2Policy.studentForExam(student,exam)) continue;
   const label = [student.name,student.teachingClass,student.adminClass].filter(Boolean).join(' · ');
   picker.add(new Option(label,id));
  }
  if (picker.options.length === 1) return Utils.msg('当前列表没有可调整的成绩，请先录入分项。');
  if (studentId) picker.value = studentId;
  input.max = exam.maxTotal;
  input.oninput = () => { status.textContent = ''; };
  mode.onchange = () => {
   const manual = mode.value === manualMode;
   input.parentElement.hidden = find('[data-tip]').hidden = !manual;
   status.textContent = '';
   save.disabled = !picker.value || (!manual && original?._totalMode !== manualMode && original?.total === this._calculateExamEntryTotal(original,exam));
   save.textContent = manual ? '确认使用人工总分' : '确认使用分项合计';
  };
  picker.onchange = () => {
   const score = picker.value && this.store.getScore(picker.value,examId);
   original = score ? structuredClone(score) : null;
   mode.disabled = !score;
   mode.value = score?._totalMode === manualMode ? manualMode : 'details-v1';
   input.value = score?._totalMode === manualMode ? score.total : '';
   find('[data-explanation]').textContent = score
    ? '当前总分 ' + score.total + '，分项合计 ' + this._calculateExamEntryTotal(score,exam)
    : '仅列出当前列表中已有成绩记录且未缺考的学生。';
   mode.onchange();
  };
  picker.onchange();
  find('[data-close]').onclick = () => dialog.close();
  save.onclick = () => {
   const record = this.store.getScore(picker.value,examId);
   if (!record || auth !== JSON.stringify(window.__gakutenAuth.getAuth()) ||
       JSON.stringify(original) !== JSON.stringify(record) ||
       examSnapshot !== JSON.stringify(this.store.state.data.exams.find(e => e.id === examId))) {
    status.textContent = '成绩、考试或账号已变化，请重新打开核对。';
    return;
   }
   const manual = mode.value === manualMode;
   const total = manual ? input.valueAsNumber : this._calculateExamEntryTotal(record,exam);
   if (!Number.isFinite(total) || total < 0 || total > exam.maxTotal || (manual && !input.validity.valid)) {
    status.textContent = '请输入 0 至 ' + exam.maxTotal + ' 之间的分数，最多两位小数。';
    return;
   }
   this.store.pushSnapshot();
   record.total = total;
   record._totalMode = mode.value;
   record._ts = Date.now();
   record._fieldTs ||= {};
   record._fieldTs.__total = record._ts;
   this.store.markAsUnsaved();
   this.store.save();
   dialog.close();
   this.renderExamTables(examId);
   window.gk2SynchronizeTeacherGrades?.();
  };
  dialog.addEventListener('close',() => dialog.remove(),{once:true});
  document.body.append(dialog);
  dialog.showModal();
 };

 function updateChoice(ui,record,exam) {
  const cell = document.getElementById('t-' + record.studentId)?.closest('td');
  if (!cell) return;
  let note = cell.querySelector('[data-total-choice]');
  const manual = record._totalMode === manualMode;
  const sum = ui._calculateExamEntryTotal(record,exam);
  const differs = Math.abs(record.total - sum) > .11;
  if (record.examAbsent || (!manual && !differs)) {
   note?.remove();
   return;
  }
  if (!note) {
   note = document.createElement('button');
   note.type = 'button';
   note.dataset.totalChoice = '';
   note.className = 'gk2-link';
   note.onclick = () => ui.chooseScoreTotal(record.studentId,exam.id);
   cell.append(note);
  }
  note.textContent = (manual ? '人工总分' : '历史总分') + (differs ? ' · 分项合计 ' + sum : '');
  note.title = '核对或恢复分项合计';
 }
 const render = UI.prototype.renderExamTables;
 UI.prototype.renderExamTables = function(examId,...args) {
  const result = render.call(this,examId,...args);
  const exam = this.store.state.data.exams.find(e => e.id === examId);
  if (exam) for (const score of this.store.state.data.scores) {
   if (score.examId === examId && !score.examAbsent) updateChoice(this,score,exam);
  }
  return result;
 };
 const refresh = UI.prototype._refreshScoreStatusDot;
 UI.prototype._refreshScoreStatusDot = function(studentId,examId) {
  const result = refresh.call(this,studentId,examId);
  const record = this.store.getScore(studentId,examId);
  const exam = this.store.state.data.exams.find(e => e.id === examId);
  if (record && exam) updateChoice(this,record,exam);
  return result;
 };
})();
