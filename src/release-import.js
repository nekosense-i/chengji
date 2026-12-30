/* Both Excel entry points stage changes before any write. */
(() => {
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const absent=v=>['缺考','缺','缺席','absent','/','-','——'].includes(String(v??'').trim().toLowerCase());
 const I=window.gk2Import={absent};
 // Legacy estimates cover every populated section. Retain untouched predictions
 // until the teacher replaces or clears each one, even across saves.
 I.confirmDetails=function(record,fields){
  if(!record.isEstimated)return;
  const pending=(record.estimatedFields ?? Object.keys(record.details))
   .filter(name=>record.details[name]!=null && record.details[name]!=='' && !fields.includes(name));
  if(pending.length)record.estimatedFields=pending;
  else {delete record.estimatedFields;record.isEstimated=false;}
 };
 I.scoreText=value=>Number.isFinite(Number(value))?Number(value).toFixed(1):'—';
 I.stage=function(headers,rows,exam,roster,scores){
  const errors=[],issues=[],updates=[],types=[],seen=new Set();
  if(!headers.includes('姓名'))errors.push('找不到“姓名”列。');
  for(const raw of headers){const m=String(raw??'').trim().match(/^(.+?)[(（](\d+(?:\.\d+)?)[)）]$/);if(!m)continue;const name=m[1].trim(),max=Number(m[2]);if(!(max>0)||types.some(t=>t.name===name)){errors.push(`题型“${name}”重复或满分无效。`);continue;}const old=exam.types.find(t=>t.name===name);if(old&&Number(old.max)!==max)errors.push(`“${name}”满分 ${max} 与当前考试 ${old.max} 不一致。请先核对题型设置。`);types.push({raw,name,max});}
  if(!types.length)errors.push('找不到“题型(满分)”格式的成绩列。');
  if(errors.length)return{errors,issues,updates,types:[]};
  const counts=new Map();rows.forEach(row=>{const name=String(row['姓名']??'').trim(),campus=String(row['校区']??'').trim(),cls=String(row['日语班']??'').trim();const key=JSON.stringify([name,campus,cls]);if(name)counts.set(key,(counts.get(key)||0)+1);});
  rows.forEach((row,index)=>{
   const name=String(row['姓名']??'').trim();if(!name)return;const prefix=`第 ${index+2} 行 · ${name}`,campus=String(row['校区']??'').trim(),cls=String(row['日语班']??'').trim();
   const matches=roster.filter(s=>s.name===name&&(!campus||[s.campus,s.examCampus].includes(campus))&&(!cls||[s.teachingClass,s.examClass].includes(cls)));
   if(matches.length!==1){issues.push(`${prefix}：${matches.length?'同名学生无法唯一确定，请补充校区/日语班':'在当前教学范围找不到匹配学生'}。`);return;}
   const student=matches[0];if(counts.get(JSON.stringify([name,campus,cls]))>1||seen.has(student.id)){issues.push(`${prefix}：同一学生有重复记录，请合并后重试。`);return;}seen.add(student.id);
   const old=scores.find(s=>s.studentId===student.id&&s.examId===exam.id),next=JSON.parse(JSON.stringify(old||{studentId:student.id,examId:exam.id,details:{},questionCounts:{},total:0,estimatedTotal:0,examAbsent:false}));next.details=next.details||{};next.questionCounts=next.questionCounts||{};next._fieldTs=next._fieldTs||{};
   const allAbsent=types.every(t=>absent(row[t.raw]))&&exam.types.every(type=>types.some(t=>t.name===type.name&&absent(row[t.raw])));let changed=0,bad=false;
   if(allAbsent){next.examAbsent=true;next.details={};next.questionCounts={};next.total=0;changed=1;}else{
    for(const t of types){const raw=String(row[t.raw]??'').trim();if(!raw)continue;const value=Number(raw);if(absent(raw)||!Number.isFinite(value)||value<0||value>t.max){issues.push(`${prefix}：“${t.name}”应为 0–${t.max} 的数字；整行暂不导入。`);bad=true;break;}next.details[t.name]=value;delete next.questionCounts[t.name];changed++;}
    next.examAbsent=false;if(next._totalMode!=='manual-v1'){next._totalMode='details-v1';next.total=exam.types.concat(types.filter(t=>!exam.types.some(old=>old.name===t.name))).reduce((sum,t)=>sum+(Number(next.details[t.name])||0),0);}
   }
   if(bad)return;if(!changed){issues.push(`${prefix}：成绩均为空，保留原记录。`);return;}
   const fields=allAbsent?[]:types.filter(t=>String(row[t.raw]??'').trim()!=='').map(t=>t.name);
   I.confirmDetails(next,fields);
   updates.push({student,old,next,absent:allAbsent,fields});
  });
  // If two differently labelled rows resolve to one student, reject all of that student's rows.
  const duplicates=new Set();const seenIds=new Set();rows.forEach(row=>{const name=String(row['姓名']??'').trim(),campus=String(row['校区']??'').trim(),cls=String(row['日语班']??'').trim();const matches=roster.filter(s=>s.name===name&&(!campus||[s.campus,s.examCampus].includes(campus))&&(!cls||[s.teachingClass,s.examClass].includes(cls)));if(matches.length===1){const id=matches[0].id;if(seenIds.has(id))duplicates.add(id);seenIds.add(id);}});
  return{errors,issues,updates:updates.filter(u=>!duplicates.has(u.student.id)),types:types.filter(t=>!exam.types.some(o=>o.name===t.name))};
 };

 const version=ui=>JSON.stringify([ui.store.state.data,ui.store.state.globalFocus,window.__gakutenAuth?.getAuth()]);
 const position=(student,exam)=>{const frozen=exam.sharedParticipants;const row=frozen?.students.find(r=>r.studentId===student.id);const place=row&&frozen.classes.find(c=>c.id===row.classId)||exam.teacherParticipants?.[student.id]||Utils.getClassForExam(student,exam);return {...student,examCampus:place.campus,examClass:place.teachingClass};};
 const changes=u=>{const names=new Set([...Object.keys(u.old?.details||{}),...Object.keys(u.next.details||{})]);return [...names].filter(n=>u.old?.details?.[n]!==u.next.details[n]).map(n=>esc(n)+'：'+(u.old?.details?.[n]??'未录')+' → '+(u.next.details[n]??'清空')).join('；')||'缺考状态更新';};
 async function read(file){if(!await window.gk2Dependencies.ensure('xlsx'))throw Error('Excel 组件未加载');const wb=XLSX.read(await file.arrayBuffer(),{type:'array'}),sheet=wb.Sheets[wb.SheetNames[0]];return {headers:XLSX.utils.sheet_to_json(sheet,{header:1})[0]||[],rows:XLSX.utils.sheet_to_json(sheet,{defval:''})};}
 const importExamFields=()=>({
  name:document.getElementById('mi-ename').value.trim(),
  date:document.getElementById('mi-edate').value,
  campus:document.getElementById('mi-campus').value,
  grade:document.getElementById('mi-grade').value,
 });
 const matchingExams=(ui,{name,date,campus,grade})=>ui.store.state.data.exams.filter(exam=>
  exam.name===name && exam.grade===grade && exam.date===date && (!exam.campuses?.length || exam.campuses.includes(campus)));

 UI.prototype.downloadScoreImportTemplate=async function(){
  if (!await window.gk2Dependencies.ensure('xlsx')) return;
  const fields=importExamFields();
  const choices=matchingExams(this,fields);
  const auth=window.__gakutenAuth?.getAuth();
  const scope=auth?.sharedDirectory && window.gk2TeacherAccounts.classInfo(auth).find(room=>
   room.campus===fields.campus && room.grade===fields.grade && room.teachingClass===auth.classId);
  const types=choices.length===1 ? choices[0].types : scope && this.scopedExamTemplateTypes?.(scope.teachingCategory,fields.grade,fields.date);
  const scoreHeaders=types?.length ? types.map(type=>`${type.name}(${type.max})`) : ['听力(30)','阅读(50)'];
  const headers=['姓名','日语班','校区',...scoreHeaders];
  const sheet=XLSX.utils.aoa_to_sheet([headers]);
  sheet['!cols']=headers.map(header=>({wch:Math.max(14,header.length*2+2)}));
  const workbook=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook,sheet,'成绩录入');
  XLSX.writeFile(workbook,'成绩录入模板.xlsx');
 };
 function preview(ui,{file,headers,rows,choices,selected,create,roster}){
  document.getElementById('gk2-import-preview')?.remove();const dialog=document.createElement('dialog');dialog.id='gk2-import-preview';dialog.className='gk2-drill';dialog.style.background='var(--surface-1, #fff)';dialog.setAttribute('aria-label','导入成绩预览');
  dialog.innerHTML=`<header><h3>导入成绩预览</h3><button class="secondary" data-cancel>取消</button></header><div class="gk2-drill-body"><label>目标考试<select data-target></select></label><div data-preview></div><p role="status"></p><button class="primary" data-commit>确认导入</button></div>`;
  const target=dialog.querySelector('[data-target]'),body=dialog.querySelector('[data-preview]'),status=dialog.querySelector('[role=status]'),commit=dialog.querySelector('[data-commit]');
  for(const e of choices)target.add(new Option(e.name+' · '+e.date+' · '+e.grade,e.id));if(create)target.add(new Option('新建：'+create.name+' · '+create.date,create.id));target.value=selected;
  const original=version(ui);let staged,exam,isNew;
  const render=()=>{exam=choices.find(e=>e.id===target.value)||create;isNew=exam===create;const members=(roster?roster(exam):ui._getExamRosterStudents(exam)).map(s=>position(s,exam));staged=I.stage(headers,rows,exam,members,ui.store.state.data.scores);if(!isNew&&window.__gakutenAuth?.getAuth()?.sharedDirectory&&staged.types.length)staged.errors.push('教师导入不能更改已有考试题型，请先由管理员核对题型。');
   body.innerHTML=`<p>${esc(exam.name)} · ${esc(exam.date)} · ${esc(exam.grade)} · ${esc(file.name)}</p><p>匹配 ${staged.updates.length} 人；问题 ${staged.issues.length+staged.errors.length} 条。空格、缺列保留旧值；明确的 0 为零分。单科缺考暂不支持，请先处理标出的行列。确认前不会写入。</p>${[...staged.errors,...staged.issues].length?'<ul>'+[...staged.errors,...staged.issues].map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':''}<div class="table-scroll-container"><table><thead><tr><th>学生</th><th>校区 / 班级</th><th>将覆盖的分项</th><th>总分 / 状态</th></tr></thead><tbody>${staged.updates.map(u=>`<tr><td>${esc(u.student.name)}</td><td>${esc(u.student.examCampus)} / ${esc(u.student.examClass)}</td><td>${changes(u)}</td><td>${u.old?.examAbsent?'缺考':u.old?.total??'未录'} → ${u.absent?'缺考':u.next.total}</td></tr>`).join('')}</tbody></table></div>`;
   commit.disabled=!!staged.errors.length||!staged.updates.length||!!staged.issues.some(x=>!x.includes('成绩均为空'));commit.textContent='确认导入 '+staged.updates.length+' 人';};
  target.onchange=render;render();dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  commit.onclick=async()=>{if(version(ui)!==original){status.textContent='数据、账号或教学范围已变化，请取消后重新选择文件。';commit.disabled=true;return;}commit.disabled=true;
   try{
    if(isNew&&window.__gakutenAuth?.getAuth()?.sharedDirectory){const auth=window.__gakutenAuth.getAuth();await ui.submitTeacherExamChange({action:'create-exam',examId:exam.id,exam:{name:exam.name,date:exam.date,scopeClassId:window.gk2TeacherAccounts.classInfo(auth).find(c=>c.campus===auth.campus&&c.grade===auth.grade&&c.teachingClass===auth.classId)?.id,classIds:[],types:exam.types}});const saved=ui.store.state.data.exams.find(e=>e.id===exam.id);if(!saved)throw Error('考试尚未由云端确认，成绩未导入，请重试。');exam=saved;}
    ui.store.pushSnapshot();window.gk2?.resetEditGroup();const ts=Date.now();if(isNew&&!ui.store.state.data.exams.some(e=>e.id===exam.id)){ui.excludeLeaveStudents(exam);ui.store.state.data.exams.push(exam);}
    for(const t of staged.types){exam.types.push({name:t.name,max:t.max});exam.maxTotal+=t.max;}if(!window.__gakutenAuth?.getAuth()?.sharedDirectory)exam._ts=ts;
    for(const u of staged.updates){u.next._ts=ts;u.next._fieldTs.__examAbsent=ts;u.next._fieldTs.__total=ts;u.next._totalMode=u.next._totalMode==='manual-v1'?'manual-v1':'details-v1';for(const name of new Set([...Object.keys(u.old?.details||{}),...u.fields]))if(u.old?.details?.[name]!==u.next.details[name])u.next._fieldTs[name]=ts;const i=ui.store.state.data.scores.findIndex(s=>s.studentId===u.student.id&&s.examId===exam.id);if(i<0)ui.store.state.data.scores.push(u.next);else ui.store.state.data.scores[i]=u.next;}
    ui.store.rebuildScoreIndex();ui.store.markAsUnsaved();ui.store.save();dialog.close();document.getElementById('modal-import-exam')?.close();ui.refresh();window.gk2SynchronizeTeacherGrades?.();
   }catch(error){status.textContent=error.message;commit.disabled=false;}
  };document.body.append(dialog);dialog.showModal();return dialog;
 }
 UI.prototype.importScoresToExistingExam=async function(event,eid){const input=event.target,file=input.files?.[0],exam=this.store.state.data.exams.find(e=>e.id===eid);if(!file||!exam)return;const stamp=version(this);try{const table=await read(file);if(version(this)!==stamp)throw Error('读取期间数据已变化，请重选文件。');preview(this,{file,...table,choices:[exam],selected:eid});}catch(error){Utils.msg(error.message,'error');}finally{input.value='';}};
 UI.prototype.doImportExamFromExcel=async function(){const input=document.getElementById('mi-file'),file=input.files?.[0],fields=importExamFields(),{name,date,campus,grade}=fields;if(!name||!date||!file)return Utils.msg('请填写考试名称、日期并选择表格。','error');const stamp=version(this);try{const table=await read(file);if(version(this)!==stamp)throw Error('读取期间数据已变化，请重选文件。');const types=table.headers.flatMap(raw=>{const m=String(raw).trim().match(/^(.+?)[(（](\d+(?:\.\d+)?)[)）]$/);return m?[{name:m[1].trim(),max:Number(m[2])}]:[];});const create={id:Utils.id(),name,date,grade,campuses:[campus],types,maxTotal:types.reduce((sum,t)=>sum+t.max,0)};const choices=matchingExams(this,fields);
   const auth=window.__gakutenAuth?.getAuth();if(auth?.sharedDirectory)create.classScope=[JSON.stringify([auth.campus,auth.classId])];else if(auth?.mode==='admin'&&window.gk2TeacherAccounts?.sharedDirectoryAvailable()){const state=await window.gk2TeacherAccounts.directoryRequest('roster');const requested=new Set(table.rows.map(row=>String(row['日语班']||'').trim()).filter(Boolean));const classes=Object.values(state.classes).map(room=>room.info).filter(info=>info.campus===campus&&info.grade===grade&&(!requested.size||requested.has(info.teachingClass)));create.classScope=classes.map(info=>JSON.stringify([info.campus,info.teachingClass]));create.sharedParticipants=window.gk2SharedRoster.examParticipants(state,grade,create.classScope);if(version(this)!==stamp)throw Error('读取期间数据已变化，请重选文件。');}
   preview(this,{file,...table,choices,create,selected:choices.length===1?choices[0].id:create.id,roster:exam=>exam===create?this.store.state.data.students.filter(s=>s.leaveStatus!=='long'&&s.grade===grade&&s.campus===campus&&(!auth?.sharedDirectory||s.teachingClass===auth.classId)&&Utils.isStudentInExam(s,exam)):this._getExamRosterStudents(exam)});
  }catch(error){Utils.msg(error.message,'error');}finally{input.value='';}};
})();
