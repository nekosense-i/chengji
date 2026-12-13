/* Forecasts are separate from official scores and teacher targets.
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
    // One result per anchor, even after many daily snapshots or a late score entry.
    function match(rows,snapshots){
        const byStudent=new Map(), pairs=[];
        for(const sample of snapshots){
            if(!byStudent.has(sample.id))byStudent.set(sample.id,[]);
            byStudent.get(sample.id).push(sample);
        }
        for(const row of rows){
            const chosen=new Map();
            for(const p of byStudent.get(row.s.id)||[]){
                const history=row.valid.filter(v=>signature(v.exam)===p.signature);
                const anchor=history.findIndex(v=>JSON.stringify([row.s.id,v.exam.id])===p.key&&v.exam.date===p.date);
                if(anchor<0||p.frozenDay<p.date)continue;
                const next=history[anchor+1];
                if(!next){
                    if(p.key===row.key&&p.manual!==false)row.frozen=p;
                    continue;
                }
                if(p.frozenDay>=next.exam.date)continue;
                const old=chosen.get(p.key);
                if(!old||(old.manual===false&&(p.manual!==false||p.frozenDay>old.frozenDay)))
                    chosen.set(p.key,{...p,actual:next.total,exam:next.exam.id,examName:next.exam.name,name:row.s.name});
            }
            pairs.push(...chosen.values());
        }
        return pairs;
    }
    async function run(background, review=false){
        const {data}=this.store.state, auth=window.__gakutenAuth.getAuth();
        if(!auth)return;
        const cloud=!window.gk2ReleaseTest&&(auth.cloudAdmin||auth.sharedDirectory);
        if(background&&!cloud)return;
        const stamp=JSON.stringify(auth), today=date();
        const sameAccount=()=>JSON.stringify(window.__gakutenAuth.getAuth())===stamp;
        const people=data.students.filter(s=>this._studentMatchesFocusForExam(s,null,background?{}:undefined)&&s.teachingCategory!=='study-abroad');
        let d,body;
        if(!background && !review){
            d=document.createElement('dialog');
            d.className='gk2-drill study-forecast';
            d.innerHTML='<header><h3>下次考试系统估分</h3><button type="button">关闭</button></header><div class="gk2-drill-body">正在核对同卷型实考和学习记录…</div>';
            d.querySelector('button').onclick=()=>d.close();
            d.onclose=()=>d.remove();document.body.append(d);d.showModal();
            body=d.lastElementChild;
        }
        if(!people.length){if(review)return {pairs:[],note:'当前范围没有可用的在班学生。'};if(body)body.textContent='当前范围没有可用的在班学生，请先选择教学班。';return}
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
            return {s,latest,history,goal,valid,key:latest&&JSON.stringify([s.id,latest.id])};
        });
        if(background&&!rows.some(r=>r.history.length>=2))return;
        const storageKey='gk2_study_forecast_v1:'+JSON.stringify([window.gk2ReleaseTest?'test':'live',auth.teacherId||auth.mode]);
        let local=[],localWarning='';
        try{
            const old=JSON.parse(localStorage.getItem(storageKey)||'[]');
            if(!Array.isArray(old))throw Error('本机记录格式错误');
            local=old;
        }catch(error){localWarning='本机旧记录无法读取，原数据已保留。'}
        const request=extra=>window.gk2TeacherAccounts.directoryRequest('roster?scope=study-forecast',{
            ids:people.map(s=>s.id),userId:auth.teacherId||'admin',...extra});
        let records={},note='未连接共享名单，仅查看历史成绩。',snapshots=local,ready=false;
        const fixture=window.gk2ReleaseTest&&location.hostname==='127.0.0.1'&&document.getElementById('study-local-fixture');
        if(fixture){
            records=JSON.parse(fixture.textContent);
            note='本机测试班 · 已关联 '+people.filter(s=>Object.hasOwn(records,s.id)).length+' 人。';
        }else if(cloud){
            try{
                const since=rows.map(r=>r.latest?.date).filter(Boolean).sort()[0]||today;
                const cutoffs=Object.create(null);
                for(const {s,valid} of rows){
                    const previous=new Map();
                    cutoffs[s.id]=[];
                    for(const {exam} of valid){
                        const type=signature(exam);
                        if(previous.has(type))cutoffs[s.id].push([previous.get(type),exam.date]);
                        previous.set(type,exam.id);
                    }
                }
                const response=await request({since,cutoffs});
                if(!response.records||!Array.isArray(response.snapshots))throw Error('云端版本不匹配');
                records=response.records;
                snapshots=response.snapshots;
                ready=true;
                note='Gakupo 已关联 '+people.filter(s=>Object.hasOwn(records,s.id)).length+' / '+people.length+' 人。';
            }catch(error){
                if(background||review)throw error;
                note='云端读取失败，本次未自动保存。'+error.message;
            }
        }
        if(!sameAccount()||(d&&!d.open)){d?.close();return}
        const manual=new Set(snapshots.filter(p=>p.manual!==false).map(p=>p.key));
        const legacy=ready?local.filter(p=>Object.hasOwn(records,p.id)&&!manual.has(p.key)):[];
        const pairs=match(rows,snapshots.concat(legacy)),pending=[],plans=[];
        if(review)return {pairs,note:note+localWarning};
        for(const row of rows){
            const {s,latest,history}=row;
            if(!latest)continue;
            const events=(records[s.id]||[]).filter(e=>e.date>latest.date&&e.date<=today).sort((a,b)=>a.date.localeCompare(b.date)||a.at-b.at);
            row.observation=summarize(events);
            row.linked=Object.hasOwn(records,s.id);
            row.signature=signature(latest);
            if(history.length<2||!row.linked)continue;
            const samples=pairs.filter(p=>p.signature===row.signature);
            const options=[null,-1,0,1].map(t=>estimate(history,t,samples,latest.maxTotal));
            plans.push({id:s.id,key:row.key,date:latest.date,signature:row.signature,options});
        }
        let saved=false;
        if(ready&&(plans.length||legacy.length)){
            try{
                const result=await request({plans,legacy});
                if(!sameAccount()||(d&&!d.open)){d?.close();return}
                const fresh=new Map(result.snapshots.filter(p=>p.frozenDay===result.today&&!p.manual).map(p=>[p.key,p]));
                for(const row of rows)row.auto=fresh.get(row.key);
                saved=true;
                note+=' 今日云端已保存 '+rows.filter(r=>r.auto).length+' 人。';
            }catch(error){
                if(background)throw error;
                note+=' 本次云端保存失败。'+error.message;
            }
        }
        if(background)return;
        if(!sameAccount()||!d.open){d.close();return}
        note+=localWarning;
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
            const estimateNow=latest&&estimate(history,o.trend,pairs.filter(p=>p.signature===row.signature),latest.maxTotal);
            const prediction=row.frozen||row.auto||estimateNow;
            if(estimateNow&&!row.frozen&&row.linked&&(cloud?row.auto:!localWarning))pending.push({key:row.key,id:s.id,date:latest.date,signature:row.signature,trend:o.trend,...estimateNow,frozenDay:today,at:Date.now(),summary:o.summary});
            const status=prediction?.trained?'研究估分':prediction?.calibrated?'历史估分':'历史范围';
            const obs=!latest?'缺少实考':!row.linked?'无关联记录':o.summary;
            const band=prediction?prediction.band.join('～'):'暂不估分';
            return '<tr><td>'+escape(s.name)+'</td><td>'+(history.at(-1)?.total??'—')+'</td><td>'+(goal>0?Number(goal):'—')+'</td><td><b>'+band+'</b><small>'+(prediction?status+(row.frozen?' · 已冻结':row.auto?' · 自动保存':''):'同卷型实考不足')+'</small></td><td><details><summary>'+escape(!row.linked||!latest?obs:o.trend===null?'证据不足 · '+o.count+' 次':o.trend>0?'近期改善':o.trend<0?'近期下降':'变化不明显')+'</summary>'+escape(obs)+'<br>同卷型实考 '+history.slice(-4).map(v=>v.total).join(' → ')+(latest?' · '+escape(latest.name):'')+(row.frozen?'<br>冻结时 · '+escape(row.frozen.summary):'')+'</details></td></tr>';
        }).join('');
        const matched=pairs.filter(p=>p.trained);
        body.innerHTML='<p>'+escape(note)+' 教师目标取当前所选考试。最近最多四次同卷型实考用于历史参考，换卷时请谨慎使用。</p>'+
            '<p>历史范围仅表示历次最低至最高分。积累至少 20 条同趋势考后结果且跨两个考次后，才使用学习表现修正。区间覆盖率待验证。</p>'+
            '<div class="study-freeze"><button type="button" '+(!pending.length?'disabled':'')+'>冻结本次参考（'+pending.length+' 人）</button><span>'+(cloud?'每天自动保存，考后取考前最后一份。手动冻结优先。':'仅保存在当前浏览器，不修改实考和目标。')+'</span></div>'+
            (pairs.length?'<p>考后核对 · '+pairs.length+' 人次<br>历史基线　'+metric(pairs,'baseCenter','baseline')+'</p>':'')+
            (pairs.length?'<details><summary>查看考后明细</summary><table><thead><tr><th>学生</th><th>考试</th><th>考前记录</th><th>参考区间</th><th>实考</th><th>绝对误差</th></tr></thead><tbody>'+pairs.map(p=>'<tr><td>'+escape(p.name)+'</td><td>'+escape(p.examName)+'</td><td>'+escape(p.frozenDay)+(p.manual===false?' 自动':p.legacy?' 本机迁入':' 手动')+'</td><td>'+p.band.join('～')+'</td><td>'+p.actual+'</td><td>'+round(Math.abs(p.actual-p.center))+'</td></tr>').join('')+'</tbody></table></details>':'')+
            (matched.length?'<p>同批比较 · '+matched.length+' 人次<br>仅历史　'+metric(matched,'baseCenter','baseline')+'<br>含日常　'+metric(matched,'center','band')+'</p>':'')+
            (distributions.length?'<details><summary>近期作业分布 · 仅含已核实评级</summary>'+distributions.map(t=>'<p>'+escape(t.date+' · '+t.room+' · '+t.name)+'　'+t.grades.length+' 人　'+[...'ABCDE'].map(g=>g+' '+t.grades.filter(v=>v===g).length).join(' / ')+'</p>').join('')+'</details>':'')+
            '<table><thead><tr><th>学生</th><th>上次实考</th><th>教师目标</th><th>参考区间</th><th>近期依据</th></tr></thead><tbody>'+html+'</tbody></table>';
        body.querySelector('button').onclick=async event=>{
            if(!sameAccount()){d.close();return}
            if(cloud){
                if(!saved)return;
                const button=event.currentTarget;
                button.disabled=true;
                try{
                    await request({freeze:pending.map(p=>p.key)});
                    if(!sameAccount()||!d.open)return;
                    d.close();
                    await this.openStudyForecast();
                }catch(error){
                    button.disabled=false;
                    button.nextElementSibling.textContent='冻结失败。'+error.message;
                }
                return;
            }
            const current=JSON.parse(localStorage.getItem(storageKey)||'[]'), ids=new Set(current.map(p=>p.key));
            try{localStorage.setItem(storageKey,JSON.stringify(current.concat(pending.filter(p=>!ids.has(p.key)))))}
            catch(error){event.target.nextElementSibling.textContent='保存失败，请检查浏览器存储空间。';return}
            event.target.disabled=true;event.target.textContent='已冻结 · '+today;
        };
    }
    UI.prototype.readStudyForecastReview=function(){return run.call(this,false,true)};
    UI.prototype.openStudyForecast=function(){return run.call(this,false)};
    let timer,busy=false;
    function schedule(){
        clearTimeout(timer);
        timer=setTimeout(async()=>{
            if(busy||document.hidden||!navigator.onLine||!window.app?.ui)return;
            busy=true;
            try{await run.call(window.app.ui,true)}
            catch(error){console.warn('估分自动保存未完成',error.message)}
            finally{busy=false}
        },3000);
    }
    for(const event of ['load','online','gk2-auth-changed','gk2-grades-confirmed'])window.addEventListener(event,schedule);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
    setInterval(schedule,30*60*1000);
})();
