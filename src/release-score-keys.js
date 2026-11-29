/* Normalize legacy score tombstones and durable queues without guessing ownership. */
(() => {
 const tuple=row=>JSON.stringify([row.studentId,row.examId]);
 function normalize(snapshot, other){
  const sources=[snapshot,other].filter(Boolean),students=new Set(),exams=new Set();
  for(const source of sources){for(const row of source.data?.students||[])students.add(row.id);for(const row of source.data?.exams||[])exams.add(row.id);for(const row of source.data?.scores||[]){students.add(row.studentId);exams.add(row.examId);}for(const id of Object.keys(source.deleted?.students||{}))students.add(id);for(const id of Object.keys(source.deleted?.exams||{}))exams.add(id);}
  const top=snapshot.deleted?.scores,nested=snapshot.data?.__deleted?.scores;const signature=value=>JSON.stringify(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)));if(top&&nested&&signature(top)!==signature(nested))throw Error('两份成绩删除记录不一致，请管理员核对，未继续合并。');
  const source=snapshot.deleted?.scores||snapshot.data?.__deleted?.scores||{},out={};
  for(const [key,ts] of Object.entries(source)){let id=key;
   if(key.startsWith('[')){const pair=JSON.parse(key);if(!Array.isArray(pair)||pair.length!==2||pair.some(x=>typeof x!=='string'))throw Error('成绩删除记录编号无效');id=JSON.stringify(pair);}
   else{const matches=[];for(let i=key.indexOf('_');i!==-1;i=key.indexOf('_',i+1))if(students.has(key.slice(0,i))&&exams.has(key.slice(i+1)))matches.push(JSON.stringify([key.slice(0,i),key.slice(i+1)]));if(matches.length>1)throw Error('旧成绩删除记录对应多个学生和考试，已停止同步，请管理员核对：'+key);if(matches.length===1)id=matches[0];}
   out[id]=Math.max(out[id]||0,ts);
  }
  snapshot.deleted||={};snapshot.deleted.scores=out;if(snapshot.data?.__deleted)snapshot.data.__deleted.scores=out;
  return snapshot;
 }
 const shape=Store.prototype.ensureSyncShape;
 Store.prototype.ensureSyncShape=function(){shape.call(this);normalize(this.state);for(const delta of [this.pendingDelta,this._syncInFlight,this.state.localSync?.pending,this.state.localSync?.inFlight]){if(!delta)continue;if(delta.scores)delta.scores=Object.fromEntries(Object.values(delta.scores).map(row=>[tuple(row),row]));if(delta.deleted?.scores){const holder={data:this.state.data,deleted:delta.deleted};normalize(holder,this.state);delta.deleted.scores=holder.deleted.scores;}}};
 const cloud=Sync.prototype.normalizeCloud;
 Sync.prototype.normalizeCloud=function(value){const copy=structuredClone(value);normalize(copy,this.store.state);normalize(this.store.state,copy);return cloud.call(this,copy);};
 window.gk2NormalizeScoreKeys=normalize;
})();
