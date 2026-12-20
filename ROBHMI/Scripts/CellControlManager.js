/* Cell commands and production recipes. No command is sent on attachment. */
(function (global) {
    'use strict';
    const flags = ['bStart','bStop','bReset','bPause','bContinue','bApplyMode','bApplySpeed','bSelectProcess'];
    const listeners = new Set(), screens = new WeakMap();
    const modes = ['None','Manual','Automatic'];
    const states = ['Initializing','NotReady','Ready','Running','Stopping','Stopped','Error'];
    let target = null, registry = null, key = '', timer, started = false, polling = false, busy = false, lastId = 0, queuedStop = null;
    let view = {valid:false, cell:null, component:null, message:'Cell unavailable.'};
    const uint = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
    const enumValue = (v, names) => typeof v === 'number' ? v : names.indexOf(String(v).split(/[.:]/).pop());
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    function io(path, value, writing = false) {
        return new Promise((resolve, reject) => {
            let done = false, dispose;
            const finish = (error, result) => {
                if (done) return;
                done = true; clearTimeout(timeout);
                if (typeof dispose === 'function') dispose();
                error ? reject(error) : resolve(result);
            };
            const timeout = setTimeout(() => finish(Error(writing ? 'Write outcome unknown; inspect PLC status before retrying.' : 'PLC read timed out.')), 3000);
            const cb = d => !d || d.error !== TcHmi.Errors.NONE || (!writing && d.value == null)
                ? finish(Error(writing ? 'Write not confirmed; inspect PLC status.' : 'PLC connection unavailable.')) : finish(null, d.value);
            try {
                const symbol = '%s%' + path + '%/s%';
                dispose = writing ? TcHmi.Symbol.writeEx(symbol, value, cb) : TcHmi.Symbol.readEx2(symbol, cb);
                if (done && typeof dispose === 'function') dispose();
            } catch (error) { finish(error); }
        });
    }
    function emit() { for (const fn of listeners) { try { fn({...view,busy}); } catch(error) { console.error('Cell view:',error); } } }
    function message(text) { view = {...view, message:text}; emit(); }
    function current(t) { if (!t || target !== t) throw Error('Cell session changed.'); }
    async function status(t) {
        const [component, cell] = await Promise.all([io(t.path+'.HMI_COMPONENT_S'), io(t.path+'.HMI_CELL_S')]);
        current(t);
        if (component.stStatus?.stIdentity?.nComponentId !== t.expectedId || component.stStatus?.bSetupValid !== true ||
            typeof component.bControlEnabled !== 'boolean' || !uint(cell.nLastHmiRequestId) || !uint(cell.nLastHmiAttemptId) ||
            typeof cell.bLastHmiAccepted !== 'boolean' || !Array.isArray(cell.aProcesses) ||
            !Number.isInteger(cell.nProcessesRegistered) || cell.nProcessesRegistered < 0 || cell.nProcessesRegistered > cell.aProcesses.length)
            throw Error('Cell identity or protocol mismatch.');
        view = {...view, valid:true, component, cell};
        return cell;
    }
    function permitted(flag, cell = view.cell) {
        if (!view.valid || view.component?.bControlEnabled !== true || !cell) return false;
        switch (flag) {
            case 'bStart': return cell.bStartPermitted === true;
            case 'bReset': return cell.bResetPermitted === true;
            case 'bApplyMode': return cell.bModeChangePermitted === true;
            case 'bSelectProcess': return !cell.bRunning && !cell.bStopping && !cell.bResetting;
            case 'bPause': return cell.bRunning === true && !cell.bPaused && !cell.bStopping;
            case 'bContinue': return cell.bPaused === true && !cell.bStopping;
            case 'bStop': case 'bApplySpeed': return true;
            default: return false;
        }
    }
    async function poll() {
        if (!target || polling || busy) return;
        const t = target; polling = true;
        try { await status(t); emit(); }
        catch (error) { if (target === t) { view = {...view, valid:false}; message(error.message); } }
        finally { polling = false; }
    }
    function start() {
        if (started) return; started = true;
        global.RobitfRegistryClient.subscribe(snapshot => {
            registry = snapshot;
            const cells = snapshot.ready ? snapshot.components.filter(c => c.sCategory === 'CELL' && c.sType === 'CELL') : [];
            const found = cells.length === 1 && global.RobitfRegistryClient.diagnosticTargets().find(t => t.expectedId === cells[0].nComponentId);
            const next = found ? JSON.stringify([snapshot.header.sSession,snapshot.header.nRevision,found.path,found.expectedId]) : '';
            if (next === key) return;
            key = next; target = found ? {...found} : null;
            view = {valid:false,cell:null,component:null,message:found?'Connecting to cell…':'Cell unavailable.'}; emit(); void poll();
        });
        const tick = async () => { await poll(); timer = setTimeout(tick,500); };
        timer = setTimeout(tick,500);
    }
    function subscribe(fn) { start(); listeners.add(fn); fn({...view,busy}); return () => listeners.delete(fn); }
    async function send(t, flag, payload = {}, guard = () => true) {
        const cell = await status(t);
        if (!guard(cell)) throw Error('Process selection or view changed.');
        if (!permitted(flag,cell)) throw Error(cell.sInhibitReason || 'Cell command is not currently permitted.');
        if (flag === 'bApplyMode' && ![0,1,2].includes(payload.eModeRequest)) throw Error('Select a valid mode.');
        if (flag === 'bSelectProcess' && (!Number.isInteger(payload.nProcessSelection) || payload.nProcessSelection < 1 || payload.nProcessSelection > cell.nProcessesRegistered)) throw Error('Select a registered process.');
        if (flag === 'bApplySpeed' && !(Number.isFinite(payload.lrSpeedOverride) && payload.lrSpeedOverride >= 0 && payload.lrSpeedOverride <= 100)) throw Error('Speed must be between 0 and 100%.');
        const mailbox = await io(t.path+'.HMI_CELL_C'); current(t);
        if (!uint(mailbox.nRequestId) || !flags.every(f => typeof mailbox[f] === 'boolean')) throw Error('Invalid cell command mailbox.');
        if (flags.some(f => mailbox[f])) throw Error('Cell mailbox busy; wait for PLC consumption.');
        const id = Math.max(Math.floor(Date.now()/1000),lastId+1,mailbox.nRequestId+1,cell.nLastHmiRequestId+1,cell.nLastHmiAttemptId+1);
        if (!uint(id) || !id) throw Error('Cell request ID range exhausted.');
        const command = {...mailbox,...payload,nRequestId:id}; flags.forEach(f => command[f] = f === flag);
        lastId = id; current(t);
        if (!guard(view.cell)) throw Error('Process selection or view changed.');
        await io(t.path+'.HMI_CELL_C',command,true);
        const deadline = Date.now()+4000;
        while (Date.now() < deadline) {
            const result = await status(t);
            if (result.nLastHmiAttemptId === id) {
                if (!result.bLastHmiAccepted) throw Error(result.stLastHmiError?.sMessage || 'PLC rejected cell command.');
                if (result.nLastHmiRequestId !== id) throw Error('Cell acknowledgement inconsistent.');
                message('PLC accepted '+flag.substring(1)+' request '+id+'. Follow live state and operation result.');
                return result;
            }
            if (result.nLastHmiAttemptId > id) throw Error('Acknowledgement superseded; inspect PLC status.');
            await delay(100);
        }
        throw Error('Acknowledgement timed out; inspect PLC status before retrying.');
    }
    async function run(action) {
        start(); if (busy) throw Error('Another cell or recipe request is pending.');
        const t = target; current(t); busy = true; emit();
        try { return await action(t); }
        catch (error) { if (target === t) message(error.message); throw error; }
        finally { busy = false; emit(); }
    }
    function command(flag,payload) {
        if (flag === 'bStop' && busy) {
            if (queuedStop) return queuedStop;
            const t = target;
            // Keep Stop accessible while a previous request awaits its receipt.
            // Never overwrite an occupied mailbox or carry intent to a new PLC session.
            queuedStop = new Promise((resolve,reject) => {
                const off = subscribe(s => {
                    if (target !== t || !s.busy) {
                        off();
                        if (target !== t) reject(Error('Cell session changed; Stop was not submitted.'));
                        else run(next => send(next,flag,payload)).then(resolve,reject);
                    }
                });
            }).finally(() => { queuedStop = null; });
            message('Stop requested; waiting for the current mailbox transaction.');
            return queuedStop;
        }
        return run(t => send(t,flag,payload));
    }
    function processIndex(componentId,cell = view.cell) { return cell?.aProcesses.slice(0,cell.nProcessesRegistered).findIndex(p => p.nID === componentId) + 1; }
    const processFlags = {bExecute:'bStart',bAbort:'bStop',bPause:'bPause',bResume:'bContinue'};
    function canProcess(componentId,flag) {
        const index = processIndex(componentId);
        return !busy && index > 0 && permitted(processFlags[flag]) && (flag === 'bExecute' || view.cell.nSelectedProcess === index);
    }
    function processCommand(componentId,flag,guard = () => true) {
        return run(async t => {
            const cell = await status(t), index = processIndex(componentId,cell);
            if (!guard()) throw Error('Process view changed.');
            if (!index || !processFlags[flag]) throw Error('Process is not registered with this cell.');
            if (cell.nSelectedProcess !== index) {
                if (flag !== 'bExecute') throw Error('This process is not the selected cell process.');
                await send(t,'bSelectProcess',{nProcessSelection:index},guard);
            }
            return send(t,processFlags[flag],{},fresh => guard() && fresh.nSelectedProcess === processIndex(componentId,fresh));
        });
    }
    function recipeApi(method,...args) {
        return new Promise((resolve,reject) => {
            let done = false;
            const finish = (error,value) => { if(done)return; done=true; clearTimeout(timeout); error?reject(error):resolve(value); };
            const timeout = setTimeout(() => finish(Error('Recipe server timed out.')),5000);
            try {
                const result = TcHmi.Server.RecipeManagement[method](...args,d => d?.error === TcHmi.Errors.NONE ? finish(null,d.value) : finish(Error('Recipe server request failed.')));
                if (result && result.error !== undefined && result.error !== TcHmi.Errors.NONE) finish(Error('Recipe server unavailable.'));
            } catch(error) { finish(error); }
        });
    }
    function recipeValues(value) {
        if (!value || !Number.isInteger(value.nCount) || value.nCount < 1 || value.nCount > 5 ||
            typeof value.bAlignDiag !== 'boolean' || typeof value.bAlignHori !== 'boolean' || ![0,1].includes(value.sType)) throw Error('Invalid demonstration recipe.');
        return {nCount:value.nCount,bAlignDiag:value.bAlignDiag,bAlignHori:value.bAlignHori,sType:value.sType};
    }
    function selectedProcess(cell = view.cell) {
        const entry = cell?.aProcesses[cell.nSelectedProcess-1];
        return registry?.ready && registry.components.find(c => c.nComponentId === entry?.nID && c.sCategory === 'PROCESS');
    }
    async function loadRecipe(name) {
        return run(async t => {
            await status(t);
            const descriptor = selectedProcess(), snapshot = registry;
            if (!descriptor || descriptor.sParameterSchema !== 'DEMO_RECIPE' || !descriptor.sParameterPath || !descriptor.bParameterEditingAllowed) throw Error('Selected process has no supported recipe draft.');
            if (typeof name !== 'string' || !name) throw Error('Select a recipe.');
            const recipe = await recipeApi('getRecipe',name,null);
            if (recipe?.recipeTypeName !== 'Demo' || recipe.locked) throw Error('Recipe is locked or incompatible with the selected process.');
            const values = recipeValues(recipe.values?.Recipe);
            const cell = await status(t); current(t);
            if (registry !== snapshot || selectedProcess() !== descriptor || !permitted('bSelectProcess',cell)) throw Error('Process selection changed or cell is active.');
            const processTarget = global.RobitfRegistryClient.diagnosticTargets().find(p => p.expectedId === descriptor.nComponentId);
            if (!processTarget) throw Error('Process identity unavailable.');
            const [component,execution] = await Promise.all([io(processTarget.path+'.HMI_COMPONENT_S'),io(processTarget.path+'.HMI_EXECUTABLE_V2_S')]);
            const freshCell = await status(t);
            if (registry !== snapshot || selectedProcess() !== descriptor || !permitted('bSelectProcess',freshCell) || component.stStatus?.stIdentity?.nComponentId !== descriptor.nComponentId || !global.RobitfSkillParameterManager.idle(execution)) throw Error('Process changed or is executing.');
            const path = processTarget.path.slice(0,-descriptor.sPlcPath.length)+descriptor.sParameterPath;
            // One complete draft write prevents partially applied member recipes.
            await io(path,values,true); current(t);
            const actual = recipeValues(await io(path)); current(t);
            if (JSON.stringify(actual) !== JSON.stringify(values)) throw Error('Recipe readback differs; inspect draft before starting.');
            message('Loaded '+name+': '+actual.nCount+' '+(actual.sType === 0?'YELLOW':'BLUE')+' discs. Draft verified; Start captures the active recipe.');
            return actual;
        });
    }
    function find(owner,id) { const el = owner.getElement().find('[id$="'+id+'"]'); return el.length ? TcHmi.Controls.get(el.attr('id')) : null; }
    function text(owner,id,value) { find(owner,id)?.setText(String(value ?? '—')); }
    function render(owner,s) {
        const b = screens.get(owner); if(!b)return;
        const c = s.cell;
        text(owner,'CellStatus',s.valid ? 'Mode: '+modes[enumValue(c.eMode,modes)]+' · State: '+states[enumValue(c.eState,states)]+(c.bPaused?' · Paused':'')+' · Process: '+(c.sSelectedProcess || 'None') : 'Cell unavailable');
        text(owner,'CellInhibit',s.valid ? (c.sInhibitReason || 'No start inhibit reported.') : 'Waiting for a valid PLC cell identity.');
        text(owner,'CellFeedback',s.message);
        const result = c?.stCellRequestResult, receipt = c?.stLastCellReceipt;
        const operationStates = ['None','Pending','Completed','Rejected','Failed','Cancelled','Superseded'];
        text(owner,'CellOperation',s.valid && result?.bValid ? 'Operation '+result.nRequestId+': '+operationStates[enumValue(result.eState,operationStates)]+(result.sReason?' · '+result.sReason:'') :
            s.valid && receipt?.nRequestId ? 'Operation '+receipt.nRequestId+': '+(receipt.bAccepted?'accepted; follow live state':receipt.sReason || 'rejected') : 'No cell operation result.');
        for(const flag of flags) find(owner,'Cell_'+flag)?.setIsEnabled((!s.busy || flag === 'bStop') && permitted(flag));
        find(owner,'CellLoadRecipe')?.setIsEnabled(!s.busy && permitted('bSelectProcess') && selectedProcess()?.sParameterSchema === 'DEMO_RECIPE');
        if(c) {
            const data = c.aProcesses.slice(0,c.nProcessesRegistered).map((p,i) => ({id:i+1,text:p.sName}));
            const signature = JSON.stringify(data);
            if(signature !== b.signature) { find(owner,'CellProcess')?.setSrcData(data); b.signature = signature; }
            text(owner,'CellDevices',c.nDevicesReady+' / '+c.nDevicesRegistered+' devices ready · '+c.nDevicesError+' errors');
        }
    }
    function attach(owner) {
        if(screens.has(owner))return;
        const b = {}; screens.set(owner,b);
        b.unsubscribe = subscribe(s => render(owner,s));
        void refreshRecipes(owner);
    }
    function detach(owner) { const b=screens.get(owner); if(b){b.unsubscribe();screens.delete(owner);} }
    async function refreshRecipes(owner) {
        try {
            const list = await recipeApi('listRecipes');
            if(!screens.has(owner))return;
            const data = Object.entries(list || {}).filter(([,v]) => v.recipeTypeName === 'Demo' && !v.locked).map(([name]) => ({id:name,text:name}));
            find(owner,'CellRecipe')?.setSrcData(data);
            if(!data.length)message('No compatible Demo recipes on the server.');
        } catch(error) { if(screens.has(owner))message(error.message); }
    }
    async function action(owner,flag) {
        const page = TcHmi.Controls.get('CellControl'); if(!page || !screens.has(page))return;
        try {
            if(flag === 'recipe') await loadRecipe(find(page,'CellRecipe')?.getSelectedId());
            else if(flag === 'refresh') await refreshRecipes(page);
            else await command(flag,flag === 'bApplyMode' ? {eModeRequest:find(page,'CellMode')?.getSelectedId()} : flag === 'bSelectProcess' ? {nProcessSelection:find(page,'CellProcess')?.getSelectedId()} : {});
        } catch(error) { text(page,'CellFeedback',error.message); }
    }
    function attachStop(owner) {
        const off = subscribe(s => owner.setIsEnabled(s.valid && s.component?.bControlEnabled === true));
        TcHmi.EventProvider.register(owner.getId()+'.onDetached',ev => {off();ev.destroy();});
    }
    global.RobitfCellControlManager = Object.freeze({subscribe,command,processCommand,canProcess,loadRecipe,recipeValues,attach,detach,action,attachStop,
        stop:() => command('bStop').catch(error => message(error.message))});
})(window);
