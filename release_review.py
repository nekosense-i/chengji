"""Focused production transformations for the confirmed 2026-11-29 findings."""
import re

def replace_one(source, old, new):
    if source.count(old) != 1:
        raise RuntimeError('Review fix anchor changed: ' + old[:80])
    return source.replace(old, new, 1)

def core_fixes(core):
    # Stable tuple keys for all score indexes, queues and merge paths.
    core = re.sub(r'`\$\{(score|item|s|i|r)\.studentId\}_\$\{\1\.examId\}`', r'JSON.stringify([\1.studentId,\1.examId])', core)
    core = core.replace('`${studentId}_${examId}`', 'JSON.stringify([studentId,examId])')
    # A total mode is part of the same field version as the stored total.
    core = replace_one(core, 'else delete out[prop];out._fieldTs[f]=Math.max(at,bt);', "else delete out[prop];if(prop==='total'){if(own(r,'_totalMode'))out._totalMode=r._totalMode;else delete out._totalMode;}out._fieldTs[f]=Math.max(at,bt);")
    core=replace_one(core,"const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);", "const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);const canonical=v=>JSON.stringify(v,(_,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);")
    core=replace_one(core,"const at=stamp(a,f,own(a,prop)),bt=stamp(b,f,own(b,prop)),r=at>bt?a:bt>at?b:newer(a,b);", "const choice=r=>({present:own(r,prop),value:r[prop],mode:prop==='total'?r._totalMode:undefined});const at=stamp(a,f,own(a,prop)),bt=stamp(b,f,own(b,prop)),r=at>bt?a:bt>at?b:canonical(choice(a))>=canonical(choice(b))?a:b;")
    # Explicit manual totals remain intentional on subsequent detail changes.
    old="r.total = this._calculateExamEntryTotal(r, exam);\n                    r._totalMode = 'details-v1';"
    if core.count(old) != 2: raise RuntimeError('Entry total anchors changed')
    core=core.replace(old,"if(r._totalMode!=='manual-v1'){r.total = this._calculateExamEntryTotal(r, exam);r._totalMode='details-v1';}\n                    r._fieldTs.__total=Date.now();")
    # The external prompt contains numeric results and generic section labels only.
    start=core.index('\t\t                _buildAISummaryPrompt(')
    end=core.index('\n\t                async _generateAISummaryComment',start)
    core=core[:start]+'''                _buildAISummaryPrompt(studentName, ctx) {
                    const parts=(ctx.exam.types || []).map((type,index)=>({section:index+1,maximum:type.max,score:ctx.studentScore.details?.[type.name] ?? null,scopeAverage:ctx.gradeAvgScores?.[type.name] ?? null,classAverage:ctx.classAvgScores?.[type.name] ?? null}));
                    const previous=ctx.prevExamData ? {total:ctx.prevExamData.total,maximum:ctx.prevExamData.maxTotal} : null;
                    return '你是一位温和的高中日语老师。只称该生，按三行输出：1.亮点 2.需要留意 3.下一步建议。170字以内，纯文本，不夸大跨考试比较。以下题型按顺序编号，不包含学生、班级或考试身份。'+JSON.stringify({total:ctx.studentScore.total,maximum:ctx.exam.maxTotal,rank:ctx.rank,participants:ctx.totalStudents,parts,previous});
                }
''' + core[end:]
    core=replace_one(core,"if (!ctx) throw new Error('未找到该生当次考试数据');", "if (!ctx) throw new Error('未找到该生当次考试数据');\n                    if(!options.privacyConsent&&!confirm('将向设置中选择的 AI 服务发送：当次总分与满分、编号题型分数、范围排名与人数、班级和范围题型均分，以及上次总分与满分。不发送姓名、学生编号、班级名称、考试名称或日期。是否继续？')) throw Error('已取消生成，未发送成绩资料');")
    core=replace_one(core,'（将消耗 API 额度）${skippedGenerated', '（将消耗 API 额度）。向所选外部 AI 服务发送总分与满分、编号题型分数、排名人数、班级和范围题型均分、上次总分与满分；不发送姓名、编号、班级、考试名称或日期。${skippedGenerated')
    core=replace_one(core,'this._generateAISummaryComment(row.id, { deferSave: true });', 'this._generateAISummaryComment(row.id, { deferSave: true, privacyConsent: true });')
    core=replace_one(core,"aiSummaryEl.innerHTML = hasComment ? commentText.replace(/\\r?\\n/g, '<br>') : defaultText;", "aiSummaryEl.style.whiteSpace='pre-wrap';if(hasComment)aiSummaryEl.textContent=commentText;else aiSummaryEl.innerHTML=defaultText;")
    core=replace_one(core,"contentDiv.innerHTML = commentText.replace(/\\r?\\n/g, '<br>');", "contentDiv.style.whiteSpace='pre-wrap';contentDiv.textContent=commentText;")
    core=replace_one(core,'if (contentDiv) contentDiv.innerHTML = `<span style="color:var(--danger);">分析生成失败：${error.message}</span>`;', "if(contentDiv){contentDiv.style.whiteSpace='pre-wrap';contentDiv.textContent='分析生成失败：'+error.message;}")
    return core

def comparison_fixes(source):
    # This panel is created once and reused across analysis views.
    source=source.replace("filterPanel?.matches(':popover-open')", "filtersOpen()").replace("filterPanel.matches(':popover-open')", "filtersOpen()")
    source=replace_one(source,"filterPanel.setAttribute('popover','auto');","""if (nativePopover) filterPanel.setAttribute('popover','auto');
  else {
   filterPanel.hidden=true;
   document.addEventListener('pointerdown',event=>{
    if(filtersOpen()&&!filterPanel.contains(event.target)&&!filterTrigger?.contains(event.target))api.closeFilters();
   },true);
   document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&filtersOpen()){event.preventDefault();api.closeFilters(true);}
   },true);
  }""")
    source=replace_one(source,'filterPanel.hidePopover();','setFiltersOpen(false);')
    source=replace_one(source,'filterPanel.showPopover();','setFiltersOpen(true);')
    source=replace_one(source,' function positionFilters(){',""" const nativePopover=typeof HTMLElement.prototype.showPopover==='function';
 function filtersOpen(){
  return !!filterPanel && (nativePopover ? filterPanel.matches(':popover-open') : !filterPanel.hidden);
 }
 function setFiltersOpen(open){
  if(nativePopover) return open ? filterPanel.showPopover() : filterPanel.hidePopover();
  filterPanel.hidden=!open;
  filterTrigger?.setAttribute('aria-expanded',String(open));
 }
 function positionFilters(){""")
    source=replace_one(source,'const students=data.students||[],records=new Map();', "const students=[...(data.students||[])],known=new Set(students.map(s=>s.id)),records=new Map();for(const exam of data.exams||[])for(const row of exam.sharedParticipants?.students||[]){if(known.has(row.studentId))continue;const place=exam.sharedParticipants.classes.find(c=>c.id===row.classId);if(place){students.push({id:row.studentId,grade:exam.grade,...place,id:row.studentId});known.add(row.studentId);}}")
    source=replace_one(source,"return ['complete','partial','absent'].includes(value)?value:'missing';",'return value;')
    source=replace_one(source,"return students.filter(s=>authorized(s)&&policy.isStudentInExam(s,exam)&&(!exam.grade||s.grade===exam.grade)).map(student=>({student,place:at(student,exam),record:records.get(JSON.stringify([exam.id,student.id]))}))", "const frozen=exam.sharedParticipants;const membership=frozen?new Map(frozen.students.map(row=>[row.studentId,frozen.classes.find(c=>c.id===row.classId)])):null;\n   return students.filter(s=>authorized(s)&&(membership?membership.has(s.id):policy.isStudentInExam(s,exam)&&(!exam.grade||s.grade===exam.grade))).map(student=>({student,place:membership?{...membership.get(student.id),historical:true}:at(student,exam),record:records.get(JSON.stringify([exam.id,student.id]))})).filter(r=>membership||!exam.classScope||exam.classScope.includes(JSON.stringify([r.place.campus,r.place.teachingClass])))")
    old="const counts={complete:stat.valid,partial:stat.statuses.partial||0,absent:stat.statuses.absent||0,missing:stat.roster-stat.valid-(stat.statuses.partial||0)-(stat.statuses.absent||0)};"
    source=replace_one(source,old,"const counts=Object.fromEntries(['complete','partial','absent','missing','estimated','historical-total-only','invalid'].map(key=>[key,stat.statuses[key]||0]));")
    start=source.index('   const rows = roster(exam, scope);',source.index(' function summaryModel'))
    end=source.index('\n  }\n  return comparableExams',start)
    source=source[:start]+'''   const rows = roster(exam, scope);
   const school=!scope?.campus&&!scope?.classes?.length&&exam?.school;
   const groups=school?[school]:rows.map(row=>row.group);
   const sum=field=>groups.some(group=>group[field]===null)?null:groups.reduce((total,group)=>total+(group[field]||0),0);
   const suppressed=groups.some(group=>group.totalSuppressed);
   const n=suppressed?null:sum('complete'),max=full(exam),mean=n?sum('scoreSum')/n:null;
   const counts=Object.fromEntries(['complete','partial','absent','missing','estimated','historical-total-only','invalid'].map(key=>[key,suppressed?null:groups.reduce((total,group)=>total+(group.statuses?.[key]||0),0)]));
   const types=(exam?.types||[]).map((type,index)=>{const suppressed=groups.some(group=>group.types[index].suppressed),n=suppressed?null:groups.reduce((total,group)=>total+group.types[index].n,0),mean=n?groups.reduce((total,group)=>total+group.types[index].sum,0)/n:null,max=maximum(type);return {name:type.name,n,mean,max,suppressed,rate:mean!==null&&max>0?mean/max*100:null};});
   return {exam,rows,rosterSize:sum('roster'),n,mean,max,suppressed,rate:mean!==null&&max>0?mean/max*100:null,counts,fallback:sum('fallback'),types};''' +source[end:]
    source=source.replace('未录入/预估 ${r.counts.missing}', "未录 ${r.counts.missing??'保护'} · 预估 ${r.counts.estimated??'保护'} · 仅历史总分 ${r.counts['historical-total-only']??'保护'} · 需核对 ${r.counts.invalid??'保护'}")
    source=source.replace('完整 ${r.counts.complete}',"总分计算 ${r.counts.complete??'保护'}").replace('缺考 ${r.counts.absent}',"缺考 ${r.counts.absent??'保护'}").replace('部分录入 ${r.counts.partial}',"部分录入 ${r.counts.partial??'保护'}")
    source=source.replace("'未录入或预估','当前归属回退人数'", "'未录入','预估','仅历史总分','需核对','当前归属回退人数'")
    source=source.replace('r.counts.missing,r.fallback', "r.counts.missing,r.counts.estimated,r.counts['historical-total-only'],r.counts.invalid,r.fallback")
    source=source.replace('${t.n} 人',"${t.n??'保护'} 人").replace('${item.result.n}',"${item.result.n??'保护'}")
    source=source.replace('${fmt(t.rate)}${t.rate===null?', '${t.suppressed?\'人数不足，保护\':fmt(t.rate)}${t.rate===null?')
    source=source.replace('${r.rosterSize} 人',"${r.rosterSize??'保护'} 人")
    source=source.replace('${r.rows.length} 人',"${r.rosterSize??(r.suppressed?'保护':r.rows.length)} 人").replace('${r.n} /',"${r.n??'保护'} /")
    source=source.replace("$('.gkc-summary-panel h3').title=$('#gkc-counts').textContent;", "if(host.__gakutenAuth?.getAuth()?.sharedDirectory)$('#gkc-counts').textContent+='；跨授权班级总分及各题型至少 5 人，人数不足或可由合计反推时保护显示。';$('.gkc-summary-panel h3').title=$('#gkc-counts').textContent;")
    source=source.replace('${a.n}人',"${a.n??'保护'}人").replace('${b.n}人',"${b.n??'保护'}人").replace('${r.rosterSize}',"${r.rosterSize??'保护'}")
    # Each displayed class-type cell states its own actual divisor.
    source=source.replace("${t.rate===null?'':'%'}</td>", "${t.rate===null?'':'%'}<small> · ${t.n??'保护'} 人</small></td>")
    return source
