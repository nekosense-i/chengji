/* Confirmed 2026-10-25. Shared read-only policy.
 * No storage writes, transport calls or prototype overrides. */
(function(root) {
 'use strict';
 const POLICY_ID = 'complete-actual-v2-count-inference';
 const PASS_RATE = .6, EXCELLENT_RATE = .8, TOTAL_TOLERANCE = .11;
 const numeric = value => typeof value === 'number' && Number.isFinite(value);
 const own = (value,key) => Object.prototype.hasOwnProperty.call(value || {},key);
 const mean = values => values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
 function isStudentInExam(student, exam) {
  if (!student || !exam) return false;
  const membership=student.rosterMembership;
  if (!membership) return true;
  return membership.archivedAt != null
   ? Array.isArray(membership.includedExamIds)&&membership.includedExamIds.includes(exam.id)
   : Array.isArray(membership.excludedExamIds)&&!membership.excludedExamIds.includes(exam.id);
 }
 function explainIssue(code) {
  const [kind,...parts]=code.split(':'),field=parts.join(':');
  const labels={
   'score-without-whole-count':'原分数无法对应整数题数，已保留原分数',
   'invalid-type':'题型分值无效','invalid-count':'正确题数无效','invalid-total':'存储总分无效',
   'above-type-maximum':'题型超过名义满分，保留原值','above-total-maximum':'总分超过名义满分，保留原值',
   'total-detail-mismatch':'存储总分与当前模板有效题型合计不一致，保留原值',
   'unknown-type':'历史题型不属于当前考试模板，保留原字段','absent-with-values':'缺考标记与已录分值并存，保留原值'
  };
  return (field?field+'：':'')+(labels[kind]||code);
 }

 /** Read a recorded type score without rounding away a teacher's input.
  * Count mode can infer compatible counts; off-step original scores stay valid.
  * @returns {{valid:boolean,value:number|null,issues:string[]}} */
 function inferCorrectCount(record, type) {
  if (!type || type.manualScore || !Number.isInteger(Number(type.questionCount)) || Number(type.questionCount)<=0 || !numeric(type.max) || type.max<=0) return null;
  const score=record?.details?.[type.name];
  if (!numeric(score) || score<0 || score>type.max) return null;
  const count=Math.round(score*Number(type.questionCount)/type.max);
  const converted=Math.round((count*type.max/Number(type.questionCount)+Number.EPSILON)*100)/100;
  // Only infer a whole number of correct answers when it reproduces the saved
  // score at the entry precision. Never silently round away a teacher's score.
  return count>=0&&count<=Number(type.questionCount)&&Math.abs(converted-score)<.005001?count:null;
 }
 function typeValue(record, exam, type) {
  const value = record?.details?.[type.name], issues = [];
  if (!numeric(value) || value < 0 || !numeric(type.max) || type.max <= 0) {
   return {valid:false,value:null,issues:own(record?.details,type.name)?['invalid-type:'+type.name]:[]};
  }
  if (value > type.max) issues.push('above-type-maximum:'+type.name);
  if (exam.entryMode === 'count' && !type.manualScore && Number.isInteger(type.questionCount) && type.questionCount > 0) {
   const count = record?.questionCounts?.[type.name];
   if (count!==undefined&&count!==null&&String(count).trim()!==''&&(!Number.isInteger(count)||count<0||count>type.questionCount)) issues.push('invalid-count:'+type.name);
   else if (inferCorrectCount(record,type)===null) issues.push('score-without-whole-count:'+type.name);
  }
  const valid=!issues.some(issue=>issue.startsWith('invalid-')||issue.startsWith('above-type-maximum:'));
  return {valid,value:valid?value:null,issues};
 }

 /** Classify without rewriting stored totals or flags. A mismatch is evidence,
  * not permission to silently correct a historical record.
  * @returns {{state:string,included:boolean,total:number|null,issues:string[],types:Object}} */
 function inspect(record, exam) {
  const types = Object.create(null), issues = [];
  for (const type of exam.types || []) {
   types[type.name] = typeValue(record,exam,type);
   issues.push(...types[type.name].issues);
  }
  const total = numeric(record?.total) ? record.total : null;
  const validTypes = Object.values(types).filter(t=>t.valid);
  const detailTotal = validTypes.length ? validTypes.reduce((sum,t)=>sum+t.value,0) : null;
  const allTypes = (exam.types || []).length > 0 && validTypes.length === exam.types.length;
  if (record && (total === null || total < 0 || !numeric(exam.maxTotal) || exam.maxTotal <= 0)) issues.push('invalid-total');
  if (record && total > exam.maxTotal) issues.push('above-total-maximum');
  if (record && allTypes && total !== null && Math.abs(detailTotal-total)>TOTAL_TOLERANCE) issues.push('total-detail-mismatch');
  const entered=Object.entries(record?.details || {}).filter(([,value])=>value!=null&&value!=='');
  for(const [name] of entered)if(!own(types,name))issues.push('unknown-type:'+name);
  if(record?.examAbsent&&(entered.length||total))issues.push('absent-with-values');
  let state;
  if(issues.includes('absent-with-values'))state='invalid';
  else if(record?.examAbsent===true)state='absent';
  else if(record?.isEstimated===true)state='estimated';
  else if(total===0&&record._totalMode!=='manual-v1'&&!Object.keys(record.details||{}).length&&numeric(record.estimatedTotal))
   state=record.estimatedTotal>0?'estimated':'missing';
  else if(!record)state='missing';
  else if(issues.some(issue=>/^(invalid-|above-|unknown-type:)/.test(issue))||(record._totalMode!=='manual-v1'&&issues.includes('total-detail-mismatch')))state='invalid';
  else if(allTypes)state='complete';
  else if(validTypes.length)state='partial';
  else if(total>0||(total===0&&record._totalMode!=='details-v1'))state='historical-total-only';
  else state='missing';
  return {state,included:state==='complete',total,detailTotal,issues,types};
 }

 /** All rows must already belong to ONE exam and the authorized filtered roster.
  * Each row is {studentId, record}; missing records must be supplied explicitly.
  * Duplicate IDs fail closed so the denominator cannot silently grow.
  * Competition ranks: 1,1,3; empty aggregates return null, counts return zero. */
 function summarize(rows, exam) {
  const ids = new Set();
  const classified = rows.map(row=>{
   if (!row.studentId || ids.has(row.studentId)) throw Error('Duplicate or missing student ID');
   ids.add(row.studentId);
   if (row.record && (row.record.studentId !== row.studentId || row.record.examId !== exam.id)) throw Error('Score association does not match roster/exam');
   return {...row,...inspect(row.record,exam)};
  });
  const valid = classified.filter(row=>row.included), targets = valid.filter(row=>numeric(row.record.estimatedTotal)&&row.record.estimatedTotal>0);
  const average = mean(valid.map(row=>row.total));
  const ordered = [...valid].sort((a,b)=>b.total-a.total||String(a.studentId).localeCompare(String(b.studentId)));
  let rank=0;
  const ranks = ordered.map((row,index)=>{if (!index || row.total!==ordered[index-1].total) rank=index+1;return {studentId:row.studentId,total:row.total,rank};});
  const statuses = {complete:0,partial:0,absent:0,estimated:0,missing:0,'historical-total-only':0,invalid:0};
  for (const row of classified) statuses[row.state]=(statuses[row.state]||0)+1;
  return {
   policy:POLICY_ID, examId:exam.id, roster:rows.length, valid:valid.length,
   average, scoreRate:average!==null&&exam.maxTotal>0?average/exam.maxTotal*100:null,
   passCount:valid.filter(row=>row.total>=exam.maxTotal*PASS_RATE).length,
   excellentCount:valid.filter(row=>row.total>=exam.maxTotal*EXCELLENT_RATE).length,
   passRate:valid.length?valid.filter(row=>row.total>=exam.maxTotal*PASS_RATE).length/valid.length*100:null,
   excellentRate:valid.length?valid.filter(row=>row.total>=exam.maxTotal*EXCELLENT_RATE).length/valid.length*100:null,
   targetCount:targets.length,targetAchieved:targets.filter(row=>row.total>=row.record.estimatedTotal).length,
   statuses,ranks,
   types:(exam.types||[]).map(type=>{
    const values=classified.filter(row=>!row.record?.examAbsent&&row.state!=='estimated'&&row.types[type.name].valid).map(row=>row.types[type.name].value);
    const average=mean(values);
    return {name:type.name,count:values.length,average,scoreRate:average!==null&&type.max>0?average/type.max*100:null};
   }),
   evidence:classified.map(row=>({studentId:row.studentId,state:row.state,included:row.included,storedTotal:row.total,detailTotal:row.detailTotal,issues:row.issues}))
  };
 }
 const api=Object.freeze({POLICY_ID,PASS_RATE,EXCELLENT_RATE,TOTAL_TOLERANCE,isStudentInExam,inferCorrectCount,typeValue,inspect,summarize,explainIssue});
 root.gk2Statistics=api;
 if (typeof module==='object' && module.exports) module.exports=api;
})(globalThis);
