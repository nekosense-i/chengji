(() => {
    const directory = window.gk2TeacherAccounts;
    UI.prototype.toggleStudentLeave = async function(id) {
        const student=this.store.state.data.students.find(s=>s.id===id);
        if (!student) return;
        await this.updStu(id,'leaveStatus',student.leaveStatus==='long' ? '' : 'long');
        if (!directory.sharedDirectoryAvailable()) this.renderStudents();
    };
    if (!directory.sharedDirectoryAvailable()) return;
    const actions = window.gk2SharedRoster;
    const auth = () => window.__gakutenAuth.getAuth();
    const request = (route, body) => directory.directoryRequest(route, body);
    const active = () => auth()?.mode === 'admin';
    let reading, writing, epoch;
    const localDate = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());
    const emptyFocus = () => ({campuses:[],grades:[],tClasses:[],phases:[],tags:[]});

    function rosterReviewMessage(ui,campus,{name,adminClass,grade,teachingClass}) {
        const comparableClass=value=>String(value || '').trim().replace(/^[-—]$/,'').replace(/^([0-9０-９]+)$/,'$1班');
        const requestedAdminClass=comparableClass(adminClass);
        const classes=new Set();
        for (const student of ui.currentRosterStudents()) {
            if (student.campus!==campus || student.grade!==grade || student.name?.trim()!==name) continue;
            const currentAdminClass=comparableClass(student.adminClass);
            if (!requestedAdminClass || !currentAdminClass || currentAdminClass===requestedAdminClass) classes.add(student.teachingClass);
        }
        if (classes.has(teachingClass)) {
            return '当前教学班已有名为「'+name+'」的档案。请核对身份和原行政班；原行政班可在本人负责的班级名单中编辑。';
        }
        if (classes.size) {
            return '「'+[...classes].join('」「')+'」已有名为「'+name+'」的在册学生。若是同一人，且两班同校区、同年级、同教学类别，请从原班使用「批量调班」保留原档案和成绩。';
        }
        return '同校区、同年级有可能重复的在册或历史档案，该记录可能超出你可查看的范围。请联系管理员核对「'+name+'」；若是同一人，请办理调班或恢复原档案。';
    }

    // 考试归属按天计算，展示调班路径时补回同一天经过的中间班级。
    const originalTransferSummary=Utils.getTransferSummary;
    Utils.getTransferSummary = student => {
        const identity=auth();
        const roster=identity?.sharedDirectory ? directory.teacherRoster(identity)
            : identity?.cloudAdmin ? window.app?.ui?.sharedAdminRoster : null;
        const events=roster?.studentTransfers?.get(student?.id);
        if (!events || !Utils.hasTransferred(student)) return originalTransferSummary(student);
        return student.classHistory.flatMap((entry,index)=>{
            const day=events.filter(event=>event.effectiveDate===entry.from && event.campus===entry.campus);
            if (day.length>1 && day[0].fromClass===student.classHistory[index-1]?.teachingClass &&
                day.at(-1).toClass===entry.teachingClass) return day.map(event=>event.toClass);
            return [entry.teachingClass];
        }).join(' → ');
    };

    UI.prototype.currentRosterStudents = function () {
        const identity=auth();
        const members=identity?.sharedDirectory ? directory.teacherRoster(identity)?.studentScopes
            : identity?.cloudAdmin ? this.sharedAdminRoster?.studentScopes : null;
        return this.store.state.data.students.filter(student=>{
            if (student.rosterMembership?.archivedAt != null) return false;
            if (!identity?.sharedDirectory && !identity?.cloudAdmin) return true;
            return members?.get(student.id)===JSON.stringify([student.campus,student.grade,student.teachingClass]);
        });
    };

    UI.prototype.getTeacherRosterFocus = function () {
        const identity=auth();
        if (this.cur!=='students' || !identity?.sharedDirectory) return null;
        const focus=this.teacherRosterFocus ??= emptyFocus();
        if (this.sharedRosterFilter && !directory.classScopes(identity).includes(this.sharedRosterFilter)) {
            this.sharedRosterFilter='';
            focus.tClasses=[];
        }
        return focus;
    };
    UI.prototype.matchesTeacherRosterScope = function (scope,focus,matchClass = true) {
        const [campus,grade]=JSON.parse(scope);
        return (!focus.campuses.length || focus.campuses.includes(campus)) &&
            (!focus.grades.length || focus.grades.includes(grade)) &&
            (!focus.phases.length || focus.phases.includes(Utils.calculatePhase(grade,localDate()))) &&
            (!matchClass || !this.sharedRosterFilter || this.sharedRosterFilter===scope);
    };
    UI.prototype.applyTeacherRosterFilter = function (changed,scope) {
        const focus=this.getTeacherRosterFocus();
        if (!focus) return false;
        this.pendingRosterStudent=null;
        if (changed==='class') {
            this.sharedRosterFilter=scope;
            focus.tClasses=scope ? [JSON.parse(scope)[2]] : [];
            focus.tags=[];
        } else {
            this.teacherRosterFocus=changed==='reset' ? emptyFocus() : this._readSidebarFocusFromDom(changed);
            if (['campuses','grades','phases','reset'].includes(changed)) this.sharedRosterFilter='';
            this.teacherRosterFocus.tClasses=this.sharedRosterFilter ? [JSON.parse(this.sharedRosterFilter)[2]] : [];
        }
        this.initGlobalFilters();
        this.renderStudents();
        window.gk2?.syncShell();
        return true;
    };
    UI.prototype.refreshTeacherRoster = function (identity) {
        const revision=directory.teacherRoster(identity)?.revision;
        if (revision===this.teacherRosterRevision || this.cur!=='students') return;
        this.teacherRosterRevision=revision;
        this.initGlobalFilters();
        this.renderStudents();
    };

    function acceptAdminRoster(state) {
        const {ui}=window.app;
        if (ui.sharedAdminRoster?.revision===state.revision) return;
        ui.sharedAdminRoster={
            revision:state.revision,
            classes:Object.values(state.classes).map(room=>room.info),
            ...directory.rosterStudentIndex(state.classes),
        };
        if (ui.cur==='students') { ui.initGlobalFilters();ui.renderStudents(); }
    }

    function apply(state) {
        const {ui,store} = window.app;
        acceptAdminRoster(state);
        const original = store.state.data;
        const data = structuredClone(original);
        const renamed = actions.applyRenames(state,data);
        const {changed,gradeChanges} = actions.project(state,data,{
            timestamp:Date.now(),effectiveDate:localDate(),
            participates:(student,exam)=>Utils.isStudentInExam(student,exam) && student.grade === exam.grade
        });
        if (gradeChanges.length) throw Error('共享名单包含跨年级的历史学生，请先核对其考试归属。');
        if (!changed.length && !renamed) return;
        const byId = new Map(changed.map(student=>[student.id,student]));
        const known = new Set(data.students.map(student=>student.id));
        data.students = data.students.map(student=>byId.get(student.id) || student)
            .concat(changed.filter(student=>!known.has(student.id)));
        store.state.data=data;
        try { store.save(); } catch(error) { store.state.data=original;throw error; }
        ui.refresh();
    }

    async function ensureReady() {
        const {sync,store} = window.app;
        if (!active()) throw Error('只有管理员可调整共享名单。');
        if (!sync.isEnabled() || sync.isPulling || sync.isPushing || store.hasPendingDelta()) {
            throw Error('请等成绩云同步完成后再更新名单。');
        }
        const before = store.state.syncMeta.lastPulledAt || 0;
        await sync.pull({manual:true});
        if (!active() || !(store.state.syncMeta.lastPulledAt > before) || store.state.syncMeta.lastError) {
            throw Error('未能确认云端成绩版本，名单暂未更新。');
        }
    }

    async function refresh() {
        if (!active() || reading || writing || !window.app?.store) return;
        const {ui,sync,store}=window.app;
        reading = true;
        if (ui.sharedAdminRosterError) {
            ui.sharedAdminRosterError=null;
            if (ui.cur==='students' && !ui.sharedAdminRoster) ui.renderStudents();
        }
        try {
            const state = await request('roster');
            if (!active() || writing) return;
            if (state.user?.role!=='admin') throw Object.assign(Error('请重新登录管理员账号。'),{status:403});
            acceptAdminRoster(state);
            if (state.revision === epoch) return;
            if (!sync.isEnabled() || sync.isPushing || sync.isPulling || store.hasPendingDelta() || recovery()) return;
            await ensureReady();
            apply(state);
            epoch = state.revision;
        } catch (error) {
            if (!active()) return;
            if (!ui.sharedAdminRoster) {
                ui.sharedAdminRosterError=error;
                if (ui.cur==='students') ui.renderStudents();
            } else if (error.status !== 401 && error.status !== 403) Utils.msg(error.message,'error');
        } finally {
            reading = false;
        }
    }

    const recovery=()=>window.app?.store?.state.sharedRosterRecovery;
    function rememberRecovery(){const store=window.app.store;store.state.sharedRosterRecovery={savedAt:Date.now()};store.writeLocalState();}
    async function finishRecovery(){
        const {store,sync}=window.app;
        if(store.hasPendingDelta()) await sync.manualSync();
        await ensureReady();
        const next=await request('roster');apply(next);
        if(store.hasPendingDelta()) await sync.manualSync();
        if(store.hasPendingDelta() || store.state.syncMeta.lastError)throw Error('成绩系统尚未确认保存，请重试完成这一步。');
        delete store.state.sharedRosterRecovery;store.writeLocalState();epoch=next.revision;
        document.getElementById('gk2-roster-recovery')?.remove();
    }
    UI.prototype.retrySharedRosterCompletion=async function(){
        if(writing)return;writing=true;
        try{await finishRecovery();Utils.msg('共享名单及成绩系统名单均已保存。','success');}
        catch(error){Utils.msg('共享名单已保存；成绩系统待完成。'+error.message,'error');}
        finally{writing=false;showRecovery();}
    };
    function showRecovery(){
        if(!active()||!recovery())return;
        let panel=document.getElementById('gk2-roster-recovery');
        if(!panel){panel=document.createElement('div');panel.id='gk2-roster-recovery';panel.setAttribute('role','status');panel.append(document.createTextNode('共享名单已保存；成绩系统尚待完成。重试仅继续成绩系统这一步。'));const button=document.createElement('button');button.type='button';button.textContent='继续完成成绩系统名单';button.onclick=()=>window.app.ui.retrySharedRosterCompletion();panel.append(button);document.getElementById('view-students')?.prepend(panel);}
    }
    async function update(command) {
        if (!active() || reading || writing) {
            Utils.msg('请用管理员账号，等当前名单同步完成后再操作。','error');
            return false;
        }
        if(recovery()){showRecovery();Utils.msg('上次共享名单已保存，请先继续完成成绩系统名单。','error');return false;}
        writing = true;
        try {
            const state = await request('roster');
            if (!active() || state.user?.role !== 'admin') throw Error('管理员会话已失效，请返回主登录页重新登录。');
            await ensureReady();
            apply(state);
            if (command.kind === 'import') {
                await request('roster-import',{userId:state.user.id,operationId:crypto.randomUUID(),rows:command.rows});
                rememberRecovery();
            } else {
                await actions.submit(state,command,request,crypto.randomUUID());
                rememberRecovery();
            }
            if (!active()) throw Error('名单已写入云端。请重新登录查看。');
            await finishRecovery();
            Utils.msg('共享名单及成绩系统名单均已保存。','success');
            return true;
        } catch (error) {
            showRecovery();
            Utils.msg(recovery() ? '共享名单已保存；成绩系统待完成。请点「继续完成成绩系统名单」，无需重复新增或修改。'+error.message : error.status === 401 || error.status === 403 ?
                '管理员会话已失效，请返回主登录页重新登录。' : error.message,'error');
            return false;
        } finally {
            writing = false;
        }
    }

    const openExam = UI.prototype.openExamModal;
    UI.prototype.openExamModal = function (...args) {
        const result = openExam.apply(this,args);
        if (active()) {
            const call = request('roster');
            this.sharedExamDirectory = {pending:true};
            const load = this.sharedExamDirectory;
            call.then(state=>Object.assign(load,{state,pending:false}),
                error=>Object.assign(load,{error,pending:false}));
        }
        return result;
    };
    UI.prototype.sharedExamParticipants = function (grade,classScope) {
        if (!active()) return null;
        const load = this.sharedExamDirectory;
        if (load?.pending) throw Error('正在读取参试班级，请稍候。');
        if (!load?.state) throw Error('未能读取共享班级，请重新打开新建考试窗口。');
        return actions.examParticipants(load.state,grade,classScope);
    };

    const edit = UI.prototype.updStu;
    function maintainTeacherRoster(ui,ids,action,fields) {
        const classes=directory.classInfo(auth());
        const byScope=new Map(classes.map(room=>[JSON.stringify([room.campus,room.grade,room.teachingClass]),room.id]));
        const students=new Map(ui.store.state.data.students.map(student=>[student.id,student]));
        const rows=[];
        for (const studentId of ids) {
            const student=students.get(studentId);
            const classId=student && byScope.get(JSON.stringify([student.campus,student.grade,student.teachingClass]));
            if (!classId || student.rosterMembership?.archivedAt != null) {
                Utils.msg('只能维护本人负责教学班的现有学生。','error');
                return Promise.resolve(false);
            }
            const row={studentId,classId};
            if (fields) {
                row.after=Object.fromEntries(Object.entries(fields).filter(([key,value])=>(student[key] || '')!==value));
                if (!Object.keys(row.after).length) continue;
                row.before=Object.fromEntries(Object.keys(row.after).map(key=>[key,student[key] || '']));
            }
            rows.push(row);
        }
        return rows.length ? ui.submitTeacherRosterMaintenance(action,rows) : Promise.resolve(true);
    }

    UI.prototype.updStu = function (id, field, value) {
        if (auth()?.sharedDirectory) {
            if (!['name','adminClass','leaveStatus'].includes(field)) {
                Utils.msg('班级变更请使用「批量调班」。','error');
                this.renderStudents();
                return false;
            }
            return maintainTeacherRoster(this,[id],'edit-roster',{[field]:String(value ?? '').trim()}).then(saved=>{
                this.renderStudents();
                if (saved) Utils.msg('学生资料已保存到云端。','success');
                return saved;
            });
        }
        if (!active() || !['name','adminClass','campus','teachingClass','grade','leaveStatus'].includes(field)) {
            return edit.call(this,id,field,value);
        }
        const student = this.store.state.data.students.find(item=>item.id===id);
        if (field === 'grade' && student && this.store.state.data.scores.some(score=>score.studentId===id &&
            !this.store.state.data.exams.find(exam=>exam.id===score.examId)?.sharedParticipants)) {
            Utils.msg('这个学生已有历史成绩，跨年级变更需要先核对考试归属。','error');
            this.refresh();
            return;
        }
        return update({kind:'edit',gakutenId:id,field,value:String(value ?? '').trim()});
    };

    const add = UI.prototype.doAddStudent;
    UI.prototype.doAddStudent = async function () {
        if (!active()) return add.call(this);
        const input = id => document.getElementById(id).value.trim();
        const profile = {
            name:input('as-name'),campus:input('as-campus'),grade:input('as-grade'),
            teachingClass:input('as-tclass') || '未分日语班',adminClass:input('as-aclass') || '-'
        };
        if (!profile.name || !profile.campus || !profile.grade) return Utils.msg('姓名、校区和年级为必填项','error');
        if (await update({kind:'add',profile,studentId:crypto.randomUUID(),classId:crypto.randomUUID()})) {
            document.getElementById('modal-add-student').close();
        }
    };

    const remove = UI.prototype._archiveRosterStudents;
    UI.prototype._archiveRosterStudents = function (ids) {
        if (auth()?.sharedDirectory) return maintainTeacherRoster(this,ids,'archive-roster');
        if (!active()) return remove.call(this,ids);
        return update({kind:'archive-many',gakutenIds:ids});
    };

    UI.prototype.addTeachingCategoryField = async function (dialog,kind,campus,grade,teachingClass) {
        if (!active() || kind !== 'teachingClass') return;
        const field = dialog.querySelector('[data-group-name]');
        const label = document.createElement('label');
        label.className = 'field-label';
        label.textContent = '教学类别';
        const select = document.createElement('select');
        select.setAttribute('aria-label','教学类别');
        for (const [name,id] of [['未分类',''],['高考日语','gaokao'],['留学','study-abroad']]) {
            select.add(new Option(name,id));
        }
        select.disabled = true;
        label.append(select);
        field.after(label);
        try {
            const state = await request('roster');
            const info = Object.values(state.classes).map(room=>room.info).find(info=>
                info.campus === campus && info.grade === grade && info.teachingClass === teachingClass);
            if (!info || !dialog.open) return;
            select.value = info.teachingCategory || '';
            select.dataset.initial = select.value;
            select.disabled = false;
        } catch (error) {
            label.remove();
            Utils.msg(error.message,'error');
        }
        select.dataset.sharedTeachingCategory = '';
    };

    UI.prototype.submitTeachingCategory = function (dialog,campus,grade,teachingClass,nextName) {
        const select = dialog.querySelector('[data-shared-teaching-category]');
        if (!select || select.disabled || select.value === select.dataset.initial) return null;
        if (nextName !== teachingClass) {
            Utils.msg('请先保存教学类别，再单独修改班级名称。','error');
            return Promise.resolve(false);
        }
        return update({kind:'set-category',campus,grade,teachingClass,category:select.value});
    };

    UI.prototype.submitSharedGroupRename = function (field,original,name,campus,grade) {
        const identity=auth();
        if (identity?.sharedDirectory) {
            const room=this.canEditEmptyRosterClass(field,campus,grade,original);
            if (!room) {
                Utils.msg('教师可更改本人负责的空班名称。其他分组改名请由管理员处理。','error');
                return Promise.resolve(false);
            }
            return (async()=>{
                try {
                    const result=await request('roster?scope=gakuten-class-edit',{
                        userId:identity.teacherId,classId:room.id,original,name,
                    });
                    if (this.sharedRosterFilter===JSON.stringify([campus,grade,original])) {
                        this.sharedRosterFilter=JSON.stringify([campus,grade,name]);
                        this.teacherRosterFocus.tClasses=[name];
                    }
                    await directory.acceptRosterUpdate(identity,result);
                    this.initGlobalFilters();
                    this.renderStudents();
                    window.gk2?.syncShell();
                    Utils.msg('班级名称已保存到云端。','success');
                    return true;
                } catch (error) { Utils.msg(error.message,'error');return false; }
            })();
        }
        if (!active()) return null;
        if (field === 'grade' && this.store.state.data.exams.some(exam=>exam.grade===original)) {
            Utils.msg('该年级已有考试，请先核对历史归属。','error');
            return Promise.resolve(false);
        }
        return update({kind:'rename-group',field,original,name,campus,grade});
    };
    UI.prototype.canEditEmptyRosterClass = function (field,campus,grade,name) {
        const identity=auth();
        if (field!=='teachingClass') return null;
        const match=room=>room.campus===campus && room.grade===grade && room.teachingClass===name;
        if (identity?.sharedDirectory) return this.store.state.data.students.some(row=>match(row) && row.rosterMembership?.archivedAt==null)
            ? null : directory.classInfo(identity).find(match);
        return active() && this.sharedAdminRoster?.classes.find(match);
    };

    UI.prototype.submitSharedRosterBulkEdit = function (ids,fields,tagChange) {
        if (auth()?.sharedDirectory && Object.keys(fields).length) {
            if (tagChange || Object.keys(fields).some(field=>!['name','adminClass'].includes(field))) {
                Utils.msg('请选择姓名或原行政班单独保存。班级变更请使用「批量调班」。','error');
                return Promise.resolve(false);
            }
            return maintainTeacherRoster(this,ids,'edit-roster',fields).then(saved=>{
                if (saved) Utils.msg('学生资料已保存到云端。','success');
                return saved;
            });
        }
        if (!active() || !Object.keys(fields).length) return null;
        if (tagChange) {
            Utils.msg('请分开提交名单资料和学生标签。','error');
            return Promise.resolve(false);
        }
        if (fields.grade && this.store.state.data.scores.some(score=>ids.includes(score.studentId) &&
            !this.store.state.data.exams.find(exam=>exam.id===score.examId)?.sharedParticipants)) {
            Utils.msg('所选学生已有历史成绩，跨年级变更需要先核对考试归属。','error');
            return Promise.resolve(false);
        }
        return update({kind:'edit-many',gakutenIds:ids,fields});
    };

    UI.prototype.submitSharedRosterImport = function (rows) {
        return active() ? update({kind:'import',rows}) : null;
    };

    function transferTargets(from,classes) {
        return ['gaokao','study-abroad'].includes(from.teachingCategory) ? classes.filter(item=>
            item.id!==from.id && item.campus===from.campus && item.grade===from.grade &&
            item.teachingCategory===from.teachingCategory) : [];
    }

    UI.prototype.editTeacherStudent = function (id) {
        const identity=auth();
        if (!identity?.sharedDirectory) return;
        const current=this.currentRosterStudents().find(s=>s.id===id);
        const classes=directory.classInfo(identity);
        const from=current && classes.find(info=>info.campus===current.campus &&
            info.grade===current.grade && info.teachingClass===current.teachingClass);
        if (!from) return Utils.msg('名单已变化，请刷新后重试。','error');
        const targets=transferTargets(from,this.teacherExamClasses ?? classes);
        const dialog=document.createElement('dialog');
        dialog.className='dialog-shell gk2-roster-bulk-dialog gk2-student-editor';
        dialog.setAttribute('aria-labelledby','gk2-student-editor-title');
        dialog.innerHTML=`
            <header class="gk2-roster-dialog-header">
                <div><h3 id="gk2-student-editor-title">编辑学生</h3><p></p></div>
                <button type="button" class="secondary gk2-roster-dialog-close" aria-label="关闭">×</button>
            </header>
            <form>
                <div class="gk2-roster-bulk-fields">
                    <label class="gk2-roster-bulk-field">姓名<input name="studentName" maxlength="80" required></label>
                    <label class="gk2-roster-bulk-field">行政班<input name="adminClass" maxlength="80"></label>
                    <label class="gk2-roster-bulk-field">日语班<select name="target"></select></label>
                    <label class="gk2-roster-bulk-field">在校状态<select name="leaveStatus">
                        <option value="">在校</option><option value="long">长期请假</option>
                    </select></label>
                </div>
                <p class="gk2-roster-bulk-note">${targets.length?'调班后，历史考试和积分仍归原班。':'暂无同校区、同年级、同教学类别的其他日语班。'}</p>
                <p role="alert"></p>
                <div class="dialog-footer"><button type="button" class="secondary">取消</button>
                    <button type="submit" class="primary">保存修改</button></div>
            </form>`;
        dialog.querySelector('header p').textContent=from.campus+' · '+from.grade;
        const form=dialog.querySelector('form'), f=form.elements, status=dialog.querySelector('[role=alert]');
        f.studentName.value=current.name;
        f.adminClass.value=current.adminClass || '';
        f.leaveStatus.value=current.leaveStatus || '';
        for (const info of [from,...targets]) f.target.add(new Option(info.teachingClass,info.id));
        f.target.disabled=!targets.length;
        let busy=false, pending;
        dialog.querySelectorAll('[type=button]').forEach(button=>button.onclick=()=>dialog.close());
        dialog.oncancel=event=>{if (busy) event.preventDefault();};
        dialog.onclose=()=>dialog.remove();
        form.onsubmit=async event=>{
            event.preventDefault();
            if (busy || identity.teacherId!==auth()?.teacherId) return;
            if (!f.studentName.value.trim()) return status.textContent='请填写姓名';
            const before={}, after={};
            for (const [key,input] of [['name',f.studentName],['adminClass',f.adminClass],['leaveStatus',f.leaveStatus]]) {
                const value=input.value.trim();
                if (value!==(current[key] || '')) { before[key]=current[key] || ''; after[key]=value; }
            }
            const changed=Object.keys(after).length>0, toClassId=f.target.value;
            if (!changed && toClassId===from.id) return status.textContent='学生资料没有变化';
            busy=dialog.inert=true;
            status.textContent='正在保存…';
            try {
                if (toClassId!==from.id) {
                    const moves=[{studentId:id,fromClassId:from.id,toClassId,...(changed && {before,after})}];
                    const key=JSON.stringify(moves);
                    if (pending?.key!==key) pending={key,operationId:crypto.randomUUID()};
                    await this.submitTeacherRosterTransfer(pending.operationId,moves,dialog);
                    Utils.msg('学生资料已保存，调班完成。','success');
                } else {
                    const saved=await this.submitTeacherRosterMaintenance('edit-roster',[{studentId:id,classId:from.id,before,after}]);
                    if (!saved) return status.textContent='保存未确认，请核对名单后重试。';
                    dialog.close();
                    this.renderStudents();
                    Utils.msg('学生资料已保存。','success');
                }
            } catch (error) {
                status.textContent=error.message;
            } finally {
                busy=dialog.inert=false;
            }
        };
        document.body.append(dialog);
        dialog.showModal();
    };

    UI.prototype.openTeacherRosterTransfer = function () {
        const identity=auth();
        if (!identity?.sharedDirectory) return;
        const ids=this._getSelectedRosterStudentIds();
        if (!ids.length || ids.length>500) return Utils.msg('每次请选择 1 至 500 名学生。','error');
        const students=new Map(this.store.state.data.students.map(student=>[student.id,student]));
        const classes=directory.classInfo(identity);
        const transferClasses=this.teacherExamClasses ?? classes;
        const single=ids.length===1;
        const dialog=document.createElement('dialog');
        dialog.className='dialog-shell gk2-roster-bulk-dialog gk2-transfer-dialog'+(single ? ' is-single' : '');
        dialog.setAttribute('aria-labelledby','gk2-transfer-title');
        dialog.innerHTML=`
            <header class="gk2-roster-dialog-header">
                <div><h3 id="gk2-transfer-title">${single ? '学生调班' : '批量调班'}</h3>
                <p>可将本人负责班级的学生调入同校区、同年级、同教学类别的班级。</p></div>
                <button type="button" class="gk2-roster-dialog-close" data-close aria-label="关闭">×</button>
            </header>
            <div class="gk2-transfer-body">
                ${single ? `
                    <div class="gk2-transfer-student"><strong data-name></strong><p data-current-class></p></div>
                    <label class="field-label" data-single-target>目标班级</label>` : `
                    <div class="gk2-transfer-toolbar">
                        <select data-all-target aria-label="统一选择目标班" autofocus></select>
                        <button type="button" class="secondary" data-apply-all disabled>应用到匹配学生</button>
                    </div>
                    <p class="gk2-transfer-feedback" role="status" data-apply-feedback></p>
                    <div class="gk2-transfer-table" data-gk2-static-table>
                        <table><thead><tr><th scope="col">学生</th><th scope="col">当前班级</th><th scope="col">目标班级</th></tr></thead><tbody></tbody></table>
                    </div>`}
                <p class="gk2-transfer-rule"><span aria-hidden="true">ⓘ</span> 当前名单立即更新，调班当天的旧考试仍归原班。</p>
                <p class="gk2-transfer-feedback" role="status" data-transfer-status></p>
            </div>
            <footer class="dialog-footer">
                ${single ? '' : `<p class="gk2-transfer-count">已选 ${ids.length} 人 · 待调班 <strong data-pending>0</strong> 人</p>`}
                <div class="gk2-transfer-actions"><button type="button" class="secondary" data-cancel>取消</button>
                <button type="button" class="primary" data-save disabled>确认调班</button></div>
            </footer>`;
        const body=dialog.querySelector('.gk2-transfer-body');
        const table=body.querySelector('tbody');
        const all=dialog.querySelector('[data-all-target]');
        const apply=dialog.querySelector('[data-apply-all]');
        const feedback=dialog.querySelector('[data-apply-feedback]');
        const pending=dialog.querySelector('[data-pending]');
        const save=dialog.querySelector('[data-save]');
        const cancel=dialog.querySelector('[data-cancel]');
        const close=dialog.querySelector('[data-close]');
        const status=dialog.querySelector('[data-transfer-status]');
        const rowControls=[], possible=new Map();
        const byScope=new Map(classes.map(item=>[JSON.stringify([item.campus,item.grade,item.teachingClass]),item]));
        for (const id of ids) {
            const student=students.get(id);
            if (!student || student.rosterMembership?.archivedAt!=null) continue;
            const from=byScope.get(JSON.stringify([student.campus,student.grade,student.teachingClass]));
            if (!from) continue;
            const targets=transferTargets(from,transferClasses);
            const current=[from.campus,from.grade,from.teachingClass].join(' · ');
            const select=document.createElement('select');
            select.add(new Option(targets.length ? '保持原班' : '无可调入班级',''));
            for (const target of targets) {
                select.add(new Option(target.teachingClass,target.id));
                possible.set(target.id,target);
            }
            select.disabled=!targets.length;
            if (single) {
                body.querySelector('[data-name]').textContent=student.name;
                body.querySelector('[data-current-class]').textContent='当前班级：'+current;
                body.querySelector('[data-single-target]').append(select);
                select.autofocus=true;
            } else {
                const tr=table.insertRow();
                tr.insertCell().textContent=student.name;
                const currentCell=tr.insertCell();
                const context=document.createElement('span');
                context.textContent=from.campus;
                const className=document.createElement('span');
                className.textContent=[from.grade,from.teachingClass].join(' · ');
                currentCell.className='gk2-transfer-current-class';
                currentCell.append(context,className);
                select.setAttribute('aria-label',student.name+'的目标班级');
                tr.insertCell().append(select);
            }
            rowControls.push({studentId:id,fromClassId:from.id,select,hasTargets:!!targets.length});
        }
        if (!rowControls.length) return Utils.msg('所选学生已不在当前名单，请刷新后重试。','error');
        if (!possible.size) status.textContent='未找到符合条件的目标班级，请核对教学类别及云同步状态。';
        if (all) {
            all.add(new Option('请选择目标班',''));
            for (const item of possible.values()) all.add(new Option([item.teachingClass,item.campus,item.grade].join(' · '),item.id));
            all.disabled=!possible.size;
        }
        let batch=null,busy=false;
        const currentMoves=()=>rowControls.filter(row=>row.select.value).map(({studentId,fromClassId,select})=>(
            {studentId,fromClassId,toClassId:select.value}
        ));
        const showCount=()=>{
            const count=currentMoves().length;
            save.disabled=!count || busy;
            save.textContent=batch && !busy ? '重试确认（'+count+'人）' :
                !single && count ? '确认调班（'+count+'人）' : '确认调班';
            if (pending) {
                pending.textContent=count;
                pending.classList.toggle('has-pending',count>0);
            }
        };
        const lock=locked=>{
            if (all) {
                all.disabled=locked || !possible.size;
                apply.disabled=locked || !all.value;
            }
            rowControls.forEach(row=>{row.select.disabled=locked || !row.hasTargets;});
        };
        body.addEventListener('change',()=>{
            if (feedback) feedback.textContent='';
            showCount();
        });
        if (all) {
            all.onchange=()=>{apply.disabled=!all.value;};
            apply.onclick=()=>{
                if (!all.value) return;
                const matching=rowControls.filter(row=>[...row.select.options].some(option=>option.value===all.value));
                matching.forEach(row=>{row.select.value=all.value;});
                const skipped=rowControls.length-matching.length;
                const keptChange=rowControls.some(row=>row.select.value && row.select.value!==all.value);
                feedback.textContent=skipped ? '已应用到 '+matching.length+' 名匹配学生，'+skipped+
                    ' 名不匹配，'+(keptChange ? '保留原有选择。' : '保持原班。') : '已应用到 '+matching.length+' 名学生。';
                showCount();
            };
        }
        save.onclick=async()=>{
            if (busy || auth()?.teacherId!==identity.teacherId) return;
            const moves=currentMoves();
            if (!batch && !moves.length) return;
            batch ||= {operationId:crypto.randomUUID(),moves};
            busy=true;
            lock(true);
            save.disabled=cancel.disabled=close.disabled=true;
            status.textContent='正在保存调班…';
            try {
                const result=await this.submitTeacherRosterTransfer(batch.operationId,batch.moves,dialog);
                Utils.msg('已调班 '+result.moved+' 人，历史考试归属已保留。','success');
            } catch (error) {
                status.textContent=error.message || '尚未收到确认，请重试同一批调班。';
                if ([400,401,403,409].includes(error.status)) {
                    batch=null;
                    lock(false);
                }
            } finally {
                busy=false;
                cancel.disabled=close.disabled=false;
                showCount();
            }
        };
        cancel.onclick=close.onclick=()=>dialog.close();
        dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        showCount();
        document.body.append(dialog);
        dialog.showModal();
    };

    function openRosterDialog(ui,identity,workbook,adminState) {
        const isAdmin=Boolean(adminState);
        const classes=isAdmin ? Object.values(adminState.classes).map(({info})=>info) : directory.classInfo(identity);
        const campuses=isAdmin ? [...new Set(classes.map(room=>room.campus))] : directory.rosterCampuses(identity);
        if (!isAdmin && !campuses.length) {
            if (workbook?.input) workbook.input.value='';
            return Utils.msg('请联系管理员开通可自助管理的校区。','error');
        }
        const dialog=document.getElementById('student-import-preview-modal');
        const body=document.getElementById('student-import-preview-body');
        const confirm=document.getElementById('student-import-confirm');
        const cancel=document.getElementById('student-import-cancel');
        const heading=dialog.querySelector('.dialog-title');
        const note=dialog.querySelector('.dialog-note');
        const header=heading.parentElement;
        const oldHeading=[...heading.childNodes];
        const oldNote=note.textContent,oldConfirm=confirm.textContent,oldLabel=dialog.getAttribute('aria-label');
        const oldDisabled=confirm.disabled;
        heading.textContent=workbook ? '导入学生名单' : '添加班级或学生';
        dialog.setAttribute('aria-label',heading.textContent);
        dialog.classList.add('gk2-teacher-roster-add');
        dialog.classList.toggle('gk2-roster-manual',!workbook);
        const close=document.createElement('button');
        close.type='button';
        close.className='gk2-roster-manual-close';
        close.setAttribute('aria-label','关闭');
        close.textContent='×';
        close.onclick=()=>dialog.close();
        if (!workbook) header.append(close);
        const modes=document.createElement('div');
        modes.className='gk2-roster-add-modes';
        modes.setAttribute('role','group');
        modes.setAttribute('aria-label','添加方式');
        const grid=document.createElement('div');
        grid.className='mapping-grid';
        const field=(title,control,container=grid)=>{
            const label=document.createElement('label');
            label.className='field-label';
            if (!workbook && control.required) {
                const caption=document.createElement('span');
                const mark=document.createElement('span');
                mark.className='gk2-roster-required';
                mark.setAttribute('aria-hidden','true');
                mark.textContent='*';
                caption.append(mark,title);
                label.append(caption);
            } else {
                label.append(title);
            }
            label.append(control);
            container.append(label);
            return label;
        };
        const options=items=>{
            const select=document.createElement('select');
            for (const [value,label] of items) select.add(new Option(label,value));
            return select;
        };
        const eligible=classes.filter(info=>campuses.includes(info.campus));
        const target=options([['','请选择校区、年级和教学班'],...eligible.map(info=>[
            info.id,[info.campus,info.grade,info.teachingClass].join(' · ')
        ])]);
        target.required=true;
        const focus=ui.store.state.globalFocus;
        const matches=isAdmin && focus.tClasses.length===1 ? eligible.filter(info=>
            focus.tClasses.includes(info.teachingClass) &&
            (!focus.campuses.length || focus.campuses.includes(info.campus)) &&
            (!focus.grades.length || focus.grades.includes(info.grade))) : [];
        const filteredClass=isAdmin ? (matches.length===1 ? matches[0] : null) :
            eligible.find(info=>JSON.stringify([info.campus,info.grade,info.teachingClass])===ui.sharedRosterFilter);
        if (filteredClass) target.value=filteredClass.id;
        const campus=isAdmin ? document.createElement('input') : options(campuses.map(name=>[name,name]));
        const campusList=document.createElement('datalist');
        if (isAdmin) {
            campusList.id='gk2-roster-admin-campuses';
            for (const name of campuses) campusList.append(new Option(name,name));
            campus.setAttribute('list',campusList.id);
            campus.placeholder='请选择或输入校区';
            campus.maxLength=80;
            campus.value=focus.campuses.length===1 ? focus.campuses[0] : '';
        }
        if (campuses.includes(identity.campus)) campus.value=identity.campus;
        const category=options([['gaokao','高考日语'],['study-abroad','留学']]);
        campus.required=category.required=!workbook;
        const keys=[['name','姓名'],['campus','表内校区'],['grade','年级'],['teachingClass','教学班'],['adminClass','行政班']];
        const controls={};
        const preview=document.createElement('div');
        preview.className='gk2-roster-add-preview';
        preview.setAttribute('aria-live','polite');
        const checkLabel=workbook ? '核对名单' : '核对信息';
        let existing=false,batch=null,busy=false,blocked=false;
        const reset=()=>{
            batch=null;
            blocked=false;
            preview.removeAttribute('data-tone');
            preview.replaceChildren();
            confirm.disabled=false;
            confirm.textContent=checkLabel;
        };
        if (workbook) {
            note.textContent='每次导入一个校区，可包含多个年级和教学班。姓名留空的行只建立班级。';
            field('校区',campus);
            field('新班教学类别',category);
            const mapping=ui._detectStudentImportMapping(workbook.headers);
            for (const [key,title] of keys) {
                controls[key]=field(title+'列',options([['-1','不导入'],...workbook.headers.map((label,index)=>[String(index),label || '第 '+(index+1)+' 列'])]));
                controls[key].value=String(mapping[key]);
            }
            body.replaceChildren(grid,preview);
        } else {
            for (const [key,placeholder] of [
                ['name','请输入学生姓名'],['grade','例如：2024级'],
                ['teachingClass','例如：24B'],['adminClass','例如：4班、10班']
            ]) {
                const input=document.createElement('input');
                input.maxLength=80;
                input.placeholder=placeholder;
                controls[key]=input;
            }
            controls.grade.value=isAdmin ? (focus.grades.length===1 ? focus.grades[0] : '') : identity.grade;
            controls.grade.required=controls.teachingClass.required=true;
            const existingButton=document.createElement('button');
            const newButton=document.createElement('button');
            existingButton.textContent='为现有班级添加新学生';
            newButton.textContent='新建班级';
            for (const button of [existingButton,newButton]) {
                button.type='button';
                button.className='secondary';
                modes.append(button);
            }
            const showMode=(useExisting)=>{
                existing=useExisting;
                existingButton.setAttribute('aria-pressed',String(existing));
                newButton.setAttribute('aria-pressed',String(!existing));
                grid.replaceChildren();
                controls.name.required=existing;
                if (existing) {
                    note.textContent='选择教学班，填写新学生信息。';
                    field('目标教学班',target).classList.add('gk2-roster-add-wide');
                    field('姓名',controls.name);
                    field('原行政班（选填）',controls.adminClass);
                } else {
                    note.textContent='填写班级信息，可同时添加一名学生。';
                    const campusField=field('校区',campus);
                    if (isAdmin) campusField.append(campusList);
                    field('年级',controls.grade);
                    field('教学班',controls.teachingClass);
                    field('教学类别',category);
                    const student=document.createElement('fieldset');
                    student.className='gk2-roster-optional-student gk2-roster-add-wide';
                    student.setAttribute('aria-labelledby','gk2-roster-optional-title');
                    const title=document.createElement('div');
                    title.id='gk2-roster-optional-title';
                    title.className='gk2-roster-add-wide';
                    title.textContent='同时添加一名学生（选填）';
                    student.append(title);
                    field('姓名',controls.name,student);
                    field('原行政班',controls.adminClass,student);
                    grid.append(student);
                }
                reset();
            };
            existingButton.onclick=()=>{if(!existing)showMode(true);};
            newButton.onclick=()=>{if(existing)showMode(false);};
            showMode(eligible.length>0);
            existingButton.disabled=!eligible.length;
            body.replaceChildren(modes,grid,preview);
        }
        confirm.textContent=checkLabel;
        cancel.onclick=()=>dialog.close();
        grid.addEventListener('input',reset);
        if (!workbook) grid.addEventListener('change',reset);
        const table=(summary)=>{
            const title=document.createElement('p');
            title.textContent='新建 '+summary.addedClasses+' 个班，新增 '+summary.addedStudents+' 名学生，跳过 '+summary.skipped.length+' 行班内重复记录。';
            const list=document.createElement('ul');
            for (const item of summary.classes) {
                const row=document.createElement('li');
                row.textContent=item.grade+' · '+item.teachingClass+'（'+(item.newClass ? '新建' : '现有班')+'，新增 '+item.addedStudents+' 人）';
                list.append(row);
            }
            preview.replaceChildren(title,list);
            if (summary.needsReview.length) {
                const warning=document.createElement('p');
                warning.className='dialog-warning';
                warning.textContent='第 '+summary.needsReview.join('、')+' 行可能与同校区、同年级的在册或历史档案重复。请先从表中移出这些行；看不到原档案时，请联系管理员核对。';
                preview.append(warning);
            }
        };
        const confirmationCard=(message,warning=false)=>{
            const icon=document.createElement('span');
            icon.setAttribute('aria-hidden','true');
            icon.textContent=warning ? '⚠' : '✓';
            const content=document.createElement('p');
            content.textContent=message;
            preview.dataset.tone=warning ? 'warning' : 'success';
            preview.replaceChildren(icon,content);
            blocked=warning;
            confirm.textContent='确认保存';
        };
        confirm.onclick=async()=>{
            if (busy || (isAdmin ? !auth()?.cloudAdmin : auth()?.teacherId!==identity.teacherId)) return;
            let rows,room;
            const fields=[...grid.querySelectorAll('input,select')];
            if (workbook) {
                rows=workbook.rows.map((row,index)=>({rowNumber:workbook.rowNumbers?.[index] || index+2,
                    ...Object.fromEntries(keys.map(([key])=>[key,String(row[Number(controls[key].value)] ?? '').trim()]))}));
            } else {
                for (const input of fields) {
                    if (input instanceof HTMLInputElement) input.value=input.value.trim();
                    if (!input.reportValidity()) return;
                }
                room=existing ? eligible.find(info=>info.id===target.value) : null;
                if (/^[0-9０-９]+$/.test(controls.adminClass.value)) controls.adminClass.value+='班';
                const grade=controls.grade.value;
                rows=[{name:controls.name.value,adminClass:controls.adminClass.value,
                    grade:room?.grade ?? (isAdmin && /^20[0-9]{2}$/.test(grade) ? grade+'级' : grade),
                    teachingClass:room?.teachingClass ?? controls.teachingClass.value}];
            }
            busy=true;
            const locked=[...fields,...modes.querySelectorAll('button:enabled')];
            for (const control of locked) control.disabled=true;
            confirm.disabled=cancel.disabled=close.disabled=true;
            try {
                if (batch) {
                    if (isAdmin) {
                        const saved=await update(batch);
                        if (saved || recovery()) dialog.close();
                        else reset();
                        if (saved && ui.cur==='students') {
                            const {campus,grade,teachingClass,name}=batch.profile;
                            ui.store.state.globalFocus={...emptyFocus(),campuses:[campus],grades:[grade],tClasses:[teachingClass]};
                            if (name) ui.pendingRosterStudent={admin:true,id:'gakupo:'+batch.studentId};
                            ui.refresh();
                        }
                        return;
                    }
                    const saved=await request('roster-import?scope=gakuten-roster',{...batch,mode:'commit'});
                    if (dialog.open) dialog.close();
                    if (!workbook && saved.summary.addedStudents && auth()?.teacherId===identity.teacherId && ui.cur==='students') {
                        const [{grade,teachingClass}]=saved.summary.classes;
                        const {campus}=batch;
                        const scope=JSON.stringify([campus,grade,teachingClass]);
                        const room=Object.values(saved.classes).find(({info})=>
                            info.campus===campus && info.grade===grade && info.teachingClass===teachingClass);
                        const student=Object.values(room?.students || {}).find(student=>
                            student.name===rows[0].name && (student.adminClass || '')===rows[0].adminClass);
                        ui.sharedRosterFilter=scope;
                        ui.teacherRosterFocus={...emptyFocus(),tClasses:[teachingClass]};
                        if (student) ui.pendingRosterStudent={teacherId:identity.teacherId,id:student.gakutenId};
                    }
                    await directory.acceptRosterUpdate(identity,saved);
                    const {addedClasses,addedStudents}=saved.summary;
                    const counts=[addedClasses && addedClasses+' 个新班',addedStudents && addedStudents+' 名新学生'].filter(Boolean);
                    Utils.msg('已保存 '+(workbook ? addedClasses+' 个新班和 '+addedStudents+' 名新学生' : counts.join('和 '))+'。','success');
                } else {
                    const data={userId:identity.teacherId,campus:room?.campus ?? campus.value,
                        teachingCategory:room ? (room.teachingCategory==='study-abroad' ? 'study-abroad' : 'gaokao') : category.value,rows};
                    let summary,command;
                    if (isAdmin) {
                        const current=await request('roster');
                        if (!dialog.open || !auth()?.cloudAdmin) return;
                        command={kind:'add',profile:{...rows[0],campus:data.campus},
                            newClass:!existing,targetClassId:room?.id,teachingCategory:data.teachingCategory,
                            studentId:crypto.randomUUID(),classId:crypto.randomUUID()};
                        try {
                            actions.makeChanges(current,command);
                        } catch (error) {
                            confirmationCard(error.message,true);
                            return;
                        }
                        summary={addedClasses:Number(!existing),addedStudents:Number(Boolean(rows[0].name)),
                            classes:rows,needsReview:[],skipped:[]};
                    } else {
                        summary=await request('roster-import?scope=gakuten-roster',{...data,mode:'preview'});
                        if (!dialog.open || auth()?.teacherId!==identity.teacherId) return;
                    }
                    if (workbook) {
                        table(summary);
                    } else {
                        const [{grade,teachingClass}]=summary.classes;
                        const fullClass=[data.campus,grade,teachingClass].join(' · ');
                        const {name,adminClass}=rows[0];
                        const student='「'+name+'」'+(adminClass ? '（原行政班：'+adminClass+'）' : '');
                        if (summary.addedClasses!==Number(!existing)) {
                            confirmationCard(existing ? '目标班级「'+fullClass+'」已变更。请关闭窗口并重新选择。' :
                                '「'+fullClass+'」已存在。请修改班名，或切换到「为现有班级添加新学生」。',true);
                        } else if (summary.needsReview.length) {
                            confirmationCard(rosterReviewMessage(ui,data.campus,{...rows[0],grade,teachingClass}),true);
                        } else if (summary.skipped.length) {
                            confirmationCard('「'+teachingClass+'」已存在名为「'+name+'」的学生，已跳过重复记录。请核对姓名和原行政班。',true);
                        } else if (!summary.addedClasses && !summary.addedStudents) {
                            confirmationCard('没有可保存的变更，请核对填写的信息。',true);
                        } else {
                            const newClass='「'+fullClass+'（'+category.selectedOptions[0].textContent+'）」';
                            const action=existing ? '将向「'+fullClass+'」新增学生'+student :
                                '将新建班级'+newClass+(summary.addedStudents ? '，并同步添加学生'+student : '');
                            confirmationCard('校验通过：'+action);
                        }
                    }
                    if (!blocked && !summary.needsReview.length && (summary.addedClasses || summary.addedStudents)) {
                        batch=command || {...data,operationId:crypto.randomUUID(),previewToken:summary.previewToken};
                        confirm.textContent='确认保存';
                    }
                }
            } catch (error) {
                if (error.status===409) {
                    const wasSaving=!!batch;
                    reset();
                    if (!workbook && !wasSaving) {
                        const {grade,teachingClass}=rows[0];
                        confirmationCard('无法使用「'+[room?.campus ?? campus.value,grade,teachingClass].join(' · ')+'」。'+error.message,true);
                        return;
                    }
                }
                Utils.msg(error.message,'error');
            } finally {
                busy=false;
                for (const control of locked) control.disabled=false;
                confirm.disabled=blocked;
                cancel.disabled=close.disabled=false;
            }
        };
        const preventClose=event=>{if(busy)event.preventDefault();};
        dialog.addEventListener('cancel',preventClose);
        dialog.addEventListener('close',()=>{
            dialog.removeEventListener('cancel',preventClose);
            confirm.onclick=cancel.onclick=null;
            confirm.textContent=oldConfirm;
            confirm.disabled=oldDisabled;
            dialog.classList.remove('gk2-teacher-roster-add','gk2-roster-manual');
            close.remove();
            dialog.setAttribute('aria-label',oldLabel);
            heading.replaceChildren(...oldHeading);
            note.textContent=oldNote;
            if (workbook?.input) workbook.input.value='';
        },{once:true});
        dialog.showModal();
    }

    const importPreview=UI.prototype.showStudentImportPreview;
    UI.prototype.showStudentImportPreview=function(headers,rows,input,rowNumbers) {
        const identity=auth();
        if (identity?.sharedDirectory) return openRosterDialog(this,identity,{headers,rows,input,rowNumbers});
        return importPreview.call(this,headers,rows,input);
    };
    const addStudent=UI.prototype.openAddStudentModal;
    UI.prototype.openAddStudentModal=async function(...args) {
        const identity=auth();
        if (identity?.sharedDirectory) return openRosterDialog(this,identity);
        if (!identity?.cloudAdmin) return addStudent.apply(this,args);
        if (this.openingAdminRosterDialog || document.getElementById('student-import-preview-modal').open) return;
        this.openingAdminRosterDialog=true;
        try {
            const state=await request('roster');
            if (auth()?.cloudAdmin && state.user?.role==='admin') openRosterDialog(this,identity,null,state);
            else Utils.msg('请重新登录管理员账号。','error');
        } catch (error) {
            Utils.msg(error.message,'error');
        } finally {
            this.openingAdminRosterDialog=false;
        }
    };

    const view = UI.prototype.renderStudents;
    UI.prototype.renderStudents = function (...args) {
        if (this.cur==='students' && auth()?.cloudAdmin && !this.sharedAdminRoster) {
            const container=document.getElementById('tree-container-students');
            const error=this.sharedAdminRosterError;
            const expired=error?.status===401 || error?.status===403;
            container.innerHTML=Utils.getEmptyStateHTML(
                error ? '暂时无法读取共享名单' : '正在读取共享名单',
                expired ? '管理员会话已失效，请重新登录。' : error ? '请重试载入名单。' : '正在连接云端学生目录。',
                'clipboard'
            );
            if (error) {
                const button=document.createElement('button');
                button.type='button';
                button.className='secondary';
                button.textContent=expired ? '重新登录' : '重新加载名单';
                button.onclick=expired ? ()=>{
                    window.__gakutenAuth.clearAuth();
                    location.reload();
                } : refresh;
                container.firstElementChild.append(button);
            } else if (!reading) {
                refresh();
            }
            showRecovery();
            return;
        }
        const result = view.apply(this,args);
        if (this.cur === 'students') {
            showRecovery();
            const pending=this.pendingRosterStudent;
            if (pending && (pending.admin ? auth()?.cloudAdmin : auth()?.teacherId===pending.teacherId)) {
                const row=document.querySelector('#tree-container-students .stu-checkbox[value="'+CSS.escape(pending.id)+'"]')?.closest('tr');
                if (row) {
                    this.pendingRosterStudent=null;
                    for (let group=row.closest('details.tree-level');group;group=group.parentElement.closest('details.tree-level')) {
                        group.open=true;
                    }
                    row.scrollIntoView({block:'center',inline:'nearest'});
                }
            }
        }
        return result;
    };
    const refreshVisibleRoster = () => {
        if (!document.hidden) refresh();
    };
    window.addEventListener('load',refreshVisibleRoster,{once:true});
    window.addEventListener('gk2-auth-changed',refreshVisibleRoster);
    window.addEventListener('focus',refreshVisibleRoster);
    document.addEventListener('visibilitychange',refreshVisibleRoster);
    setInterval(refreshVisibleRoster,20000);
})();
