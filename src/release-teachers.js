(() => {
    const key = 'gk2_teacher_accounts_v1';
    let feedbackTimer, sharedTeacher, sessionRead;
    const localFile = location.protocol === 'file:';
    const directoryBase = localFile ? 'https://gakupo.nekosensei.cn/api/' : '/gakupo-directory/';
    const tokenKey = 'gk2_gakupo_directory_session';
    function useSharedDirectory() {
        return !window.gk2ReleaseTest && (localFile || location.hostname === 'chengji.nekosensei.cn');
    }
    async function directoryRequest(route, body, method = body ? 'POST' : 'GET') {
        const token = localFile && sessionStorage.getItem(tokenKey);
        const scope = route === 'roster' && method === 'GET' || route === 'session' && method === 'POST';
        const response = await fetch(directoryBase + route + (scope ? '?scope=gakuten-roster' : ''), {
            method,
            ...(route === 'roster' && method === 'GET' && {signal:AbortSignal.timeout(10000)}),
            headers: {
                ...(body && { 'Content-Type': 'application/json' }),
                ...(token && { Authorization: 'Bearer ' + token })
            },
            ...(body && { body: JSON.stringify(body) })
        });
        const result = await response.json();
        if (localFile && response.status === 401) sessionStorage.removeItem(tokenKey);
        if (!response.ok) throw Object.assign(Error(result.error || '无法读取云端教师目录。'), { status: response.status });
        if (localFile && route === 'session' && result.token) sessionStorage.setItem(tokenKey,result.token);
        return result;
    }
    async function loadDirectory() {
        const { classes } = await directoryRequest('roster');
        const scopes = new Map(Object.entries(classes).map(([id, { info }]) =>
            [id, classKey(info.campus, info.grade, info.teachingClass)]));
        const { teachers } = await directoryRequest('teachers');
        return {
            scopes,
            accounts: teachers.map(teacher => ({
                ...teacher, classes:[...new Set([...teacher.classIds,...(teacher.gakutenClassIds || [])])]
                    .map(id => scopes.get(id)).filter(Boolean)
            }))
        };
    }
    function showDirectoryLogin(workspace, retry, error) {
        const list = workspace.querySelector('[data-teacher-list]');
        const empty = workspace.querySelector('[data-teacher-editor-empty]');
        workspace.querySelector('form').hidden = true;
        empty.hidden = false;
        list.replaceChildren();
        const expired = error.status === 401 || error.status === 403;
        const status = document.createElement('p');
        status.textContent = expired ? '管理员会话已失效，请返回系统登录。' : '云端教师目录暂时不可用，请重试。';
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = expired ? '返回登录' : '重试';
        button.onclick = expired ? () => {
            window.__gakutenAuth.clearAuth();
            location.reload();
        } : retry;
        list.append(status,button);
    }
    const read = () => JSON.parse(localStorage.getItem(key) || '[]');
    const normalize = value => value.trim().toLowerCase();
    const classKey = (campus, grade, classId) => JSON.stringify([campus, grade, classId]);
    const session = (teacher, scope) => {
        const [campus, grade, classId] = JSON.parse(scope);
        return { mode: 'teacher', teacherId: teacher.id, version: teacher.version,
            name: teacher.name, loginId: teacher.loginId, campus, grade, classId,
            ...(teacher === sharedTeacher && { sharedDirectory: true }) };
    };
    async function readSharedTeacher(directory) {
        const { user, classes, revision } = directory || await directoryRequest('roster');
        if (user.role !== 'teacher' || !user.active) return null;
        return {
            ...user, revision,
            classInfo: Object.values(classes).map(({info}) => info),
            classes: Object.values(classes).map(({info}) => classKey(info.campus, info.grade, info.teachingClass)),
            ...rosterStudentIndex(classes),
        };
    }
    function cloudScope(identity, teacher) {
        const previous = classKey(identity?.campus, identity?.grade, identity?.classId);
        return teacher.classes.includes(previous) ? previous : teacher.classes[0] ||
            (teacher.rosterCampuses?.length ? classKey(teacher.rosterCampuses[0],'','') : null);
    }
    function currentTeacher(identity) {
        if (identity.sharedDirectory) return sharedTeacher?.id === identity.teacherId ? sharedTeacher : null;
        return read().find(teacher => teacher.id === identity.teacherId &&
            teacher.active && teacher.version === identity.version);
    }
    function availableClasses() {
        const options = new Map();
        for (const student of window.app.store.state.data.students) {
            const { campus, grade, teachingClass } = student;
            if (campus && grade && teachingClass && student.rosterMembership?.archivedAt == null) {
                options.set(classKey(campus, grade, teachingClass), [campus, grade, teachingClass].join(' · '));
            }
        }
        return options;
    }
    function rosterStudentIndex(classes) {
        const studentScopes=new Map(), studentTransfers=new Map();
        for (const {info,students} of Object.values(classes)) {
            const scope=classKey(info.campus,info.grade,info.teachingClass);
            for (const row of Object.values(students)) {
                studentScopes.set(row.gakutenId,scope);
                if (row.gakutenTransfers?.length>1) studentTransfers.set(row.gakutenId,row.gakutenTransfers);
            }
        }
        return {studentScopes,studentTransfers};
    }
    window.gk2TeacherAccounts = {
        sharedDirectoryAvailable: useSharedDirectory,
        directoryRequest,
        adminGradeRequest(legacyUrl, options) {
            const token = localFile && sessionStorage.getItem(tokenKey);
            const query = new URL(legacyUrl).search;
            return fetch('https://chengji.nekosensei.cn/gakuten-admin-grades'+query,{
                ...options,headers:{...options.headers,...(token && {Authorization:'Bearer '+token})}
            });
        },
        gradeRequest(options, mode) {
            const token = localFile && sessionStorage.getItem(tokenKey);
            const url = localFile ? 'https://chengji.nekosensei.cn/gakuten-teacher-grades' : '/gakuten-teacher-grades';
            return fetch(mode === 'comparison' ? url+'?mode=comparison' : url,
                {...options,headers:{...options.headers,...(token && {Authorization:'Bearer '+token})}});
        },
        async signIn(credential) {
            if (window.gk2ReleaseTest) return credential.trim() === 'nekosensei' ? {mode:'admin'} : null;
            if (!useSharedDirectory() || !credential.trim()) return null;
            const directory = await directoryRequest('session', {role:'auto',credential});
            if (directory.user?.role === 'admin' && directory.user.active) return {mode:'admin',cloudAdmin:true};
            sharedTeacher = await readSharedTeacher(directory);
            const scope = sharedTeacher && cloudScope(null,sharedTeacher);
            if (!scope) throw Error('该账号暂无可用教学班，请联系管理员。');
            return session(sharedTeacher,scope);
        },
        async restoreAdminSession() {
            try {
                const {user} = await directoryRequest('roster');
                return user?.role === 'admin' && user.active === true;
            } catch (error) {
                if (error.status === 401 || error.status === 403) return false;
                throw error;
            }
        },
        async disconnectDirectory() {
            if (!useSharedDirectory()) return;
            try { await directoryRequest('session',undefined,'DELETE'); }
            finally { if (localFile) sessionStorage.removeItem(tokenKey); }
        },
        validateSession(identity) {
            if (identity.mode === 'admin' && useSharedDirectory() && !identity.cloudAdmin) return null;
            if (!identity.teacherId) return identity.mode === 'admin' ? identity : null;
            if (useSharedDirectory() && !identity.sharedDirectory) return null;
            const teacher = currentTeacher(identity);
            const scope = classKey(identity.campus, identity.grade, identity.classId);
            if (!teacher) return null;
            if (teacher.classes.includes(scope)) return session(teacher,scope);
            if (!identity.classId && !teacher.classes.length && teacher.rosterCampuses?.includes(identity.campus)) {
                return session(teacher,scope);
            }
            return null;
        },
        async restoreSharedSession(identity) {
            if (!useSharedDirectory() || !identity?.sharedDirectory) return;
            if (!sessionRead) sessionRead = (async () => {
                try {
                    const live = await readSharedTeacher();
                    if (live?.id !== identity.teacherId) sharedTeacher = null;
                    else if (sharedTeacher?.id !== live.id || live.version >= sharedTeacher.version) sharedTeacher = live;
                    const scope = sharedTeacher && cloudScope(identity, sharedTeacher);
                    if (scope) return session(sharedTeacher, scope);
                } catch (error) {
                    if (error.status !== 401 && error.status !== 403) throw error;
                    sharedTeacher = null;
                }
                return null;
            })().finally(() => { sessionRead = null; });
            return sessionRead;
        },
        classScopes(identity) {
            return currentTeacher(identity)?.classes || [];
        },
        classInfo(identity) {
            return currentTeacher(identity)?.classInfo || [];
        },
        rosterStudentIndex,
        teacherRoster(identity) {
            return currentTeacher(identity);
        },
        rosterCampuses(identity) {
            return currentTeacher(identity)?.rosterCampuses || [];
        },
        async acceptRosterUpdate(identity,result) {
            const next = await readSharedTeacher(result);
            if (next?.id !== identity.teacherId || window.__gakutenAuth.getAuth()?.teacherId !== next.id) return;
            const scope = cloudScope(identity,next);
            if (!scope) return;
            sharedTeacher = next;
            const auth = session(next,scope);
            window.__gakutenAuth.saveAuth(auth);
            const ui = window.app.ui;
            if (!identity.classId && auth.classId) {
                ui.store.state.globalFocus = {campuses:[auth.campus],grades:[auth.grade],phases:[],tClasses:[],tags:[]};
                ui.store.writeLocalState();
            }
            window.__gakutenAuth.applyAuthToUI();
            ui.refresh();
            window.gk2SynchronizeTeacherGrades?.({queue:true});
        },
        selectScope(identity, info) {
            const teacher = currentTeacher(identity);
            const scope = classKey(info.campus, info.grade, info.teachingClass);
            if (!teacher?.classes.includes(scope)) return false;
            window.__gakutenAuth.saveAuth(session(teacher, scope));
            const ui = window.app.ui;
            ui.store.state.globalFocus = {campuses:[info.campus],grades:[info.grade],phases:[],tClasses:[],tags:[]};
            ui.store.writeLocalState();
            ui.initGlobalFilters();
            ui.initGlobalExamsDropdown(true, ui.cur !== 'analysis');
            ui.refresh();
            return true;
        },
        renderClasses(container, identity, showSingle = false) {
            container.replaceChildren();
            const teacher = identity.teacherId && currentTeacher(identity);
            if (!teacher) return;
            const classes = availableClasses();
            const roster = showSingle && window.app.ui.cur === 'students';
            const ui = window.app.ui;
            const examView = showSingle && ui.sharedExamClassChoices?.(identity);
            if (examView) {
                const filter = ui.sharedExamClassFilter;
                const selected = filter?.examId === examView.examId ? filter.className : examView.defaultClass;
                for (const name of ['', ...examView.classes]) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'ms-item gk2-assigned-class-option';
                    button.textContent = name || '同组全部参试班';
                    button.setAttribute('aria-pressed',String(name===selected));
                    button.onclick = () => {
                        ui.sharedExamClassFilter = {examId:examView.examId,className:name};
                        ui.refresh();
                    };
                    container.append(button);
                }
                if (teacher.classes.length === 1) return;
            }
            const focus=roster && ui.getTeacherRosterFocus?.();
            const scopes = teacher.classes.filter(scope=>(classes.has(scope) || identity.sharedDirectory) &&
                (!focus || ui.matchesTeacherRosterScope(scope,focus,false)));
            if (scopes.length < (showSingle ? 1 : 2)) return;
            const selected = roster ? window.app.ui.sharedRosterFilter || '' : classKey(identity.campus, identity.grade, identity.classId);
            if (examView) {
                const heading = document.createElement('div');
                heading.className = 'field-label';
                heading.textContent = '切换负责班级';
                container.append(heading);
            }
            for (const scope of roster ? ['', ...scopes] : scopes) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'ms-item gk2-assigned-class-option';
                button.textContent = scope ? classes.get(scope) || JSON.parse(scope).join(' · ') : '全部负责班级';
                button.setAttribute('aria-pressed', String(scope === selected));
                button.onclick = () => {
                    const latest = currentTeacher(identity);
                    if (!latest || scope && !latest.classes.includes(scope)) return;
                    if (roster) {
                        ui.applyTeacherRosterFilter('class',scope);
                        return;
                    }
                    ui.sharedExamClassFilter = null;
                    window.app.store.writeLocalState();
                    window.__gakutenAuth.saveAuth(session(latest, scope));
                    window.__gakutenAuth.applyAuthToUI();
                    window.app.ui.refresh();
                };
                container.append(button);
            }
        },
        async render() {
            if (window.__gakutenAuth.getAuth()?.mode !== 'admin') return;
            const workspace = document.getElementById('gk2-teacher-panel');
            const find = selector => workspace.querySelector(selector);
            const list = find('[data-teacher-list]');
            const editor = find('form');
            const editorEmpty = find('[data-teacher-editor-empty]');
            const editorTitle = find('[data-teacher-editor-title]');
            const editorState = find('[data-teacher-editor-state]');
            const search = find('[data-teacher-search]');
            const clearSearch = find('[data-teacher-search-clear]');
            const classPicker = find('[data-teacher-classes]');
            const classCount = find('[data-teacher-class-count]');
            const campusPicker = find('[data-teacher-roster-campuses]');
            let directory;
            const add = find('[data-teacher-add]');
            if (useSharedDirectory()) {
                find('[data-teacher-storage-note]').textContent = '账号与班级授权由 Gakuten 和 Gakupo 共用，连接后从云端加载。';
                add.disabled = true;
                add.onclick = null;
                editor.hidden = true;
                try {
                    directory = await loadDirectory();
                } catch (error) {
                    showDirectoryLogin(workspace, () => window.gk2TeacherAccounts.render(), error);
                    return;
                }
                if (window.__gakutenAuth.getAuth()?.mode !== 'admin') return;
            }
            add.disabled = false;
            const options = directory
                ? new Map([...directory.scopes.values()].map(scope => [scope, JSON.parse(scope).join(' · ')]))
                : availableClasses();
            const readAccounts = () => directory?.accounts ?? read();
            const feedback = find('[data-teacher-feedback]');
            let selectedId = null;

            function element(tag, className, text) {
                const node = document.createElement(tag);
                if (className) node.className = className;
                if (text) node.textContent = text;
                return node;
            }
            function describeClass(scope) {
                let parts;
                try { parts = JSON.parse(scope); } catch { parts = null; }
                const label = options.get(scope) || (Array.isArray(parts) ? parts.join(' · ') : String(scope));
                const segments = Array.isArray(parts) ? parts : label.split('·').map(part => part.trim());
                const title = segments.at(-1) || label;
                const campus = segments.length >= 3 ? segments[0] : '';
                return { title, label, summary: campus ? campus + '·' + title : title,
                    grade: segments.length >= 2 ? segments.at(-2) : '',
                    group: segments.length >= 2 ? segments.slice(0, -1).join(' · ') : '其他教学班',
                    campus };
            }
            function showFeedback(message = '', state = 'error') {
                clearTimeout(feedbackTimer);
                feedback.removeAttribute('data-state');
                feedback.textContent = message;
                if (!message) return;
                feedback.dataset.state = state;
                if (state === 'success') feedbackTimer = setTimeout(() => showFeedback(), 3240);
            }
            function setState(badge, active) {
                badge.dataset.state = active ? 'active' : 'inactive';
                badge.textContent = active ? '已启用' : '已停用';
            }
            function render() {
                const accounts = readAccounts();
                const query = normalize(search.value);
                find('[data-teacher-total]').textContent = accounts.length + ' 位';
                clearSearch.hidden = !search.value;
                const teachers = accounts.filter(teacher =>
                    [teacher.name, teacher.loginId, ...teacher.classes.map(scope => describeClass(scope).label)]
                        .some(value => value.toLowerCase().includes(query)));
                list.replaceChildren();
                if (!teachers.length) {
                    const empty = element('div', 'teacher-auth-empty');
                    const icon = element('span', 'teacher-auth-empty-icon');
                    icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 21v-1a7 7 0 0 1 14 0v1"/></svg>';
                    empty.append(icon, element('strong', '', query ? '未找到匹配教师' : '暂无教师账号'),
                        element('small', '', query ? '可尝试其他关键词。' : '点击「+ 添加教师」创建。'));
                    list.append(empty);
                }
                for (const teacher of teachers) {
                    const row = element('button', 'teacher-auth-row');
                    row.type = 'button';
                    row.dataset.teacherId = teacher.id;
                    row.setAttribute('aria-pressed', String(selectedId === teacher.id));
                    const heading = element('span', 'teacher-auth-row-heading');
                    const badge = element('span', 'teacher-auth-badge');
                    setState(badge, teacher.active);
                    heading.append(element('strong', '', teacher.name),
                        element('span', 'teacher-auth-badge', teacher.loginId), badge);
                    const classes = element('span', 'teacher-auth-class-summary');
                    for (const scope of teacher.classes.slice(0, 3)) {
                        const { summary, label } = describeClass(scope);
                        const chip = element('span', 'teacher-auth-class-badge', summary);
                        chip.title = label;
                        classes.append(chip);
                    }
                    if (teacher.classes.length > 3) classes.append(element('span', 'teacher-auth-class-badge', '+' + (teacher.classes.length - 3)));
                    if (!teacher.classes.length) classes.textContent = '暂未分配教学班';
                    row.append(heading, classes);
                    row.onclick = () => openEditor(teacher);
                    list.append(row);
                }
            }
            function updateCount() {
                classCount.textContent = '已选 ' + classPicker.querySelectorAll('input:checked').length + ' 个';
            }
            function showEmpty() {
                showFeedback();
                selectedId = null;
                editor.hidden = true;
                editor.reset();
                editorTitle.textContent = '教师资料与授权';
                editorState.hidden = true;
                editorEmpty.hidden = false;
                render();
            }
            function openEditor(teacher) {
                showFeedback();
                selectedId = teacher?.id || null;
                for (const row of list.querySelectorAll('[data-teacher-id]')) {
                    row.setAttribute('aria-pressed', String(row.dataset.teacherId === selectedId));
                }
                editor.hidden = false;
                editorEmpty.hidden = true;
                editorTitle.textContent = teacher ? '编辑教师：' + teacher.name : '新建教师账号';
                editorState.hidden = false;
                if (teacher) setState(editorState, teacher.active);
                else {
                    editorState.dataset.state = 'new';
                    editorState.textContent = '新建中';
                }
                editor.reset();
                find('[data-teacher-cancel]').textContent = teacher ? '取消编辑' : '取消';
                editor.elements.teacherName.value = teacher?.name || '';
                editor.elements.loginId.value = teacher?.loginId || '';
                editor.elements.active.checked = teacher?.active ?? true;
                campusPicker.hidden = !directory;
                const campusOptions = new Set([...options.keys()].map(scope=>JSON.parse(scope)[0]));
                campusPicker.querySelector('.teacher-auth-chips').replaceChildren(...[...campusOptions].sort((a,b)=>a.localeCompare(b,'zh-CN')).map(campus=>{
                    const label = element('label','teacher-auth-chip');
                    const input = document.createElement('input');
                    input.type = 'checkbox';
                    input.name = 'rosterCampus';
                    input.value = campus;
                    input.checked = teacher?.rosterCampuses?.includes(campus) || false;
                    label.append(input,element('span','',campus));
                    return label;
                }));
                classPicker.replaceChildren();
                const selected = new Set(teacher?.classes);
                const scopes = new Set([...options.keys(), ...selected]);
                const groups = new Map();
                for (const scope of scopes) {
                    const { title, label, group, campus, grade } = describeClass(scope);
                    if (!groups.has(group)) {
                        const gradeNumber = grade.match(/\d+/);
                        groups.set(group, { group, campus, gradeNumber: gradeNumber ? Number(gradeNumber[0]) : -1, items: [] });
                    }
                    groups.get(group).items.push({ scope, title, label });
                }
                const orderedGroups = [...groups.values()].sort((a, b) =>
                    Number(!a.campus) - Number(!b.campus) ||
                    a.campus.localeCompare(b.campus, 'zh-CN') ||
                    b.gradeNumber - a.gradeNumber ||
                    a.group.localeCompare(b.group, 'zh-CN'));
                for (const { group, items } of orderedGroups) {
                    const section = element('section', 'teacher-auth-class-group');
                    const chips = element('div', 'teacher-auth-chips');
                    for (const { scope, title, label } of items.sort((a, b) =>
                        a.title.localeCompare(b.title, 'zh-CN', { numeric: true }))) {
                        const choice = element('label', 'teacher-auth-chip');
                        const check = document.createElement('input');
                        check.type = 'checkbox';
                        check.name = 'scope';
                        check.value = scope;
                        check.checked = selected.has(scope);
                        check.setAttribute('aria-label', label);
                        const classId = directory && [...directory.scopes].find(([,value])=>value===scope)?.[0];
                        const selfService = teacher?.gakutenClassIds?.includes(classId) && !teacher.classIds.includes(classId);
                        choice.append(check, element('span', '', title + (selfService ? ' · 自助' : '')));
                        chips.append(choice);
                    }
                    section.append(element('h4', '', group), chips);
                    classPicker.append(section);
                }
                if (!scopes.size) classPicker.textContent = '请先在学生名单中添加教学班。';
                updateCount();
                const save = editor.querySelector('[type="submit"]');
                editor.onsubmit = async event => {
                    event.preventDefault();
                    const fields = new FormData(editor);
                    const name = fields.get('teacherName').trim(), loginId = normalize(fields.get('loginId'));
                    const classes = fields.getAll('scope');
                    if (!name || !loginId || /\s/.test(loginId) || (!directory && !classes.length)) {
                        showFeedback('请填写教师姓名、无空格的 ID，并至少选择一个教学班。');
                        return;
                    }
                    save.disabled = true;
                    try {
                        if (window.__gakutenAuth.getAuth()?.mode !== 'admin') throw Error('请重新登录管理员账号。');
                        if (directory) {
                            const selectedIds = [...directory.scopes].filter(([,scope])=>classes.includes(scope)).map(([id])=>id);
                            const standard = new Set(teacher?.classIds || []);
                            const direct = new Set(teacher?.gakutenClassIds || []);
                            await directoryRequest('teachers', {
                                id: teacher?.id, version: teacher?.version, name, loginId, active: fields.has('active'),
                                classIds:selectedIds.filter(id=>standard.has(id) || !direct.has(id)),
                                gakutenClassIds:selectedIds.filter(id=>direct.has(id)),
                                rosterCampuses:fields.getAll('rosterCampus')
                            });
                            directory = await loadDirectory();
                            const updated = directory.accounts.find(account => account.loginId === loginId);
                            render();
                            openEditor(updated);
                            showFeedback('已保存两边共用的教师账号与班级授权。', 'success');
                            return;
                        }
                        const accounts = readAccounts();
                        if (accounts.some(entry => entry.loginId === loginId && entry.id !== teacher?.id)) throw Error('该教师 ID 已被使用。');
                        const index = accounts.findIndex(entry => entry.id === teacher?.id);
                        if (teacher && accounts[index]?.version !== teacher.version) throw Error('账号已变更，请重新打开编辑。');
                        const updated = { id: teacher?.id || crypto.randomUUID(), name, loginId,
                            active: fields.has('active'), classes, version: (teacher?.version || 0) + 1 };
                        if (index < 0) accounts.push(updated);
                        else accounts[index] = updated;
                        localStorage.setItem(key, JSON.stringify(accounts));
                        render();
                        openEditor(updated);
                        showFeedback('已保存教师账号与班级授权。', 'success');
                    } catch (error) {
                        showFeedback(error.message);
                    } finally {
                        save.disabled = false;
                    }
                };
                editor.elements.teacherName.focus({ preventScroll: true });
            }
            search.value = '';
            search.oninput = render;
            clearSearch.onclick = () => {
                search.value = '';
                render();
                search.focus();
            };
            find('[data-teacher-add]').onclick = () => openEditor();
            find('[data-teacher-cancel]').onclick = () => {
                const previousId = selectedId;
                showEmpty();
                const previous = [...list.querySelectorAll('[data-teacher-id]')].find(row => row.dataset.teacherId === previousId);
                (previous || find('[data-teacher-add]')).focus();
            };
            classPicker.onchange = updateCount;
            for (const button of workspace.querySelectorAll('[data-teacher-selection]')) {
                button.onclick = () => {
                    for (const box of classPicker.querySelectorAll('input')) box.checked = button.dataset.teacherSelection === 'all';
                    updateCount();
                };
            }
            showEmpty();
        }
    };
})();
