'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),backend=path.resolve(root,'../nekosensei-sync-server');
const {statistics,comparisonSummary}=(()=>{const {statistics}=require(path.join(backend,'src/gakuten-merge'));return {statistics,comparisonSummary:require(path.join(backend,'src/gakuten-comparison')).comparisonSummary};})();
const sandbox={window:{}};vm.runInNewContext(fs.readFileSync(path.join(root,'src/release-statistics.js'),'utf8').split('})(globalThis);')[0]+'})(globalThis);',sandbox);const client=sandbox.gk2Statistics;
const exam={id:'e',name:'虚构考试',date:'2026-11-01',grade:'2024级',maxTotal:100,types:[{name:'听力',max:50},{name:'阅读',max:50}]};
const plain=value=>JSON.parse(JSON.stringify(value));
test('clearing details with no target is missing, while a positive target or explicit estimate stays estimated',()=>{
 for(const policy of [client,statistics]){
  const row={details:{},total:0,estimatedTotal:0,_totalMode:'details-v1'};
  assert.equal(policy.inspect(row,exam).state,'missing');
  assert.equal(policy.inspect({...row,estimatedTotal:60},exam).state,'estimated');
  assert.equal(policy.inspect({...row,isEstimated:true},exam).state,'estimated');
  assert.equal(policy.inspect({...row,_totalMode:'manual-v1'},exam).state,'historical-total-only');
 }
});
test('admin roster applies teacher transfer history even when the student returns on the same day',()=>{
 const roster=require('../src/shared-roster');
 const campus='虚构校区',grade='2024级',teachingClass='甲班',id='student';
 const info={id:'a',campus,grade,teachingClass};
 const prior={id,campus,grade,teachingClass,name:'虚构学生',adminClass:'',sharedClassId:'a',_ts:1,
  classHistory:[{campus,teachingClass,from:'2025-01-01',to:null}]};
 const course={user:{role:'admin'},epochs:{},classes:{a:{info,students:{student:{...prior,gakutenId:id,gakutenTransfers:[
  {id:'to-b',campus,effectiveDate:'2026-12-02',fromClass:'甲班',toClass:'乙班'},
  {id:'back-a',campus,effectiveDate:'2026-12-02',fromClass:'乙班',toClass:'甲班'},
 ]}}}}};
 const data={students:[prior],exams:[],scores:[]};
 const params={timestamp:2,effectiveDate:'2026-12-01',participates:()=>true};
 const [student]=roster.project(course,data,params).changed;
 assert.equal(student.gakutenTransferId,'back-a');
 assert.deepEqual(student.classHistory,[
  {campus,teachingClass,from:'2025-01-01',to:'2026-12-01'},
  {campus,teachingClass,from:'2026-12-02',to:null},
 ]);
 assert.equal(roster.project(course,{...data,students:[student]},params).changed.length,0);
});
test('browser and server classify all seven statuses and use separate actual divisors without changing source',()=>{
 const records=[undefined,{details:{听力:0},total:0,_totalMode:'details-v1'},{details:{听力:0,阅读:0},total:0,_totalMode:'details-v1'},{details:{},total:0,examAbsent:true},{details:{},total:0,estimatedTotal:60},{details:{},total:70},{details:{},total:0,_totalMode:'manual-v1'},{details:{听力:80,阅读:40},total:120},{details:{听力:35,阅读:40},total:70},{details:{听力:35,阅读:40},total:70,_totalMode:'manual-v1'}];
 const rows=records.map((record,i)=>({studentId:'s'+i,record:record&&{...record,studentId:'s'+i,examId:'e'}}));const before=JSON.stringify(rows),actual=statistics.summarize(rows,exam);assert.deepEqual(plain(client.summarize(rows,exam)),plain(actual));assert.equal(JSON.stringify(rows),before);assert.equal(actual.statuses.missing,1);assert.equal(actual.statuses['historical-total-only'],2);assert.equal(actual.statuses.invalid,2);assert.equal(actual.valid,2);assert.equal(actual.types[0].count,4);assert.equal(actual.types[0].average,17.5);
});
test('actual release comparison uses frozen history and never treats protected values as zero',()=>{
 const html=fs.readFileSync(path.join(root,'Gakuten-2.0.html'),'utf8'),asset=html.match(/assets\/app\/comparison\.[a-f0-9]+\.js/)[0],context={window:{gk2Statistics:client},module:{exports:{}}};vm.runInNewContext(fs.readFileSync(path.join(root,asset),'utf8'),context);const api=context.module.exports;
 const student={id:'s',name:'虚构学生',grade:'2024级',campus:'现校区',teachingClass:'现班',classHistory:[]};const frozen={...exam,sharedParticipants:{classes:[{id:'c',campus:'历史校区',grade:'2024级',teachingClass:'历史班'}],students:[{studentId:'s',classId:'c'}]}};
 const rows=api.model({students:[student],exams:[frozen],scores:[]},{mode:'admin'}).roster(frozen);assert.equal(rows[0].place.campus,'历史校区');assert.equal(rows[0].place.teachingClass,'历史班');
 const summary={...exam,groups:[{campus:'A',teachingClass:'B',totalSuppressed:true,complete:null,roster:null,fallback:null,statuses:null,scoreSum:null,types:[{n:null,sum:null,suppressed:true},{n:5,sum:50}]}]};const result=api.summaryModel({exams:[summary]}).aggregate(summary,{campus:'A'});assert.equal(result.mean,null);assert.equal(result.n,null);assert.equal(result.types[0].mean,null);assert.equal(result.types[1].mean,10);
});
