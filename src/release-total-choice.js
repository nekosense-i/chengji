/* Keep the adopted total explicit; changes apply only to the selected record. */
(() => {
 UI.prototype.scoreTotalExplanation=function(record,exam){
  const sum=this._calculateExamEntryTotal(record,exam),mode=record._totalMode==='manual-v1'?'人工总分':record._totalMode==='details-v1'?'分项合计':'历史总分';
  return '采用'+mode+' '+(record.total??'未录')+(Math.abs((record.total??0)-sum)>.11?'；分项合计 '+sum+'（有差异）':'');
 };
 UI.prototype.chooseScoreTotal=function(studentId,examId){
  const record=this.store.getScore(studentId,examId),exam=this.store.state.data.exams.find(e=>e.id===examId);if(!record||!exam||!window.gk2Policy.studentForExam(this.store.state.data.students.find(s=>s.id===studentId),exam))return;
  const dialog=document.createElement('dialog');dialog.className='gk2-drill';dialog.style.background='var(--surface-1, #fff)';dialog.setAttribute('aria-label','采用的总分');
  dialog.innerHTML='<header><h3>采用的总分</h3><button type="button" data-close>取消</button></header><div class="gk2-drill-body"><p data-explanation></p><label>计算方式<select data-mode><option value="details-v1">使用分项合计</option><option value="manual-v1">指定人工总分</option></select></label><label>人工总分<input type="number" min="0" step="0.01" data-total></label><p>人工总分与分项合计不同时会显示差异；统计和排名采用这里确认的总分。</p><p role="status"></p><button type="button" data-save>确认当前学生总分</button></div>';
  const original=JSON.stringify(record),auth=JSON.stringify(window.__gakutenAuth.getAuth());dialog.querySelector('[data-explanation]').textContent=this.scoreTotalExplanation(record,exam);dialog.querySelector('[data-mode]').value=record._totalMode==='manual-v1'?'manual-v1':'details-v1';dialog.querySelector('[data-total]').value=record.total??'';
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.querySelector('[data-save]').onclick=()=>{if(auth!==JSON.stringify(window.__gakutenAuth.getAuth())||original!==JSON.stringify(this.store.getScore(studentId,examId))){dialog.querySelector('[role=status]').textContent='成绩或账号已变化，请重新打开核对。';return;}const mode=dialog.querySelector('[data-mode]').value,input=dialog.querySelector('[data-total]').value,total=mode==='manual-v1'?Number(input):this._calculateExamEntryTotal(record,exam);if(input.trim()===''&&mode==='manual-v1'||!Number.isFinite(total)||total<0||total>exam.maxTotal){dialog.querySelector('[role=status]').textContent='请输入满分范围内的有效总分。';return;}this.store.pushSnapshot();record.total=total;record._totalMode=mode;record._ts=Date.now();record._fieldTs||={};record._fieldTs.__total=record._ts;this.store.markAsUnsaved();this.store.save();dialog.close();this.renderExamTables(examId);window.gk2SynchronizeTeacherGrades?.();};
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();
 };
 function updateChoice(ui,note,record,exam){
  note.title=note.textContent=ui.scoreTotalExplanation(record,exam);
  note.classList.toggle('p-match',record._totalMode!=='manual-v1'&&Math.abs(record.total-ui._calculateExamEntryTotal(record,exam))<=.11);
 }
 const render=UI.prototype.renderExamTables;
 UI.prototype.renderExamTables=function(examId,...args){const result=render.call(this,examId,...args),exam=this.store.state.data.exams.find(e=>e.id===examId);if(!exam)return result;for(const record of this.store.state.data.scores.filter(s=>s.examId===examId&&!s.examAbsent)){const total=document.getElementById('t-'+record.studentId),cell=total?.closest('td');if(!cell)continue;let note=cell.querySelector('[data-total-choice]');if(!note){note=document.createElement('button');note.type='button';note.dataset.totalChoice='';note.className='gk2-link';Object.assign(note.style,{display:'block',whiteSpace:'normal',maxWidth:'160px',fontSize:'11px',lineHeight:'1.4'});cell.append(note);}updateChoice(this,note,record,exam);note.onclick=()=>this.chooseScoreTotal(record.studentId,examId);}return result;};
 const refresh=UI.prototype._refreshScoreStatusDot;
 UI.prototype._refreshScoreStatusDot=function(studentId,examId){const result=refresh.call(this,studentId,examId);const record=this.store.getScore(studentId,examId),exam=this.store.state.data.exams.find(e=>e.id===examId),note=document.getElementById('t-'+studentId)?.closest('td')?.querySelector('[data-total-choice]');if(note&&record&&exam)updateChoice(this,note,record,exam);return result;};
})();
