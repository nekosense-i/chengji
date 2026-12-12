/* Forecasts are local, separate from official scores and teacher targets.
   Only snapshots taken before an exam can be paired with its result. */
(() => {
    const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
    const round=n=>Math.round(n*10)/10;
    const date=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
    const signature=e=>JSON.stringify([e.grade,e.maxTotal,(e.types||[]).map(t=>[t.name,t.max]),e.assessmentRule?.kind||'']);
    const escape=Utils.escapeHTML;
    function summarize(records){
        const hw=records.filter(r=>r.field==='hw'), dt=records.filter(r=>r.field==='dt');
        const usable=hw.filter(r=>['band','exact'].includes(r.measure)&&/^[A-E]$/.test(r.first));
        const groups=new Map();
        for(const r of usable){
            const id=JSON.stringify([r.name,r.limits,r.parts||[]]);
            if(!groups.has(id))groups.set(id,[]);
            groups.get(id).push(r);
        }
        const lines=[],directions=[];
        for(const rows of groups.values()){
            const recent=rows.slice(-6);
            const parts=recent[0].parts;
            lines.push(recent[0].name+(parts?.length?'（'+parts.join('、')+'，整份评级）':'')+' '+recent.map(r=>r.first).join(' → '));
            if(recent.length<4)continue;
            // Compare non-overlapping bounds, never impute a precise score for a band.
            const bounds=recent.map(r=>{
                if(r.measure==='exact'&&r.n>0){const p=100*(r.n-r.wrong)/r.n;return [p,p]}
                const i='ABCDE'.indexOf(r.first);
                return [[...r.limits,0][i],[100,...r.limits][i]];
            });
            const size=Math.floor(bounds.length/2);
            const avg=(xs,i)=>mean(xs.map(b=>b[i]));
            const early=bounds.slice(0,size),late=bounds.slice(-size);
            directions.push(avg(late,0)>avg(early,1)?1:avg(late,1)<avg(early,0)?-1:0);
        }
        const tests=dt.filter(r=>r.measure==='threshold'&&Number.isFinite(r.threshold));
        const comparable=tests.filter(r=>r.name===tests.at(-1)?.name && r.threshold===tests.at(-1)?.threshold).slice(-6);
        if(comparable.length>=4){
            const precise=comparable.every(r=>Number.isFinite(r.wrong)&&r.n>0);
            const pass=r=>precise?1-r.wrong/r.n:Number(['pass','full'].includes(r.first));
            const size=Math.floor(comparable.length/2);
            directions.push(Math.sign(mean(comparable.slice(-size).map(pass))-mean(comparable.slice(0,size).map(pass))));
        }
        const count=(items,fn)=>items.filter(fn).length;
        const missing=count(hw,r=>r.first==='none'||r.late), absent=count(records,r=>r.field==='att');
        if(dt.length)lines.push('过关首过 '+count(dt,r=>['pass','full'].includes(r.first))+'/'+dt.length+'，重过 '+count(dt,r=>r.retest)+' 次');
        if(hw.some(r=>r.corrected))lines.push('已订正 '+count(hw,r=>r.corrected)+' 次');
        if(missing)lines.push('确认缺交 '+missing+' 次，其中补交 '+count(hw,r=>r.late)+' 次');
        if(absent)lines.push('请假或缺课 '+absent+' 次');
        if(hw.some(r=>r.first==='ungraded'))lines.push('已交未批不计入评级');
        const trend=directions.length?Math.sign(mean(directions)):null;
        return {trend,summary:lines.join(' · ')||'暂无可用学习表现',count:usable.length+tests.length};
    }
    function estimate(history,trend,samples,max){
        const scores=history.map(r=>r.total).slice(-4);
        if(scores.length<2)return null;
        const center=round((scores.at(-1)+mean(scores.slice(0,-1)))/2);
        const clamp=n=>Math.min(max,Math.max(0,n));
        const base=[Math.floor(Math.min(...scores)),Math.ceil(Math.max(...scores))];
        const same=samples.filter(s=>s.trend===trend);
        // An experimental correction requires repeated, prospective, matched outcomes.
        const trained=trend!==null&&same.length>=20&&new Set(same.map(s=>s.exam)).size>=2;
        const delta=trained?mean(same.map(s=>s.actual-s.baseCenter)):0;
        const point=round(clamp(center+delta));
        function interval(errors,pointForInterval,fallback){
            if(errors.length<20)return fallback;
            const width=errors.sort((a,b)=>a-b)[Math.ceil(errors.length*.8)-1];
            return [clamp(Math.floor(pointForInterval-width)),clamp(Math.ceil(pointForInterval+width))];
        }
        const baseline=interval(samples.map(s=>Math.abs(s.actual-s.baseCenter)),center,base);
        const band=trained?interval(same.map(s=>Math.abs(s.actual-s.baseCenter-delta)),point,baseline):baseline;
        return {baseCenter:center,center:point,baseline,band,trained,calibrated:samples.length>=20};
    }
    const metric=(pairs,point,band)=>{
        const mae=mean(pairs.map(p=>Math.abs(p.actual-p[point])));
        const coverage=mean(pairs.map(p=>Number(p.actual>=p[band][0]&&p.actual<=p[band][1])));
        return '平均绝对误差 '+round(mae)+' 分，覆盖 '+round(coverage*100)+'%，平均宽度 '+round(mean(pairs.map(p=>p[band][1]-p[band][0])))+' 分';
    };
    UI.prototype.openStudyForecast=async function(){
        const {data}=this.store.state, auth=window.__gakutenAuth.getAuth();
        if(!auth)return;
        const stamp=JSON.stringify(auth), today=date();
        const people=data.students.filter(s=>this._studentMatchesFocusForExam(s)&&s.teachingCategory!=='study-abroad');
        const d=document.createElement('dialog');
        d.className='gk2-drill study-forecast';
        d.innerHTML='<header><h3>下次考试预估</h3><button type="button">关闭</button></header><div class="gk2-drill-body">正在核对同卷型实考和学习记录…</div>';
        d.querySelector('button').onclick=()=>d.close();
        d.onclose=()=>d.remove();document.body.append(d);d.showModal();
        const body=d.lastElementChild;
        if(!people.length){body.textContent='当前范围没有可用的在班学生，请先选择教学班。';return}
        const exams=data.exams.filter(e=>e.date&&e.date<=today&&e.maxTotal>0&&!e.assessmentRule?.kind?.startsWith('jlpt')&&!/JLPT/i.test(e.name)).sort((a,b)=>a.date.localeCompare(b.date));
        const rows=people.map(s=>{
            const valid=[];
            for(const e of exams){
                if(!Utils.canReadStudent(s,e)||!gk2Statistics.isStudentInExam(s,e))continue;
                const r=this.store.getScore(s.id,e.id), info=gk2Statistics.inspect(r,e);
                if(info.included||info.state==='historical-total-only')valid.push({exam:e,total:info.total});
            }
            const latest=valid.at(-1)?.exam;
            const history=latest?valid.filter(v=>signature(v.exam)===signature(latest)):[];
            const selected=data.exams.find(e=>e.id===this.store.state.currentExamId);
            const goal=selected&&Utils.canReadStudent(s,selected)?this.store.getScore(s.id,selected.id)?.estimatedTotal:null;
            return {s,latest,history,goal};
        });
        let records={},note='未连接共享名单，仅查看历史成绩。';
        const fixture=window.gk2ReleaseTest&&location.hostname==='127.0.0.1'&&document.getElementById('study-local-fixture');
        if(fixture){
            records=JSON.parse(fixture.textContent);
            note='本机测试班 · 已关联 '+people.filter(s=>Object.hasOwn(records,s.id)).length+' 人，刷新后读取最新登记。';
        }else if(!window.gk2ReleaseTest&&(auth.cloudAdmin||auth.sharedDirectory)){
            try{
                const since=rows.map(r=>r.latest?.date).filter(Boolean).sort()[0]||today;
                const response=await window.gk2TeacherAccounts.directoryRequest('roster?scope=study-evidence',{ids:people.map(s=>s.id),since,userId:auth.teacherId||'admin'});
                if(!response?.records)throw Error('共享服务尚未更新');
                records=response.records;
                note='Gakupo 已关联 '+people.filter(s=>Object.hasOwn(records,s.id)).length+' / '+people.length+' 人。';
            }catch(error){note='学习记录读取失败，仅显示历史参考。'+error.message}
        }
        const sameAccount=()=>JSON.stringify(window.__gakutenAuth.getAuth())===stamp;
        if(!d.open||!sameAccount()){d.close();return}
        const storageKey='gk2_study_forecast_v1:'+JSON.stringify([window.gk2ReleaseTest?'test':'live',auth.teacherId||auth.mode]);
        const snapshots=JSON.parse(localStorage.getItem(storageKey)||'[]');
        const pairs=[],pending=[];
        for(const row of rows){
            const {s,latest,history}=row;
            if(!latest)continue;
            row.key=JSON.stringify([s.id,latest.id]);
            const events=(records[s.id]||[]).filter(e=>e.date>latest.date&&e.date<=today).sort((a,b)=>a.date.localeCompare(b.date)||a.at-b.at);
            row.observation=summarize(events);
            row.linked=Object.hasOwn(records,s.id);
            row.signature=signature(latest);
            for(const sample of snapshots.filter(p=>p.id===s.id&&p.signature===row.signature)){
                const next=history.find(v=>v.exam.date>sample.date);
                if(next&&next.exam.date>sample.frozenDay)pairs.push({...sample,actual:next.total,exam:next.exam.id});
                if(row.key===sample.key)row.frozen=sample;
            }
        }
        const tasks=new Map();
        for(const row of rows)for(const e of records[row.s.id]||[]){
            if(!row.latest||e.date<=row.latest.date||e.field!=='hw'||!['band','exact'].includes(e.measure)||!/^[A-E]$/.test(e.first))continue;
            const key=JSON.stringify([row.s.campus,row.s.grade,row.s.teachingClass,e.date,e.name,e.parts||[],e.limits,e.n]);
            const task=tasks.get(key)||{date:e.date,name:e.name,room:row.s.teachingClass,grades:[]};
            task.grades.push(e.first);tasks.set(key,task);
        }
        const distributions=[...tasks.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,12);
        const html=rows.map(row=>{
            const {s,latest,history,goal,observation:o}=row;
            const samples=pairs.filter(p=>p.signature===row.signature);
            const estimateNow=latest&&estimate(history,o.trend,samples,latest.maxTotal);
            const prediction=row.frozen||estimateNow;
            if(estimateNow&&!row.frozen&&row.linked)pending.push({key:row.key,id:s.id,date:latest.date,signature:row.signature,trend:o.trend,...estimateNow,frozenDay:today,at:Date.now(),summary:o.summary});
            const status=prediction?.trained?'研究估分':prediction?.calibrated?'历史估分':'历史范围';
            const obs=!latest?'缺少实考':!row.linked?'无关联记录':o.summary;
            const band=prediction?prediction.band.join('～'):'暂不估分';
            return '<tr><td>'+escape(s.name)+'</td><td>'+(history.at(-1)?.total??'—')+'</td><td>'+(goal>0?Number(goal):'—')+'</td><td><b>'+band+'</b><small>'+(prediction?status+(row.frozen?' · 已冻结':''):'同卷型实考不足')+'</small></td><td><details><summary>'+escape(!row.linked||!latest?obs:o.trend===null?'证据不足 · '+o.count+' 次':o.trend>0?'近期改善':o.trend<0?'近期下降':'变化不明显')+'</summary>'+escape(obs)+'<br>同卷型实考 '+history.slice(-4).map(v=>v.total).join(' → ')+(latest?' · '+escape(latest.name):'')+(row.frozen?'<br>冻结时 · '+escape(row.frozen.summary):'')+'</details></td></tr>';
        }).join('');
        const matched=pairs.filter(p=>p.trained);
        body.innerHTML='<p>'+escape(note)+' 教师目标取当前所选考试。最近最多四次同卷型实考用于历史参考，换卷时请谨慎使用。</p>'+
            '<p>历史范围仅表示历次最低至最高分。积累至少 20 条同趋势考后结果且跨两个考次后，才使用学习表现修正。区间覆盖率待验证。</p>'+
            '<div class="study-freeze"><button type="button" '+(!pending.length?'disabled':'')+'>冻结本次参考（'+pending.length+' 人）</button><span>仅保存在当前浏览器，不修改实考和目标。</span></div>'+
            (pairs.length?'<p>考后核对 · '+pairs.length+' 人次<br>历史基线　'+metric(pairs,'baseCenter','baseline')+'</p>':'')+
            (matched.length?'<p>同批比较 · '+matched.length+' 人次<br>仅历史　'+metric(matched,'baseCenter','baseline')+'<br>含日常　'+metric(matched,'center','band')+'</p>':'')+
            (distributions.length?'<details><summary>近期作业分布 · 仅含已核实评级</summary>'+distributions.map(t=>'<p>'+escape(t.date+' · '+t.room+' · '+t.name)+'　'+t.grades.length+' 人　'+[...'ABCDE'].map(g=>g+' '+t.grades.filter(v=>v===g).length).join(' / ')+'</p>').join('')+'</details>':'')+
            '<table><thead><tr><th>学生</th><th>上次实考</th><th>教师目标</th><th>参考区间</th><th>近期依据</th></tr></thead><tbody>'+html+'</tbody></table>';
        body.querySelector('button').onclick=event=>{
            if(!sameAccount()){d.close();return}
            const current=JSON.parse(localStorage.getItem(storageKey)||'[]'), ids=new Set(current.map(p=>p.key));
            try{localStorage.setItem(storageKey,JSON.stringify(current.concat(pending.filter(p=>!ids.has(p.key)))))}
            catch(error){event.target.nextElementSibling.textContent='保存失败，请检查浏览器存储空间。';return}
            event.target.disabled=true;event.target.textContent='已冻结 · '+today;
        };
    };
})();
