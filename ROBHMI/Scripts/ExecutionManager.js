(function(global){
    'use strict';
    const catalog=global.RobitfExecutionCatalog;
    let registry=new Map(),replacing=false;
    const listeners=new Set(), screens=new WeakMap();
    const pathPattern=/^ADS\.[A-Za-z0-9_]+\.[A-Za-z_][A-Za-z0-9_.]*(?:\[\d+\])?(?:\.[A-Za-z_][A-Za-z_0-9]*(?:\[\d+\])?)*$/;
    const states={0:'IDLE',10:'ACCEPTED',20:'EXECUTING',30:'PAUSING',40:'PAUSED',50:'RESUMING',60:'ABORTING',70:'FAILING',80:'RECOVERING',100:'COMPLETED',110:'ABORTED',120:'FAILED',130:'REJECTED'};
    const flags={bExecute:'bCanExecute',bPause:'bCanPause',bResume:'bCanResume',bAbort:'bCanAbort'};
    const identity=s=>s?.stStatus?.stIdentity?.nComponentId;
    const validId=n=>Number.isInteger(n)&&n>0&&n<=0xffffffff;
    const expression=(path,k)=>'%s%'+path+'.HMI_'+k+'%/s%';
    let nextHost=0, nextGeneration=0;
    function exact(v){try{return global.RobitfRequestManager.executionId(v).toString();}catch(e){return null;}}
    function idText(v){return exact(v)??'Precision unavailable';}
    function stateName(v){return typeof v==='number'?(states[v]||'Unknown ('+v+')'):String(v??'Unknown').split('.').pop();}
    function duration(v){return typeof v==='number'&&Number.isFinite(v)?(v/1000).toFixed(2)+' s':typeof v==='string'?v:'—';}
    function errorText(e){return e?String(e.sMessage||e.eCode||'—'):'—';}
    function register(config){
        if(!config||typeof config.key!=='string'||!config.key||typeof config.label!=='string'||(!catalog[config.type]||catalog[config.type].schema)||
            !pathPattern.test(config.path)||!validId(config.expectedId))throw Error('Execution registration requires a concrete path and nonzero expected PLC identity.');
        if(registry.has(config.key)||[...registry.values()].some(x=>x.path===config.path||x.expectedId===config.expectedId))throw Error('Duplicate execution registration.');
        const children=Array.isArray(config.children)?config.children.slice():[];
        if(children.some(k=>typeof k!=='string'||k===config.key)||new Set(children).size!==children.length)throw Error('Invalid execution child list.');
        const skillType=config.skillType;
        if(skillType&&(config.type!=='SKILL'||!catalog[skillType]?.schema))throw Error('Unknown concrete skill type.');
        const p=config.parameters;
        if(p&&skillType&&p.schema!==catalog[skillType].schema)throw Error('Skill type and parameter schema must match.');
        // TwinCAT may append newly added scripts after this registry at generation time.
        // Validate the declaration here; resolve its fields when the parameter form attaches.
        if(p&&(config.type!=='SKILL'||!pathPattern.test(p.path)||typeof p.schema!=='string'||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(p.schema)))throw Error('Skill parameters require a schema key and concrete PLC path.');
        // Demonstration process buttons use CELL coordination; other executions use their own mailbox.
        const entry=Object.freeze({key:config.key,label:config.label,type:config.type,skillType:skillType||null,path:config.path,expectedId:config.expectedId,
            allowManualExecution:config.allowManualExecution===true,children:Object.freeze(children),
            hasSequence:config.hasSequence!==false,unitId:config.unitId||0,parameters:p?Object.freeze({path:p.path,schema:p.schema,editable:p.editable===true}):null});
        registry.set(entry.key,entry);if(!replacing)listeners.forEach(fn=>fn());return entry.key;
    }
    function buildRegistry(configs){
        if(!Array.isArray(configs))throw Error('Execution registry must be an array.');
        const old=registry;registry=new Map();replacing=true;
        try{for(const entry of configs)register(entry);return registry;}
        finally{registry=old;replacing=false;}
    }
    function validateRegistry(configs){buildRegistry(configs);}
    function replaceRegistry(configs){registry=buildRegistry(configs);listeners.forEach(fn=>fn());}
    function unregister(key){registry.delete(key);listeners.forEach(fn=>fn());}
    function diagnosticTargets(){return [...registry.values()].map(x=>({path:x.path,label:x.label,type:x.type,expectedId:x.expectedId}));}
    function subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}
    function read(symbol){
        return new Promise((resolve,reject)=>{
            let done=false,stop;
            const finish=(e,v)=>{if(done)return;done=true;clearTimeout(timer);if(typeof stop==='function')stop();e?reject(e):resolve(v);};
            const timer=setTimeout(()=>finish(Error('PLC read timed out')),5000);
            try{stop=TcHmi.Symbol.readEx2(symbol,d=>d&&d.error===TcHmi.Errors.NONE&&d.value!=null?finish(null,d.value):finish(Error('Symbol unavailable: '+symbol)));if(done&&typeof stop==='function')stop();}
            catch(e){finish(e);}
        });
    }
    async function snapshot(entry){
        const [component,execution,sequence]=await Promise.all([read(expression(entry.path,'COMPONENT_S')),read(expression(entry.path,'EXECUTABLE_V2_S')),entry.hasSequence?read(expression(entry.path,'SEQUENCE_S')):Promise.resolve(null)]);
        if(identity(component)!==entry.expectedId||!execution?.stExecution||!execution.stLastReceipt||!execution.stLastResult||
            (entry.hasSequence&&(!sequence||!Array.isArray(sequence.aChildren)||typeof sequence.bValid!=='boolean')))throw Error('PLC identity or V2 schema mismatch');
        const id=exact(execution.stExecution.nExecutionId);
        const seqValid=entry.hasSequence&&sequence.bValid===true&&id!==null&&id!=='0'&&exact(sequence.nExecutionId)===id;
        if(seqValid&&(!sequence.stSequence||!sequence.stLastFailure||!Number.isInteger(sequence.nRegisteredChildren)||sequence.nRegisteredChildren<0||sequence.nRegisteredChildren>16||
            !Number.isInteger(sequence.nActiveChildren)||sequence.nActiveChildren<0||sequence.nActiveChildren>sequence.nRegisteredChildren))throw Error('Invalid sequence snapshot');
        return {entry,component,execution,sequence:seqValid?sequence:null,time:Date.now()};
    }
    function alive(owner){const el=owner?.getElement()?.[0];return !!el&&document.documentElement.contains(el);}
    function find(owner,suffix){const el=owner.getElement().find('[id$="'+suffix+'"]');return el.length?TcHmi.Controls.get(el.attr('id')):null;}
    function text(owner,suffix,value){const c=find(owner,suffix);if(c)c.setText(String(value??'—'));}
    function table(owner,suffix,data){const c=find(owner,suffix);if(c)c.setSrcData(data);}
    function root(owner){const e=owner?.getElement()?.[0]?.closest('[data-robitf-execution-workspace]');return e&&TcHmi.Controls.get(e.id);}
    function binding(owner){const r=root(owner);return r&&screens.get(r);}
    function fresh(s){return !!s&&Date.now()-s.time<10000;}
    function disposeHost(b){
        b.context=null;
        if(b.host){try{b.mount.removeChild(b.host);b.host.destroy();}catch(e){console.error('Unmount execution',e);}b.host=null;}
    }
    function canCommand(owner,context){
        const b=binding(owner), s=b&&b.records.get(context.key);
        const marker=owner?.getElement()?.[0]?.closest('[data-robitf-execution-generation]');
        return !!b&&alive(owner)&&!!marker&&marker.getAttribute('data-robitf-execution-generation')===String(context.generation)&&
            b.context===context&&s?.entry.path===context.path&&registry.get(context.key)===s?.entry&&fresh(s)&&s.entry.allowManualExecution===true&&!b.detached;
    }
    function parameterContext(owner){
        const b=binding(owner),context=b?.context,s=context&&b.records.get(context.key);
        const marker=owner?.getElement()?.[0]?.closest('[data-robitf-execution-generation]');
        if(!b||b.detached||!alive(owner)||!context||!s||!fresh(s)||registry.get(context.key)!==s.entry||!s.entry.parameters||
            !marker||marker.getAttribute('data-robitf-execution-generation')!==String(context.generation))return null;
        return Object.freeze({...context,parameterPath:s.entry.parameters.path,schema:s.entry.parameters.schema});
    }
    function canEditParameters(owner,context){
        const now=parameterContext(owner),b=binding(owner),s=now&&b.records.get(now.key);
        return !!now&&!!context&&now.key===context.key&&now.generation===context.generation&&now.parameterPath===context.parameterPath&&
            s.entry.parameters.editable&&s.component.bControlEnabled===true&&global.RobitfSkillParameterManager?.idle(s.execution)===true;
    }
    function mounted(b,s){
        const entry=s.entry;
        if(b.context&&b.context.key===entry.key&&b.context.componentId===entry.expectedId&&b.context.path===entry.path)return;
        disposeHost(b);
        const context=Object.freeze({key:entry.key,path:entry.path,componentId:entry.expectedId,generation:++nextGeneration});
        const attrs={'data-tchmi-target-user-control':catalog[entry.skillType||entry.type].url,'data-tchmi-left':0,'data-tchmi-right':0,'data-tchmi-top':0,
            'data-tchmi-width-mode':'Parent','data-tchmi-height-mode':'Content','data-tchmi-component_path':entry.path,
            'data-tchmi-component_s':expression(entry.path,'COMPONENT_S'),'data-tchmi-messenger_s':expression(entry.path,'MESSENGER_S'),
            'data-tchmi-executable_v2_s':expression(entry.path,'EXECUTABLE_V2_S')};
        if(entry.hasSequence)attrs['data-tchmi-sequence_s']=expression(entry.path,'SEQUENCE_S');
        if(entry.allowManualExecution)attrs['data-tchmi-executable_v2_c']=expression(entry.path,'EXECUTABLE_V2_C');
        const host=TcHmi.ControlFactory.createEx('TcHmi.Controls.System.TcHmiUserControlHost',b.mount.getId()+'_Execution_'+(++nextHost),attrs,b.mount);
        if(!host)throw Error('Cannot create execution UserControl');
        host.getElement()[0].setAttribute('data-hmi-layout-cell','host');
        host.getElement()[0].setAttribute('data-robitf-execution-generation',String(context.generation));
        b.host=host;b.context=context;b.feedback='';
        b.mount.addChild(host);
        if(global.HmiResponsiveLayout)global.HmiResponsiveLayout.refresh();
    }
    function updateDetail(b,s){
        if(!b.host)return;
        const e=s.execution, st=e.stExecution, q=s.sequence, seq=q?.stSequence, fail=q?.stLastFailure, result=e.stLastResult, receipt=e.stLastReceipt;
        const values={
            ExecLabel:s.entry.label,ExecType:s.entry.type,ExecState:st.bValid?stateName(st.eState):'IDLE',
            ExecId:st.bValid?idText(st.nExecutionId):'—',ExecCaller:st.bValid?st.nCallerId:'—',ExecContext:st.bValid?idText(st.nContextId):'—',
            ExecElapsed:st.bValid?duration(st.tElapsed):'—',ExecActiveTime:st.bValid?duration(st.tExecuting):'—',ExecPausedTime:st.bValid?duration(st.tPaused):'—',
            ExecError:st.bValid?errorText(st.stError):'—',ExecReceiptId:exact(receipt.nRequestId)==='0'?'—':idText(receipt.nRequestId),
            ExecReceiptState:exact(receipt.nRequestId)==='0'?'No receipt':receipt.bAccepted?'Accepted':'Rejected',
            ExecReceiptTarget:idText(receipt.nExecutionId),ExecReceiptError:errorText(receipt.stError),
            ExecResultId:result.bValid?idText(result.nExecutionId):'—',ExecResultState:result.bValid?stateName(result.eFinalState):'—',
            ExecResultError:result.bValid?errorText(result.stError):'—',ExecResultTime:result.bValid?duration(result.tElapsed):'—',
            SeqStep:seq?seq.nStep:'—',SeqName:seq?seq.sStepName:'No matching sequence snapshot',SeqPrevious:seq?seq.nPreviousStep:'—',
            SeqCheckpoint:q?.bCheckpointValid?seq.nCheckpoint:'—',SeqAttempt:seq?seq.nAttempt:'—',SeqTime:seq?duration(seq.tStepElapsed):'—',
            SeqCount:q?q.nRegisteredChildren:'—',SeqActive:q?q.nActiveChildren:'—',SeqUnknown:q?(q.bUntrackedChild?'Untracked child work':'None reported'):'Unknown',
            SeqFailureId:fail&&exact(fail.nRequestId)!=='0'?idText(fail.nRequestId):'—',
            SeqFailureTarget:fail&&exact(fail.nRequestId)!=='0'?(fail.nComponentId||'Unknown'):'—',
            SeqFailureExecution:fail&&exact(fail.nRequestId)!=='0'?idText(fail.nExecutionId):'—',
            SeqFailureStep:fail&&exact(fail.nRequestId)!=='0'?fail.nStep:'—',
            SeqFailureState:fail&&exact(fail.nRequestId)!=='0'?stateName(fail.eState):'—',
            SeqFailureError:fail&&exact(fail.nRequestId)!=='0'?errorText(fail.stError):'—',
            ExecPermission:s.entry.type==='PROCESS'&&s.entry.allowManualExecution?'Whole process demonstration controls use CELL; select Automatic mode in Cell / Production.':s.entry.allowManualExecution?'Manual opt-in; PLC permission and ownership required.':'Monitoring only; manual execution not enabled.',
            ExecFeedback:b.feedback||'No execution request sent from this view.'
        };
        Object.entries(values).forEach(([k,v])=>text(b.owner,k,v));
        const children=q?q.aChildren.slice(0,q.nRegisteredChildren).filter(x=>x?.bValid===true).map(x=>{
            const target=[...registry.values()].find(v=>v.expectedId===x.nComponentId);
            return {component:target?target.label:String(x.nComponentId||'Unknown'),request:idText(x.nRequestId),execution:idText(x.nExecutionId),step:x.nStep,
                state:x.stExecution?.bValid===true?stateName(x.stExecution.eState):'Unknown / pending',error:errorText(x.stExecution?.stError)};
        }):[];
        table(b.owner,'SeqChildTable',children);
        Object.keys(flags).forEach(flag=>{const c=find(b.owner,'ExecCommand_'+flag);if(c)c.setIsEnabled(!b.busy&&fresh(s)&&s.entry.allowManualExecution&&
            (s.entry.type==='PROCESS' ? global.RobitfCellControlManager?.canProcess(s.entry.expectedId,flag) === true :
            s.component.bControlEnabled===true&&e[flags[flag]]===true&&(flag==='bExecute'||e.bHmiOwnsExecution===true)&&exact(st.nExecutionId)!==null));
            if(c&&s.entry.type==='PROCESS'&&(flag==='bExecute'||flag==='bAbort'))c.setText(flag==='bExecute'?'Start process':'Stop process');});
    }
    function render(b){
        if(b.detached||!alive(b.owner))return;
        const units=global.RobitfDeviceManager?.list().filter(d=>d.category==='UNIT')||[];
        if(b.unitId&&!units.some(d=>d.id===b.unitId)){b.unitId=0;b.selected=null;disposeHost(b);}
        if(b.unitPicker){
            const options=[{id:0,text:'Alle Units'},...units.map(d=>({id:d.id,text:d.label}))];
            const unitSignature=JSON.stringify(options);
            if(unitSignature!==b.unitSignature||b.unitPicker.getSelectedId()!==b.unitId){
                b.updatingUnits=true;
                try{
                    if(unitSignature!==b.unitSignature){b.unitPicker.setSrcData(options);b.unitSignature=unitSignature;}
                    if(b.unitPicker.getSelectedId()!==b.unitId)b.unitPicker.setSelectedId(b.unitId);
                }finally{b.updatingUnits=false;}
            }
        }
        const data=[...registry.values()].filter(entry=>!b.unitId||entry.unitId===b.unitId).map(entry=>{
            const s=b.records.get(entry.key), available=fresh(s), st=s?.execution?.stExecution;
            const parents=[...registry.values()].filter(p=>p.children.includes(entry.key)).map(p=>p.label);
            return {key:entry.key,name:entry.label,type:entry.type,parent:parents.join(', ')||'—',state:available?(st.bValid?stateName(st.eState):'IDLE'):'Unknown',
                execution:available&&st.bValid?idText(st.nExecutionId):'—',step:available&&s.sequence?s.sequence.stSequence.sStepName:'—'};
        });
        const signature=JSON.stringify(data);
        if(signature!==b.signature){const highlighted=b.list.getSelectedRowValue()?.key||b.selected;b.signature=signature;b.updatingRows=true;try{b.list.setSrcData(data);const i=data.findIndex(x=>x.key===highlighted);if(i>=0)b.list.setSelectedRowIndex(i);}finally{b.updatingRows=false;}}
        const selected=b.selected&&b.records.get(b.selected);
        if(!selected||!fresh(selected)||registry.get(b.selected)!==selected.entry){
            disposeHost(b);
            text(b.owner,'ExecOverviewMessage',registry.size?(b.selected?'Selected execution unavailable or identity mismatch.':'Select an execution to show details.'):'No V2 execution instances registered. Prüfen Sie die PLC-Komponentenregistrierung.');
            return;
        }
        try{mounted(b,selected);updateDetail(b,selected);text(b.owner,'ExecOverviewMessage',selected.entry.label+' · live PLC status');}
        catch(e){disposeHost(b);text(b.owner,'ExecOverviewMessage','Cannot display execution: '+e.message);}
    }
    async function refresh(b){
        if(b.detached||!alive(b.owner))return;
        if(b.polling){b.refreshPending=true;return;}
        b.polling=true;clearTimeout(b.timer);
        try{
            for(const key of b.records.keys())if(!registry.has(key))b.records.delete(key);
            const items=[...registry.values()].filter(entry=>!b.unitId||entry.unitId===b.unitId);
            for(let i=0;i<items.length;i+=6){
                await Promise.all(items.slice(i,i+6).map(async entry=>{
                    try{const s=await snapshot(entry);if(!b.detached&&registry.get(entry.key)===entry)b.records.set(entry.key,s);}
                    catch(e){b.records.delete(entry.key);}
                }));
                if(b.detached)return;render(b);
            }
            if(!items.length)render(b);
        }finally{b.polling=false;if(!b.detached)b.timer=setTimeout(()=>refresh(b),b.refreshPending?0:2000);b.refreshPending=false;}
    }
    function bindWorkspace(owner){
        if(!owner||screens.has(owner))return;
        const b={owner,unitId:0,records:new Map(),selected:null,host:null,context:null,detached:false,feedback:'',busy:false};
        screens.set(owner,b);let attempts=0;
        function connect(){
            if(!alive(owner)){if(++attempts<40)setTimeout(connect,50);else screens.delete(owner);return;}
            b.list=find(owner,'ExecOverviewTable');b.mount=find(owner,'ExecDetailsMount');b.unitPicker=find(owner,'ExecUnitFilter');
            if(!b.list||!b.mount){if(++attempts<40)setTimeout(connect,50);else screens.delete(owner);return;}
            const stopDevices=global.RobitfDeviceManager?.subscribe(()=>{if(b.list&&b.mount)render(b);});
            const stopFilter=b.unitPicker&&TcHmi.EventProvider.register(b.unitPicker.getId()+'.onSelectionChanged',()=>filterUnit(b.unitPicker));
            const stop=subscribe(()=>{if(b.context&&registry.get(b.context.key)!==b.records.get(b.context.key)?.entry)disposeHost(b);refresh(b);});
            TcHmi.EventProvider.register(owner.getId()+'.onDetached',ev=>{b.detached=true;clearTimeout(b.timer);stop();if(stopDevices)stopDevices();if(typeof stopFilter==='function')stopFilter();disposeHost(b);screens.delete(owner);ev.destroy();});
            refresh(b);
        }
        setTimeout(connect,0);
    }
    function openSelected(owner){
        const b=binding(owner),r=b?.list?.getSelectedRowValue();
        if(!b||b.updatingRows||!r||!registry.has(r.key)||b.selected===r.key)return;
        if(b.selected!==r.key){disposeHost(b);b.selected=r.key;b.feedback='';}render(b);
    }
    function filterUnit(owner){
        const b=binding(owner);if(!b||b.updatingUnits||!b.unitPicker)return;
        const unit=b.unitPicker.getSelectedId();
        if(unit===b.unitId||(!Number.isInteger(unit))||unit<0)return;
        if(unit&&!global.RobitfDeviceManager.list().some(d=>d.category==='UNIT'&&d.id===unit))return;
        b.unitId=unit;b.selected=null;disposeHost(b);render(b);refresh(b);
    }
    function refreshWorkspace(owner){const b=binding(owner);if(b)refresh(b);}
    async function command(owner,flag){
        const b=binding(owner),context=b?.context,s=context&&b.records.get(context.key);
        if(!b||b.busy||!s||!canCommand(owner,context))return;
        if(s.entry.type!=='PROCESS'&&(flag==='bExecute'||flag==='bAbort')&&!window.confirm((flag==='bExecute'?'Execute ':'Abort ')+s.entry.label+'?'))return;
        b.busy=true;updateDetail(b,s);
        try{
            if(s.entry.type==='PROCESS') {
                await global.RobitfCellControlManager.processCommand(s.entry.expectedId,flag,()=>canCommand(owner,context));
                if(b.context===context){b.feedback='Cell accepted process command. Follow live process and cell state.';text(b.owner,'ExecFeedback',b.feedback);}
            } else await global.RobitfRequestManager.execution(owner,context,flag,s.execution,msg=>{if(!b.detached&&b.context===context){b.feedback=msg;text(b.owner,'ExecFeedback',msg);}});
        }catch(error){if(!b.detached&&b.context===context){b.feedback=error.message;text(b.owner,'ExecFeedback',b.feedback);}}finally{b.busy=false;if(!b.detached)refresh(b);}
    }
    global.RobitfExecutionManager=Object.freeze({register,unregister,validateRegistry,replaceRegistry,diagnosticTargets,subscribe,bindWorkspace,filterUnit,openSelected,refreshWorkspace,command,canCommand,parameterContext,canEditParameters});
})(window);
