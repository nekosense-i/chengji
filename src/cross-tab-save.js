 // Keep the persisted slot as the base for distinguishing this page's edits
 // from older rows it merely has in memory.
 function rebaseLocalSlot(store, migration, raw) {
  const conflict = '本机保存冲突：本页录入仍保留，请先导出备份，再重新加载。';
  const base = migration.decode(store._migrationRaw), latest = raw && migration.decode(raw);
  const sync = window.app?.sync;
  if (!sync || !latest?.state || latest.format !== base.format || window.gk2TeacherWorkspaceId ||
      latest.importedAt !== base.importedAt || latest.generation !== base.generation) throw Error(conflict);
  const current = store.state, previous = base.state, saved = latest.state;
  const delta = store._makeDeltaBucket();
  for (const kind of kinds) {
   const rows = new Map(previous.data[kind].map(row => [key(kind, row), row]));
   const changed = current.data[kind].filter(row => canonical(row) !== canonical(rows.get(key(kind, row))));
   if (changed.some(row => time(saved.deleted?.[kind]?.[key(kind, row)]) >
       time(previous.deleted?.[kind]?.[key(kind, row)]))) throw Error(conflict);
   if (kind === 'examTemplates') {
    if (changed.length) delta[kind] = changed;
   } else {
    for (const row of changed) delta[kind][key(kind, row)] = row;
   }
   for (const [id, stamp] of Object.entries(current.deleted[kind] || {})) {
    if (time(stamp) > time(previous.deleted?.[kind]?.[id])) delta.deleted[kind][id] = stamp;
   }
  }

  const merged = store.hasPendingDelta(delta) ? sync.applyDeltaToCloud(saved, delta) : saved;
  // Preserve this page's pending edits, but take the shared queue from disk.
  // A batch already acknowledged by a peer must not be restored by a stale tab.
  const pending = store.pendingDelta;
  store.pendingDelta = null;
  const savedQueue = saved.localSync;
  store.mergePendingDelta(savedQueue?.pending);
  if (savedQueue?.inFlight?.operationId !== previous.localSync?.inFlight?.operationId ||
      (!sync.isPushing && !store._syncInFlight)) store.mergePendingDelta(savedQueue?.inFlight);
  if (pending) {
   for (const kind of kinds) {
    for (const id of Object.keys(delta.deleted[kind])) {
     if (!own(pending.deleted?.[kind], id)) delete delta.deleted[kind][id];
    }
    if (kind === 'examTemplates') {
     delta[kind] = delta[kind]?.filter(row => pending[kind]?.some(item => item.id === row.id)) || null;
     if (!delta[kind]?.length) delta[kind] = null;
    } else {
     for (const id of Object.keys(delta[kind])) if (!own(pending[kind], id)) delete delta[kind][id];
    }
   }
   if (store.hasPendingDelta(delta)) store.mergePendingDelta(delta);
  }

  // A stale page may also have changed an independent setting. Copy only
  // settings that have changed on this page since its last persisted version.
  const state = { ...saved };
  for (const name of new Set([...Object.keys(previous), ...Object.keys(current)])) {
   if (['data', 'deleted', 'ts', 'syncMeta', 'localSync'].includes(name)) continue;
   if (canonical(current[name]) === canonical(previous[name])) continue;
   if (own(current, name)) state[name] = current[name];
   else delete state[name];
  }
  state.data = { ...saved.data, ...merged.data };
  if (store.pendingDelta) {
   for (const row of state.data.scores) {
    const id = key('scores', row);
    if (own(store.pendingDelta.scores, id)) store.pendingDelta.scores[id] = clone(row);
   }
  }
  state.deleted = merged.deleted;
  state.ts = Math.max(time(current.ts), time(saved.ts));
  state.syncMeta = { ...saved.syncMeta, ...current.syncMeta };
  for (const name of ['lastCloudTs', 'lastCloudRevision', 'lastPushedAt', 'lastPulledAt']) {
   state.syncMeta[name] = Math.max(time(saved.syncMeta?.[name]), time(current.syncMeta?.[name]));
  }
  const warnings = [...(savedQueue?.warnings || []), ...(current.localSync?.warnings || [])];
  state.localSync = { ...savedQueue, warnings: [...new Map(warnings.map(item => [canonical(item), item])).values()].slice(-50) };
  store.state = state;
  store._migrationRaw = raw;
  const dataChanged = canonical(current.data) !== canonical(state.data);
  store.rebuildScoreIndex();
  store.lastLocalDataSnapshot = store.cloneSyncState();
  return dataChanged;
 }

 Store.prototype.withLocalWriteLock = function (write) {
  const scope = window.gk2ReleaseTest ? 'test' : window.gk2TeacherWorkspaceId || 'live';
  return navigator.locks ? navigator.locks.request('gakuten:save:' + scope, write) : write();
 };

 Store.prototype.writeLocalState = function () {
  this.stagePendingDeltaFromCurrent();
  const migration = window.gk2Migration;
  const previous = {
   state: this.state, raw: this._migrationRaw, pending: this.pendingDelta,
   snapshot: this.lastLocalDataSnapshot
  };
  let rebased = false, refresh = false;
  try {
   const raw = localStorage.getItem(migration.key);
   if (this._migrationRaw !== undefined && raw !== this._migrationRaw) {
    rebased = true;
    refresh = rebaseLocalSlot(this, migration, raw);
   }
   this.state.localSync = {
    format: 1, deviceId: this.deviceId, pending: clone(this.pendingDelta),
    inFlight: clone(this._syncInFlight || null), warnings: (this.state.localSync?.warnings || []).slice(-50)
   };
   const signature = JSON.stringify(this.state);
   if (rebased || signature !== this._lastWrittenState) {
    originalWrite.call(this);
    this._lastWrittenState = signature;
   }
   this._syncLocalError = '';
   this.isDataChangedRef.current = this.hasPendingDelta();
   if (refresh) queueMicrotask(() => {
    const ui = window.app?.ui;
    if (!ui) return;
    if (ui.cur === 'exams' && document.activeElement?.classList.contains('score-input')) ui.pendingRemoteExamRefresh = true;
    else if (document.querySelector('dialog[open]')) ui.pendingRemoteRefresh = true;
    else ui.refresh();
   });
  } catch (error) {
   if (rebased) {
    this.state = previous.state;
    this._migrationRaw = previous.raw;
    this.pendingDelta = previous.pending;
    this.lastLocalDataSnapshot = previous.snapshot;
    this.isDataChangedRef.current = this.hasPendingDelta();
    this.rebuildScoreIndex();
   }
   this._syncLocalError = error.message || '本机保存失败';
   this.hasUnsavedChanges = true;
   error.gk2LocalSave = true;
   throw error;
  }
 };

 Store.prototype.silentSave = function () { this.writeLocalState(); };
