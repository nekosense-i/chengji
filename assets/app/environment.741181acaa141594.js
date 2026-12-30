/* Run before scoped storage, login and score initialization on classroom browsers. */
(() => {
    'use strict';
    function supply(target, key, value) {
        if (typeof target[key] !== 'function') {
            Object.defineProperty(target, key, {value, writable:true, configurable:true});
        }
    }
    supply(Object, 'hasOwn', (record,key) => Object.prototype.hasOwnProperty.call(record,key));
    supply(Array.prototype, 'at', function(index) {
        const i = Math.trunc(index) || 0;
        const offset = i < 0 ? this.length+i : i;
        return offset < 0 || offset >= this.length ? undefined : this[offset];
    });
    supply(Array.prototype, 'findLast', function(predicate, receiver) {
        if (typeof predicate !== 'function') throw new TypeError('Expected a predicate');
        for (let i=this.length-1; i>=0; i--) {
            const value = this[i];
            if (predicate.call(receiver,value,i,this)) return value;
        }
    });
    // Use the browser's secure random source for operation IDs, including file://.
    supply(crypto, 'randomUUID', () => {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const hex = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
        return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
    });

    // Only grade records, roster data and templates use this fallback. Keep missing
    // fields distinct from null and preserve zero scores and explicit false flags.
    window.gk2CloneRecord = globalThis.structuredClone || function clone(value) {
        if (value === null || typeof value !== 'object') return value;
        if (Array.isArray(value)) return value.map(clone);
        return Object.fromEntries(Object.entries(value).map(([key,item]) => [key,clone(item)]));
    };
})();

/* The original production endpoint and group. No new backend, token, or protocol. */
(() => {
 const nativeLocal=window.localStorage,nativeSession=window.sessionStorage;
 const testMode = new URLSearchParams(location.search).get('mode') === 'test';
 const prefix = testMode ? 'gk2_release_test_v1:' : 'gk2_live_v1:';
 window.gk2ReleaseTest = testMode;
 if (!testMode && (location.hostname === 'chengji.nekosensei.cn' || location.protocol === 'file:')) {
  try {
   const identity = JSON.parse(nativeLocal.getItem(prefix+'gakuten_auth') || 'null');
   if (identity?.sharedDirectory && identity.teacherId) window.gk2TeacherWorkspaceId = identity.teacherId;
  } catch {}
  window.gk2SharedTeacherGradesReady = true;
 }
 // Read old on-device data once, without overwriting 1.0's storage or auth.
 window.gk2LegacySeed=testMode || window.gk2TeacherWorkspaceId ? null : nativeLocal.getItem('gakuten_data_v1');
 const teacherPreferenceKeys = new Set([
  'gk2_display_defaults_v1','gk2_diagnostic_view','gk2_entry_mode_default_v1','gk2_entry_quickfill_default_v1'
 ]);
 const isTeacherPreference = (storage,key)=>storage===nativeLocal && !!window.gk2TeacherWorkspaceId && teacherPreferenceKeys.has(key);
 const teacherPrefix = prefix+'teacher-preferences:'+window.gk2TeacherWorkspaceId+':';
 const preferenceKey = (storage,key)=> (isTeacherPreference(storage,key) ? teacherPrefix : prefix)+key;
 const pendingKey = teacherPrefix+'pending';
 const pendingPreferences = ()=>JSON.parse(nativeLocal.getItem(pendingKey)||'{}');
 function writePreference(storage,key,value) {
  storage.setItem(preferenceKey(storage,key),String(value));
  if (!isTeacherPreference(storage,key)) return;
  const pending = {...pendingPreferences(),[key]:String(value)};
  nativeLocal.setItem(pendingKey,JSON.stringify(pending));
  window.dispatchEvent(new Event('gk2-teacher-preference-changed'));
 }
 if (window.gk2TeacherWorkspaceId) window.gk2TeacherPreferenceStorage = {
  pending:pendingPreferences,
  accept(sent,values) {
   const pending=pendingPreferences();
   for (const [key,value] of Object.entries(sent)) if (pending[key]===value) delete pending[key];
   for (const [key,value] of Object.entries(values)) {
    if (teacherPreferenceKeys.has(key) && !Object.hasOwn(pending,key)) nativeLocal.setItem(teacherPrefix+key,value);
   }
   nativeLocal.setItem(pendingKey,JSON.stringify(pending));
  }
 };

 function scoped(storage){return Object.freeze({getItem:k=>testMode && k==='gakuten_cloud_sync_disabled' ? '1' : storage.getItem(preferenceKey(storage,k)),setItem:(k,v)=>writePreference(storage,k,v),removeItem:k=>storage.removeItem(prefix+k),clear(){for(const k of Object.keys(storage))if(k.startsWith(prefix))storage.removeItem(k);},key:i=>Object.keys(storage).filter(k=>k.startsWith(prefix))[i]?.slice(prefix.length)??null,get length(){return Object.keys(storage).filter(k=>k.startsWith(prefix)).length;}});}
 Object.defineProperty(window,'localStorage',{value:scoped(nativeLocal),configurable:false,writable:false});
 Object.defineProperty(window,'sessionStorage',{value:scoped(nativeSession),configurable:false,writable:false});
 const nativeFetch=window.fetch.bind(window),endpoint='https://sync.nekosensei.cn/gakuten-all';
 const aiAllowed=(url,method,input,options)=>{
  const provider=window.localStorage.getItem('gakuten_ai_provider')||'deepseek';
  const defaults={deepseek:'https://api.deepseek.com',gemini:'https://generativelanguage.googleapis.com/v1beta',qwen:'https://dashscope.aliyuncs.com/compatible-mode/v1'};
  const raw=(window.localStorage.getItem('gakuten_ai_base_url')||defaults[provider]||'').trim().replace(/\/+$/,''),key=(window.localStorage.getItem('gakuten_ai_key')||'').trim();
  if(!raw||!key)return false;
  let base;try{base=new URL(raw);}catch{return false;}
  if(base.username||base.password||base.search||base.hash||!(base.protocol==='https:'||(base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname))))return false;
  if(url.origin!==base.origin)return false;
  const path=base.pathname.replace(/\/+$/,'');
  if(provider==='gemini')return url.searchParams.get('key')===key&&((method==='GET'&&url.pathname===path+'/models')||(method==='POST'&&url.pathname.startsWith(path+'/models/')&&/^\/[^/]+:generateContent$/.test(url.pathname.slice((path+'/models').length))));
  const headers=new Headers(options.headers||input?.headers);
  return !url.search&&headers.get('Authorization')===`Bearer ${key}`&&((method==='GET'&&url.pathname===path+'/models')||(method==='POST'&&url.pathname===path+'/chat/completions'));
 };
 window.fetch=async(input,options={})=>{
  if(testMode) throw new DOMException('测试模式仅使用本机数据', 'SecurityError');
  const url=new URL(typeof input==='string'?input:input.url,location.href),method=String(options.method||input?.method||'GET').toUpperCase();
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
  if (url.origin==='https://chengji.nekosensei.cn' && url.pathname==='/gakuten-admin-grades' &&
      (location.protocol==='file:' || url.origin===location.origin) && ['GET','POST'].includes(method)) {
    return nativeFetch(input,{...options,redirect:'error',credentials:location.protocol==='file:'?'omit':'same-origin'});
  }
  if (url.origin===location.origin && location.hostname==='chengji.nekosensei.cn' && teacherGrades)
    return nativeFetch(input,{...options,redirect:'error',credentials:'same-origin'});
  if (url.origin===location.origin && location.hostname==='chengji.nekosensei.cn' && !url.hash &&
      (!url.search || url.search==='?scope=gakuten-roster' && /^\/gakupo-directory\/(session|roster|roster-import)$/.test(url.pathname) ||
       ['?scope=gakuten-class-edit','?scope=study-evidence','?scope=study-forecast'].includes(url.search) && url.pathname==='/gakupo-directory/roster' && method==='POST' ||
       scopedTemplate && url.pathname==='/gakupo-directory/gakuten-templates') && (
      /^\/gakupo-directory\/(session|roster|roster-import|teachers|gakuten-templates|gakuten-preferences)$/.test(url.pathname) &&
          (['GET','POST'].includes(method) || method==='DELETE' && url.pathname.endsWith('/session'))
  )) return nativeFetch(input,{...options,redirect:'error',credentials:'same-origin'});
  if(url.username||url.password||url.hash||!['GET','POST'].includes(method))throw new DOMException('请求地址或方法不受支持','SecurityError');
  if(url.origin+url.pathname!==endpoint){
   if(!aiAllowed(url,method,input,options))throw new DOMException('仅允许成绩云同步，以及设置中已保存的 AI 模型列表与生成接口','SecurityError');
   return nativeFetch(input,{...options,redirect:'error',credentials:'omit'});
  }
  if(method==='GET'&&url.searchParams.get('groupId')!=='gakuten_prod_stable_v1')throw Error('云端分组不匹配');
  if(method==='POST'&&!window.gk2LegacyWriteAllowed)throw Error('当前请求不是成绩同步上传');
  return nativeFetch(input,{...options,redirect:'error',credentials:'omit'});
 };
 XMLHttpRequest.prototype.open=function(){throw new DOMException('请通过成绩同步接口读取','SecurityError');};
 navigator.sendBeacon=()=>false;
 window.WebSocket=class{constructor(){throw Error('不使用 WebSocket 同步');}};
 window.EventSource=class{constructor(){throw Error('不使用 EventSource 同步');}};
 window.gk2Safety=Object.freeze({prefix,isolated:testMode,mode:testMode?'release-test':'original-cloud'});
 window.gk2LegacyConfig=Object.freeze({endpoint,groupId:'gakuten_prod_stable_v1'});
})();

;
/* Offline migration only. No network and no production storage keys. */
(() => {
 'use strict';
 const M=window.gk2Migration={},clone=v=>JSON.parse(JSON.stringify(v));
 M.key='gakuten_migration_slot'; M.format='gakuten-offline-slot/1';
 M.encode=value=>{const raw=JSON.stringify(value),z=window.LZString?.compressToUTF16(raw);return z&&z.length+6<raw.length?'gk2lz:'+z:raw;};
 M.decode=raw=>JSON.parse(raw.startsWith('gk2lz:')?window.LZString?.decompressFromUTF16(raw.slice(6)):raw);
 const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const stamp=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 const text=v=>typeof v==='string'&&v.trim().length>0;
 const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 M.stage=function(raw){
  const errors=[],warnings=[],add=(p,m)=>errors.push(`${p}：${m}`),warn=(p,m)=>warnings.push(`${p}：${m}`);
  let source;try{if(typeof raw!=='string'||raw.length>20*1024*1024)throw Error();source=JSON.parse(raw);}catch{ return{errors:['文件不是有效 JSON，或大于 20MB。'],warnings}; }
  const fromBundle=source?.format===M.format;
  if(fromBundle){if(!plain(source.state))return{errors:['离线回滚包缺少 state'],warnings};source=source.state;warn('回滚包','导入包内当前副本；包内历史版本仍保存在原文件中');}
  let scanned=0;
  function scan(v,p,depth=0){
   if(++scanned>2000000||depth>40)throw Error('结构过大或嵌套过深');
   if(typeof v==='string'&&/[<>]/.test(v)&&!((depth===4&&/^快照\.data\.scores\.\d+\.aiComment$/.test(p))||(depth===5&&/^快照\.localSync\.(pending|inFlight)\.scores\.[^.]+\.aiComment$/.test(p))||(depth===3&&/^快照\.sharedTeacherBaseline\.\d+\.aiComment$/.test(p))))add(p,'包含 HTML 标记字符，需检查原始内容后再导入，系统不会擅自删除。');
   if(v&&typeof v==='object')for(const k of Object.keys(v)){if(['__proto__','prototype','constructor'].includes(k))add(p,'包含不安全字段名');else scan(v[k],p+'.'+k,depth+1);}
  }
  try{scan(source,'快照');}catch(e){add('快照',e.message);}
  if(!plain(source)||!plain(source.data)){add('快照','需要包含 data 的 1.0 备份或云端响应对象');return{errors,warnings};}
  if(source.ts!==undefined&&!stamp(source.ts))add('ts','云端版本时间戳无效');
  const data=source.data;
  for(const k of ['students','exams','scores'])if(!Array.isArray(data[k]))add('data.'+k,'必须为数组');
  if(data.examTemplates!==undefined&&!Array.isArray(data.examTemplates))add('data.examTemplates','必须为数组');
  if(errors.length)return{errors,warnings};
  const state=clone(source),d=state.data;d.examTemplates??=[];
  const students=new Map(),exams=new Map(),pairs=new Set(),names=new Map(),scoreMap=new Map();
  function id(v,p,map){if(!text(v)||!(map===students?/^(?:gakupo:)?[A-Za-z0-9_-]+$/:/^[A-Za-z0-9_-]+$/).test(v)){add(p,'ID 必须为字母、数字、下划线或连字符组成的非空字符串');return;}if(map.has(v))add(p,'ID 重复');else map.set(v,true);if(!window.gk2ReleaseTest && v.startsWith('demo-'))add(p,'包含演示记录 ID，禁止混入数据副本');}
  function ts(record,p){if(record._ts!==undefined&&!stamp(record._ts))add(p+'._ts','时间戳无效');if(record._fieldTs!==undefined){if(!plain(record._fieldTs))add(p+'._fieldTs','必须为对象');else for(const [k,v]of Object.entries(record._fieldTs))if(!stamp(v))add(p+'._fieldTs.'+k,'时间戳无效');}}
  d.students.forEach((s,i)=>{
   const p=`学生[${i+1}]`;if(!plain(s)){add(p,'必须为对象');return;}id(s.id,p,students);ts(s,p);
   for(const k of ['name','campus','grade'])if(!text(s[k]))add(p+'.'+k,'不能为空');
   if(['未设校区','默认校区','未分配校区'].includes(s.campus)||['未设年级','未分配年级'].includes(s.grade))add(p,'存在未设校区或年级；保留原文件，请先核对，不自动剔除');
   if(!text(s.teachingClass)&&text(s.class)){s.teachingClass=s.class;warn(p,'旧 class 字段映射为 teachingClass，原 class 字段保留');}
   if(!text(s.teachingClass))add(p+'.teachingClass','缺少日语班');
   if(s.rosterMembership!==undefined){
    const m=s.rosterMembership;
    if(!plain(m)||m.version!==1||(m.archivedAt!==null&&(!stamp(m.archivedAt)))||['includedExamIds','excludedExamIds'].some(k=>!Array.isArray(m[k])||m[k].some(v=>!text(v))||new Set(m[k]).size!==m[k].length))add(p+'.rosterMembership','名单历史格式无效');
   }
   s.adminClass??='-';
   if(typeof s.adminClass!=='string')add(p+'.adminClass','必须为文本');
   if(s.tags!==undefined&&(!Array.isArray(s.tags)||s.tags.some(t=>typeof t!=='string')))add(p+'.tags','必须为文本数组');
   if(s.classHistory===undefined||Array.isArray(s.classHistory)&&!s.classHistory.length){s.classHistory=[{campus:s.campus,teachingClass:s.teachingClass,from:'2000-01-01',to:null}];warn(p,'无历史班级，按当前班级补默认历史，请核对历史考试归属');}
   if(!Array.isArray(s.classHistory))add(p+'.classHistory','必须为数组');
   else s.classHistory.forEach((h,j)=>{if(!plain(h)||!text(h.campus)||!text(h.teachingClass)||!date(h.from)||(h.to!=null&&(!date(h.to)||h.to<h.from)))add(p+`.classHistory[${j+1}]`,'历史班级或起止日期无效');});
   if(Array.isArray(s.classHistory))s.classHistory.forEach((h,j)=>{const previous=s.classHistory[j-1];if(j&&plain(h)&&plain(previous)&&(h.from<=previous.from||previous.to==null||previous.to>h.from))add(p+'.classHistory','历史记录未按时间排序或区间重叠，请核对');});
   if(students.has(s.id))students.set(s.id,s);
  });
  d.exams.forEach((e,i)=>{
   const p=`考试[${i+1}]`;if(!plain(e)){add(p,'必须为对象');return;}id(e.id,p,exams);ts(e,p);
   if(!text(e.name)||!text(e.grade)||!date(e.date))add(p,'考试名、年级或日期无效');
   if(e.entryMode!==undefined&&!['score','count'].includes(e.entryMode))add(p+'.entryMode','录入方式无效');
   if(!Array.isArray(e.campuses)){if(text(e.campus)){e.campuses=[e.campus];warn(p,'旧 campus 映射为 campuses，原字段保留');}else if(e.campuses===undefined){e.campuses=[];warn(p,'未限定校区，按原系统全部校区处理');}else add(p+'.campuses','必须为数组');}
   if(Array.isArray(e.campuses)&&e.campuses.some(c=>!text(c)))add(p+'.campuses','校区名称无效');
   const types=new Set();let max=0;
   if(!Array.isArray(e.types)||!e.types.length)add(p+'.types','至少需要一个题型');
   else e.types.forEach(t=>{if(!plain(t)||!text(t.name)||types.has(t.name)||typeof t.max!=='number'||!Number.isFinite(t.max)||t.max<=0)add(p+'.types','题型名称重复或满分无效');else{types.add(t.name);max+=t.max;if(t.questionCount!==undefined&&(!Number.isInteger(t.questionCount)||t.questionCount<=0))add(p+'.types.'+t.name,'题数必须为正整数');if(t.manualScore!==undefined&&typeof t.manualScore!=='boolean')add(p+'.types.'+t.name,'手动录分标记无效');}});
   if(typeof e.maxTotal!=='number'||!Number.isFinite(e.maxTotal)||e.maxTotal<=0)add(p+'.maxTotal','整卷满分无效');else if(Math.abs(max-e.maxTotal)>.001)warn(p+'.maxTotal','整卷满分与题型合计不同，按原配置保留');
   const key=JSON.stringify([e.grade,e.name]);if(names.has(key))warn(p,`与 ${names.get(key)} 同年级同名，将按 ID 分别保留，不自动合并`);else names.set(key,e.id);
   if(exams.has(e.id))exams.set(e.id,e);
  });
  if(errors.length)return{errors,warnings};
  d.scores.forEach((s,i)=>{
   if(s?.aiComment!==undefined&&typeof s.aiComment!=='string')add('成绩评语','必须为纯文本');const p=`成绩[${i+1}]`;if(!plain(s)){add(p,'必须为对象');return;}ts(s,p);
   const student=students.get(s.studentId),exam=exams.get(s.examId),key=JSON.stringify([s.studentId,s.examId]);
   if(!student||!exam||typeof student!=='object'||typeof exam!=='object'){add(p,'学生或考试引用不存在');return;}
   if(pairs.has(key))add(p,'学生/考试成绩键重复或键冲突');pairs.add(key);scoreMap.set(key,s);
   if(student.grade!==exam.grade)warn(p,'学生当前年级与考试年级不同，请核对历史记录');
   if(!plain(s.details)){add(p+'.details','必须为对象');return;}
   if(s.questionCounts!==undefined&&!plain(s.questionCounts))add(p+'.questionCounts','必须为对象');
   if(s.absences!==undefined){if(!plain(s.absences))add(p+'.absences','旧缺考字段无效');else if(Object.values(s.absences).some(Boolean))warn(p+'.absences','保留旧题型缺考状态，不自动转换或清空成绩');}
   if((s.examAbsent!==undefined&&typeof s.examAbsent!=='boolean')||(s.isEstimated!==undefined&&typeof s.isEstimated!=='boolean'))add(p,'缺考/预估标志无效');
   let total=0,entered=0;const typeMap=new Map((exam.types||[]).filter(plain).map(t=>[t.name,t.max]));
   const typeMetaMap=new Map((exam.types||[]).filter(plain).map(t=>[t.name,t]));
   if(plain(s.questionCounts))for(const [name,count]of Object.entries(s.questionCounts)){const type=typeMetaMap.get(name);if(!Number.isInteger(count)||count<0)add(p+'.questionCounts.'+name,'正确题数必须为非负整数');else if(!type)warn(p+'.questionCounts.'+name,'题型已不存在，原题数保留');else if(Number.isInteger(type.questionCount)&&count>type.questionCount)warn(p+'.questionCounts.'+name,`正确题数 ${count} 超过模板题数 ${type.questionCount}，原值保留`);}
   let comparable=true;
   for(const [k,v]of Object.entries(s.details)){
    if(v==null||v==='')continue;
    if(typeof v!=='number'||!Number.isFinite(v)){comparable=false;add(p+'.'+k,`成绩不是有效数值（当前值：${String(v)}）；考试：${exam.name} · ${exam.date}`);continue;}
    // Sum every numeric value, including out-of-range fields, so a range error does not fabricate a second total mismatch.
    total+=v;entered++;
    if(!typeMap.has(k)){warn(p+'.'+k,`题型不属于对应考试，按原字段保留；考试：${exam.name} · ${exam.date}`);continue;}
    if(v<0||v>typeMap.get(k))warn(p+'.'+k,`当前 ${v} 分，题型满分 ${typeMap.get(k)} 分，超出名义范围 0–${typeMap.get(k)}，可能为合并录入，原分数保留；考试：${exam.name} · ${exam.date}`);
   }
   if(typeof s.total!=='number'||!Number.isFinite(s.total))add(p+'.total',`总分 ${String(s.total)} 无效或超出整卷满分 ${exam.maxTotal}；考试：${exam.name} · ${exam.date}`);
   else if(s.total<0||s.total>exam.maxTotal)warn(p+'.total',`记录总分 ${s.total} 超出名义整卷范围，按原值保留；考试：${exam.name} · ${exam.date}`);
   if(typeof s.total==='number'&&comparable&&Math.abs(total-s.total)>.11)warn(p+'.total',`记录总分 ${s.total} 与题型实际合计 ${Number(total.toFixed(4))} 不一致，可能为总分或合并录入，均按原值保留；考试：${exam.name} · ${exam.date}`);
   if(s.examAbsent&&(entered>0||s.total!==0))warn(p,'缺考标志与已有成绩并存，按原值保留，不清空');
   if(s.estimatedTotal!==undefined){if(typeof s.estimatedTotal!=='number'||!Number.isFinite(s.estimatedTotal))add(p+'.estimatedTotal','预估总分不是数值');else if(s.estimatedTotal<0||s.estimatedTotal>exam.maxTotal)warn(p+'.estimatedTotal','预估总分超出名义范围，按原值保留');}
   if(!s.examAbsent&&entered<exam.types?.length)warn(p,'部分录入/未录入；本版不计入完整实考总体，已录有效题型可独立统计');
   if(!s.examAbsent&&entered&&s.total===0)warn(p,'零分已保留；本版完整零分纳入实考总体，旧客户端统计口径可能不同');
  });
  const templates=new Map();d.examTemplates.forEach((t,i)=>{const p=`模板[${i+1}]`;if(!plain(t)){add(p,'必须为对象');return;}id(t.id,p,templates);ts(t,p);if(!text(t.name)||!Array.isArray(t.types)||!t.types.length)add(p,'模板名称或题型无效');else{const names=new Set();t.types.forEach(x=>{if(!plain(x)||!text(x.name)||names.has(x.name)||typeof x.max!=='number'||!Number.isFinite(x.max)||x.max<=0)add(p,'题型无效或重复');else{names.add(x.name);if(x.questionCount!==undefined&&(!Number.isInteger(x.questionCount)||x.questionCount<=0))add(p+'.types.'+x.name,'题数必须为正整数');if(x.manualScore!==undefined&&typeof x.manualScore!=='boolean')add(p+'.types.'+x.name,'手动录分标记无效');}});}});
  state.deleted??=clone(d.__deleted||{students:{},exams:{},scores:{}});
  if(!plain(state.deleted))add('deleted','必须为对象');else for(const k of ['students','exams','scores']){state.deleted[k]??={};if(!plain(state.deleted[k]))add('deleted.'+k,'必须为对象');else for(const [id,v]of Object.entries(state.deleted[k])){if(!stamp(v))add('deleted.'+k+'.'+id,'删除时间戳无效');const record=k==='students'?students.get(id):k==='exams'?exams.get(id):scoreMap.get(id);if(record&&(v>=(record._ts||0)))add('deleted.'+k+'.'+id,'墓碑与现存记录冲突，需核对后导入');}}
  if(d.__deleted&&JSON.stringify(d.__deleted)!==JSON.stringify(state.deleted))add('data.__deleted','与顶层删除墓碑不同，请先核对');
  state.syncMeta??={};if(!plain(state.syncMeta))add('syncMeta','必须为对象');else for(const k of ['lastCloudTs','lastPulledAt','lastPushedAt','last_synced_at'])if(state.syncMeta[k]!==undefined&&!stamp(state.syncMeta[k]))add('syncMeta.'+k,'同步时间戳无效');
  const focus={campuses:[],grades:[],phases:[],tClasses:[],tags:[]};state.globalFocus??=focus;
  if(!plain(state.globalFocus))add('globalFocus','必须为对象');else for(const k of Object.keys(focus)){state.globalFocus[k]??=[];if(!Array.isArray(state.globalFocus[k])||state.globalFocus[k].some(x=>typeof x!=='string'))add('globalFocus.'+k,'必须为字符串数组');}
  state.trendPhases??=[];state.currentTrendPredictSeries??=[];
  if(!Array.isArray(state.trendPhases)||!Array.isArray(state.currentTrendPredictSeries))add('趋势状态','必须为数组');
  if(state.currentExamId&&!exams.has(state.currentExamId)){warn('当前考试','原考试不存在，使用最新日期考试');state.currentExamId=null;}
  state.currentExamId??=[...d.exams].sort((a,b)=>String(b.date).localeCompare(String(a.date)))[0]?.id||'';
  state.currentAnalysisType='overview';state.currentView='analysis';
  return{errors,warnings,state,summary:{students:d.students.length,exams:d.exams.length,scores:d.scores.length,templates:d.examTemplates.length},sourceKind:fromBundle?'2.0 离线副本':source.globalFocus?'1.0 本机备份':'1.0 云端快照'};
 };
 M.read=function(storage){const raw=storage.getItem(M.key);if(!raw)return null;let slot;try{slot=M.decode(raw);}catch{throw Error('离线副本损坏，已保留原内容；请返回试导入入口恢复');}if(slot?.format!==M.format||!plain(slot.state))throw Error('离线副本格式无效，原内容未被覆盖');return slot;};
 M.commit=function(storage,raw,expected,sourceRaw=raw){
  const staged=M.stage(raw);if(staged.errors.length)throw Error('校验未通过，禁止写入');
  const current=storage.getItem(M.key);if(current!==expected)throw Error('数据副本已在其他页面变化，请重新预览');
  // One atomic localStorage cell holds current, rollback and the exact source. Quota failure leaves the old cell intact.
  let previous=null,previousDamagedRaw=null;
  if(current){try{const old=M.read(storage),check=M.stage(JSON.stringify(old.state));if(check.errors.length)previousDamagedRaw=current;else previous=old.state;}catch{previousDamagedRaw=current;}}
  const slot={format:M.format,importedAt:new Date().toISOString(),sourceRaw,state:staged.state,previous,...(previousDamagedRaw!==null?{previousDamagedRaw}:{})};
  const encoded=M.encode(slot);storage.setItem(M.key,encoded);
  if(storage.getItem(M.key)!==encoded)throw Error('写入回读不一致，请重新打开入口检查，不进入分析页');
  return slot;
 };
 M.rollback=function(storage,expected){const current=storage.getItem(M.key);if(current!==expected)throw Error('副本已变化，请重新打开入口');const slot=M.read(storage);if(!slot?.previous)throw Error('没有上一份副本');const next={...slot,state:slot.previous,previous:slot.state};storage.setItem(M.key,M.encode(next));return next;};
 M.clear=function(storage,expected){
  const current=storage.getItem(M.key);if(current!==expected)throw Error('副本已在其他页面变化，请重新加载');
  const slot=M.read(storage);if(!slot)throw Error('没有可清空的数据副本');
  const state={data:{students:[],exams:[],scores:[],examTemplates:[]},deleted:{students:{},exams:{},scores:{},examTemplates:{}},syncMeta:{},globalFocus:{campuses:[],grades:[],phases:[],tClasses:[],tags:[]},currentExamId:'',currentAnalysisType:'overview',currentView:'analysis',trendPhases:[],currentTrendPredictSeries:[]};
  const encoded=M.encode({...slot,generation:crypto.randomUUID(),state,previous:clone(slot.state)});storage.setItem(M.key,encoded);
  if(storage.getItem(M.key)!==encoded)throw Error('清空后的回读不一致，请重新加载检查');
 };
 M.loadStore=function(store){
  const slot=M.read(localStorage);if(!slot)throw Error('尚未导入，请先打开数据试导入入口');
  const staged=M.stage(JSON.stringify(slot.state));if(staged.errors.length)throw Error('离线副本校验失败，原内容保留；请回到导入入口查看');
  store.state=staged.state;store.rebuildScoreIndex();store._migrationRaw=localStorage.getItem(M.key);
 };
 M.persistStore=function(store){
  const current=localStorage.getItem(M.key);if(current!==store._migrationRaw){throw Error('本机保存冲突：本页录入仍保留，请先导出备份，再重新加载。');}
  const slot=M.read(localStorage),next=M.encode({...slot,state:store.state});
  try{localStorage.setItem(M.key,next);store._migrationRaw=next;}
  catch(error){store.hasUnsavedChanges=true;window.alert?.('本机保存失败，当前修改仍保留在页面中，尚未写入本机。请先导出备份并检查浏览器空间，暂勿关闭或刷新。');throw error;}
 };
})();

;
/* Live version: no demo data or automatic login. */
if (window.gk2ReleaseTest) {
/* Entirely fictional, deterministic fixtures. No production reads. */
(() => {
 const students=[],exams=[],scores=[];
 const campuses=['青岚校区','星河校区'];
 for (let c=0;c<2;c++) for(let g=0;g<2;g++) for(let b=0;b<2;b++) for(let n=0;n<12;n++) {
  const i=students.length;
  const campus=campuses[c],grade=`${2024+g}级`,teachingClass=`日语${b?'B':'A'}班`;
  students.push({id:`demo-s${i}`,name:`模拟学生${String(i+1).padStart(3,'0')}`,campus,grade,teachingClass,adminClass:`${b+1}班`,tags:n%5===0?['重点关注']:[],classHistory:[{campus,teachingClass,from:'2024-09-01',to:null}],_ts:100+i});
 }
 // Transfer within the same authorized campus; history is preserved by date.
 students[12].classHistory=[{campus:campuses[0],teachingClass:'日语A班',from:'2024-09-01',to:'2026-09-20'},{campus:campuses[0],teachingClass:'日语B班',from:'2026-09-21',to:null}];
 for(let g=0;g<2;g++) for(let e=0;e<4;e++) {
  const maxTotal=e===1?100:150;
  const types=maxTotal===100?[{name:'听力',max:20},{name:'阅读',max:35},{name:'语言运用',max:25},{name:'写作',max:20}]:[{name:'听力',max:30},{name:'阅读',max:50},{name:'语言运用',max:40},{name:'写作',max:30}];
  const exam={id:`demo-e${g}-${e}`,name:['开学诊断','阶段测评','九月联考','十月学情测评'][e],date:['2026-09-05','2026-09-18','2026-09-28','2026-10-12'][e],grade:`${2024+g}级`,campuses,types,maxTotal,_ts:1000+e};exams.push(exam);
  students.filter(s=>s.grade===exam.grade).forEach((s,i)=>{
   if(e===3&&i%19===7) return; // no record
   const absent=e===3&&i%23===4;
   const zero=e===3&&i===2;
   const partial=e===3&&i===9;
   const details={};
   types.forEach((t,k)=>{if(absent || (partial&&k>0)) return;const rate=.20+((i*7)%77)/100+e*.012+[0,-.15,.05,.07][k];details[t.name]=zero?0:Math.round(t.max*Math.max(0,Math.min(.98,rate))*10)/10;});
   scores.push({studentId:s.id,examId:exam.id,details,total:absent?0:Math.round(Object.values(details).reduce((a,b)=>a+b,0)*10)/10,examAbsent:absent,isEstimated:false,estimatedTotal:Math.round(maxTotal*.65),_ts:2000+e});
  });
 }
 const state={data:{students,exams,scores,examTemplates:[{id:'demo-template',name:'模拟日语卷',types:exams[0].types,_ts:1}]},deleted:{students:{},exams:{},scores:{}},syncMeta:{},globalFocus:{campuses:[],grades:['2024级'],phases:[],tClasses:[],tags:[]},currentExamId:'demo-e0-3',currentAnalysisType:'overview',trendPhases:[],currentTrendPredictSeries:[]};
 window.gk2Demo=Object.freeze({create:()=>JSON.parse(JSON.stringify(state)),roles:[{mode:'admin'},{mode:'teacher',campus:'青岚校区',grade:'2024级',classId:'日语A班'}]});
 if (!localStorage.getItem('gakuten_data_v1') && !localStorage.getItem('gakuten_migration_slot')) localStorage.setItem('gakuten_data_v1',JSON.stringify(state));
 // Isolated preview only: explicit role switcher offers fictional admin/teacher roles.
 if (!localStorage.getItem('gakuten_migration_slot') && !localStorage.getItem('gakuten_auth') && !sessionStorage.getItem('gk2_logged_out')) localStorage.setItem('gakuten_auth',JSON.stringify({mode:'admin'}));
})();

}

if (window.gk2TeacherWorkspaceId && window.gk2Migration) window.gk2Migration.key += ':' + window.gk2TeacherWorkspaceId;
