(function(global){
    'use strict';
    if(global.RobitfDiagnosticsManager)return;
    const severity=['Info','Warning','Error','Critical'];
    const categories=['None','TimeoutFailure','MissingData','LostConnection','Undefined','NotImplemented','NotAllowed','ParentFailed','EXTERNAL','Positiv','StateMachine','HardwareFailure','ChildFailed','Safety'];
    const records=new Map(), listeners=new Set(), screens=new WeakMap(), activeScreens=new Set();
    let started=false, timer=0, polling=false, refreshPending=false, preferredPath='', headerText='', registrySignature='';
    const validId=v=>Number.isInteger(v)&&v>0&&v<=0xffffffff;
    const u32=v=>Number.isInteger(v)&&v>=0&&v<=0xffffffff;
    const identity=s=>s&&s.stStatus&&s.stStatus.stIdentity&&s.stStatus.stIdentity.nComponentId;
    const expr=(p,k)=>'%s%'+p+'.HMI_'+k+'%/s%';
    const label=(value,names)=>typeof value==='number'?(names[value]||String(value)):String(value||'Unknown').split('.').pop();
    const date=value=>{const n=Number(value);return Number.isSafeInteger(n)&&n>0&&n<=8640000000000000?new Date(n).toLocaleString():'—';};
    function read(symbol){
        return new Promise((resolve,reject)=>{
            let done=false,dispose;
            const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timeout);if(typeof dispose==='function')dispose();error?reject(error):resolve(value);};
            const timeout=setTimeout(()=>finish(Error('PLC read timeout')),5000);
            try{dispose=TcHmi.Symbol.readEx2(symbol,d=>d&&d.error===TcHmi.Errors.NONE&&d.value!=null?finish(null,d.value):finish(Error('PLC symbol unavailable')));if(done&&typeof dispose==='function')dispose();}
            catch(e){finish(e);}
        });
    }
    function validSnapshot(s){
        return s&&u32(s.nRevision)&&u32(s.nSessionHi)&&u32(s.nSessionLo)&&(s.nSessionHi||s.nSessionLo)&&
            Array.isArray(s.aDiagnostics)&&Number.isInteger(s.nDiagnosticCount)&&s.nDiagnosticCount>=0&&s.nDiagnosticCount<=16&&
            ['nActiveErrors','nActiveWarnings','nUnacknowledged'].every(k=>Number.isInteger(s[k])&&s[k]>=0&&s[k]<=16)&&
            typeof s.bOverflow==='boolean'&&typeof s.bLogPublicationFailed==='boolean';
    }
    function targets(){
        const entries=[...(global.RobitfRegistryClient?global.RobitfRegistryClient.diagnosticTargets():[]),...(global.RobitfDeviceManager?global.RobitfDeviceManager.diagnosticTargets():[]),
            ...(global.RobitfExecutionManager?global.RobitfExecutionManager.diagnosticTargets():[])];
        return Array.from(new Map(entries.map(x=>[x.path,x])).values());
    }
    function syncRegistry(){
        const items=targets(), names=new Set(items.map(x=>x.path));
        for(const [path] of records)if(!names.has(path))records.delete(path);
        for(const d of items){
            const old=records.get(d.path);
            if(!old||old.target.expectedId!==d.expectedId)records.set(d.path,{target:d,known:false,error:'Waiting for PLC'});
            else old.target=d;
        }
        return Array.from(records.values());
    }
    function state(){
        const now=Date.now(),rows=[],unknown=[],sources=[],summary={errors:0,warnings:0,unack:0,overflow:0,logFailures:0,faulted:0,unknown:0};
        for(const r of records.values()){
            const known=r.known&&now-r.time<15000;
            const componentKnown=r.componentTime!=null&&now-r.componentTime<15000;
            sources.push({path:r.target.path,label:r.target.label,known,expectedId:r.target.expectedId,
                componentState:componentKnown?r.componentState:null});
            if(!known){unknown.push(r.target.label);continue;}
            const s=r.status,c=r.component,id=identity(c);
            summary.errors+=s.nActiveErrors;summary.warnings+=s.nActiveWarnings;summary.unack+=s.nUnacknowledged;
            if(s.bOverflow)summary.overflow++;if(s.bLogPublicationFailed||s.bEventSourceInvalid)summary.logFailures++;
            if(s.bErrorActive&&s.nActiveErrors===0&&!s.bOverflow)summary.faulted++;
            for(const d of s.aDiagnostics){
                if(!d||d.bValid!==true||!validId(d.nDiagnosticInstanceId))continue;
                rows.push({key:r.target.path+'|'+s.nSessionHi+'|'+s.nSessionLo+'|'+d.nDiagnosticInstanceId,
                    path:r.target.path,source:r.target.label,componentId:id,sessionHi:s.nSessionHi,sessionLo:s.nSessionLo,revision:s.nRevision,
                    instanceId:d.nDiagnosticInstanceId,diagnosticId:d.nDiagnosticId,sourceId:d.nSourceId,causeSourceId:d.nCauseSourceId,causeDiagnosticId:d.nCauseDiagnosticId,
                    severity:label(d.eSeverity,severity),category:label(d.eCategory,categories),message:String(d.sMessage||''),
                    active:d.bActive===true,ack:d.bAcknowledged===true,state:d.bActive?'Active':'Resolved',ackText:d.bAcknowledged?'Yes':'No',
                    occurrences:d.nOccurrences,nativeCode:d.nNativeErrorCode,native:d.stNativeError,raised:date(d.nRaisedUtcMs),
                    resolved:date(d.nResolvedUtcMs),acknowledged:date(d.nAcknowledgedUtcMs),raisedMs:Number(d.nRaisedUtcMs)||0,
                    permitted:c.bControlEnabled===true});
            }
        }
        rows.sort((a,b)=>Number(b.active)-Number(a.active)||severity.indexOf(b.severity)-severity.indexOf(a.severity)||b.raisedMs-a.raisedMs||a.key.localeCompare(b.key));
        summary.unknown=unknown.length;
        return {rows,sources,unknown,summary};
    }
    function notify(){
        const s=state(), x=s.summary;
        const header=!s.sources.length?'Diagnostics: no components registered':
            'Errors '+x.errors+' · Warnings '+x.warnings+' · Unack '+x.unack+
            (x.faulted?' · Faulted '+x.faulted:'')+(x.overflow?' · Overflow '+x.overflow:'')+(x.logFailures?' · Log failure '+x.logFailures:'')+(x.unknown?' · Unknown '+x.unknown:'');
        if(header!==headerText){
            headerText=header;
            // Browser-local HMI symbol, not a PLC write.
            try{TcHmi.Symbol.writeEx('%i%V2_DiagnosticHeader%/i%',header,d=>{if(d&&d.error!==TcHmi.Errors.NONE)headerText='';});}
            catch(e){headerText='';}
        }
        for(const f of listeners){try{f(s);}catch(e){console.error('Diagnostic listener:',e);}}
    }
    async function pollOne(r){
        // Component lifecycle feedback is valid independently of Messenger availability.
        const component=read(expr(r.target.path,'COMPONENT_S')).then(c=>{
            const id=identity(c);
            if(!validId(id)||(r.target.expectedId&&id!==r.target.expectedId))throw Error('Component identity unavailable');
            if(records.get(r.target.path)===r){
                r.componentState=c.stStatus.eState;
                r.componentTime=Date.now();
            }
            return c;
        }).catch(e=>{
            r.componentState=null;r.componentTime=null;throw e;
        });
        const [c,s]=await Promise.allSettled([component,read(expr(r.target.path,'MESSENGER_S'))]);
        if(records.get(r.target.path)!==r)return;
        if(c.status==='fulfilled'&&s.status==='fulfilled'&&validSnapshot(s.value)){
            r.component=c.value;r.status=s.value;r.time=Date.now();r.known=true;r.error='';
        }else{
            r.known=false;r.error='Identity or diagnostic schema unavailable';r.status=null;r.component=null;
        }
    }
    async function refresh(){
        if(!started)return;
        if(polling){refreshPending=true;return;}
        clearTimeout(timer);polling=true;
        try{
            const list=syncRegistry();
            // Bound parallel ADS reads, even with a large registry.
            for(let i=0;i<list.length;i+=6){await Promise.all(list.slice(i,i+6).map(pollOne));notify();}
            if(!list.length)notify();
        }finally{
            polling=false;
            const delay=refreshPending?0:2000;refreshPending=false;timer=setTimeout(refresh,delay);
        }
    }
    function registryChanged(){
        const sig=JSON.stringify(targets());
        if(sig===registrySignature)return;
        registrySignature=sig;syncRegistry();notify();refresh();
    }
    function start(){
        if(started)return;started=true;
        global.RobitfDeviceManager.subscribe(registryChanged);
        if(global.RobitfRegistryClient)global.RobitfRegistryClient.subscribe(registryChanged);
        if(global.RobitfExecutionManager)global.RobitfExecutionManager.subscribe(registryChanged);
        refresh();
    }
    function subscribe(fn){listeners.add(fn);fn(state());return ()=>listeners.delete(fn);}
    function find(owner,suffix){const el=owner.getElement().find('[id$="'+suffix+'"]');return el.length?TcHmi.Controls.get(el.attr('id')):null;}
    function root(owner){const el=owner&&owner.getElement()[0];const r=el&&el.closest('[data-robitf-diagnostics]');return r&&TcHmi.Controls.get(r.id);}
    function binding(owner){const r=root(owner);return r&&screens.get(r);}
    function bindScreen(owner,scope){
        if(!owner||screens.has(owner))return;
        const b={owner,scope:scope||preferredPath||'',selectedKey:null,busy:false,attempt:0,sourceMap:[],selectionMessage:'',last:null};
        preferredPath='';screens.set(owner,b);
        function connect(){
            if(!document.documentElement.contains(owner.getElement()[0])){if(++b.attempt<50)setTimeout(connect,50);else screens.delete(owner);return;}
            const c={};
            for(const id of ['DiagErrors','DiagWarnings','DiagUnack','DiagUnknown','DiagOverflow','DiagLogFailures','DiagFaulted','DiagConnectivity','DiagSource','DiagState','DiagSeverity','DiagCategory','DiagTable','DiagDetailSource','DiagDetailIdentity','DiagDetailMessage','DiagDetailNative','DiagDetailCause','DiagDetailTimes','DiagDetailState','DiagAck','DiagFeedback']){
                c[id]=find(owner,id);
                if(!c[id]){if(++b.attempt<50)setTimeout(connect,50);else screens.delete(owner);return;}
            }
            b.controls=c;activeScreens.add(b);b.dispose=subscribe(s=>render(b,s));
            TcHmi.EventProvider.register(owner.getId()+'.onDetached',event=>{b.dispose();activeScreens.delete(b);screens.delete(owner);event.destroy();});
        }
        setTimeout(connect,0);
    }
    function chosen(b){return b.last&&b.last.rows.find(r=>r.key===b.selectedKey);}
    function filter(b,s){
        const c=b.controls,src=c.DiagSource.getSelectedId(),sState=c.DiagState.getSelectedId(),sev=c.DiagSeverity.getSelectedId(),cat=c.DiagCategory.getSelectedId();
        const scope=b.sourceMap[src-1]&&b.sourceMap[src-1].path;
        return s.rows.filter(r=>(!scope||r.path===scope)&&
            (sState===0&&r.active||sState===1||sState===2&&!r.ack||sState===3&&!r.active)&&
            (!sev||r.severity===severity[sev-1])&&(!cat||r.category===categories[cat-1]));
    }
    function detail(b){
        const c=b.controls,r=chosen(b);
        for(const id of ['DiagDetailSource','DiagDetailIdentity','DiagDetailMessage','DiagDetailNative','DiagDetailCause','DiagDetailTimes','DiagDetailState'])c[id].setText('—');
        c.DiagAck.setIsEnabled(false);
        if(!r)return;
        c.DiagDetailSource.setText(r.source+' · Component '+r.componentId);
        c.DiagDetailIdentity.setText('Diagnostic '+r.diagnosticId+' · Instance '+r.instanceId+' · Occurrences '+r.occurrences);
        c.DiagDetailMessage.setText(r.message);
        c.DiagDetailNative.setText('Code '+r.nativeCode+(r.native?' · '+JSON.stringify(r.native):''));
        // Resolve links only when unambiguous; never guess a historical cause.
        const chain=[],seen=new Set([r.key]);let node=r;
        while(node.causeSourceId&&chain.length<8){
            const candidates=b.last.rows.filter(x=>x.sourceId===node.causeSourceId&&x.diagnosticId===node.causeDiagnosticId);
            if(candidates.length!==1){
                chain.push('Source '+node.causeSourceId+' / diagnostic '+node.causeDiagnosticId+
                    (candidates.length?' (ambiguous occurrence)':' (not in current snapshot)'));break;
            }
            const cause=candidates[0];
            if(seen.has(cause.key)){chain.push('Cause cycle');break;}
            seen.add(cause.key);chain.push(cause.source+' — '+cause.message);node=cause;
        }
        c.DiagDetailCause.setText(chain.length?chain.join(' ← '):'No reported cause');
        c.DiagDetailTimes.setText('Raised: '+r.raised+' | Resolved: '+r.resolved+' | Acknowledged: '+r.acknowledged);
        c.DiagDetailState.setText(r.state+' · Acknowledged: '+r.ackText);
        c.DiagAck.setIsEnabled(!b.busy&&!r.ack&&r.permitted);
    }
    function render(b,s){
        if(!b.controls)return;
        const c=b.controls,x=s.summary;b.last=s;
        for(const [id,value] of Object.entries({DiagErrors:x.errors,DiagWarnings:x.warnings,DiagUnack:x.unack,DiagUnknown:x.unknown,DiagOverflow:x.overflow,DiagLogFailures:x.logFailures,DiagFaulted:x.faulted}))c[id].setText(String(value));
        c.DiagConnectivity.setText(!s.sources.length?'No registered components':s.unknown.length?'Unknown: '+s.unknown.join(', '):'All registered components reporting');
        const signature=JSON.stringify(s.sources.map(x=>[x.path,x.label]));
        if(signature!==b.signature){
            const old=b.sourceMap[c.DiagSource.getSelectedId()-1];
            b.sourceMap=s.sources;b.signature=signature;
            c.DiagSource.setSrcData([{id:0,text:'All components',value:0},...s.sources.map((d,i)=>({id:i+1,text:d.label,value:i+1}))]);
            const requested=b.scope||(old&&old.path);
            const idx=s.sources.findIndex(d=>d.path===requested);
            c.DiagSource.setSelectedId(idx>=0?idx+1:0);
            if(requested&&idx<0)b.selectionMessage='Requested component is not registered; showing all registered components.';
            b.scope='';
        }
        const rows=filter(b,s);
        if(b.selectedKey&&!rows.some(r=>r.key===b.selectedKey)){b.selectedKey=null;b.selectionMessage='Selected diagnostic is no longer visible.';}
        const data=rows.map(r=>({...r}));
        const signatureRows=JSON.stringify(data);
        if(signatureRows!==b.rowSignature){
            b.rowSignature=signatureRows;b.updatingRows=true;
            try{c.DiagTable.setSrcData(data);
                if(b.selectedKey){const i=rows.findIndex(r=>r.key===b.selectedKey);if(i>=0)c.DiagTable.setSelectedRowIndex(i);}
            }finally{b.updatingRows=false;}
        }
        c.DiagFeedback.setText(b.selectionMessage||'Select a row to show its details.');
        detail(b);
    }
    function filterChanged(owner){const b=binding(owner);if(b&&b.controls&&b.last)render(b,b.last);}
    function openRow(owner){
        const b=binding(owner);if(!b||!b.last||b.updatingRows)return;
        const row=b.controls.DiagTable.getSelectedRowValue();
        const current=row&&b.last.rows.find(r=>r.key===row.key&&r.revision===row.revision);
        if(!current){b.selectedKey=null;b.selectionMessage='Select a current diagnostic row.';}
        else {b.selectedKey=current.key;b.selectionMessage='Diagnostic selected.';}
        render(b,b.last);
    }
    async function acknowledge(owner){
        const b=binding(owner),r=b&&chosen(b);if(!r||b.busy||r.ack||!r.permitted)return;
        b.busy=true;b.selectionMessage='Submitting acknowledgement…';render(b,b.last);
        try{b.selectionMessage=await global.RobitfRequestManager.acknowledgeDiagnostic(owner,r,()=>{
            if(binding(owner)!==b)return false;
            const latest=state().rows.find(x=>x.key===r.key);
            return b.selectedKey===r.key&&latest&&latest.revision===r.revision&&!latest.ack;
        });}
        catch(e){b.selectionMessage=e.message||String(e);}
        finally{b.busy=false;if(binding(owner)===b)render(b,state());refresh();}
    }
    function openComponent(path){
        preferredPath=typeof path==='string'?path:'';
        for(const b of activeScreens){
            const el=b.owner.getElement()[0];
            if(!document.documentElement.contains(el))continue;
            const index=b.sourceMap.findIndex(d=>d.path===preferredPath);
            if(index>=0){
                b.selectedKey=null;b.selectionMessage='Component filter applied.';
                b.controls.DiagSource.setSelectedId(index+1);
                render(b,state());preferredPath='';
            }
        }
        const region=TcHmi.Controls.get('Region_Center');
        if(region&&typeof region.setTargetContent==='function')region.setTargetContent('Pages/Diagnostics.content');
    }
    global.RobitfDiagnosticsManager=Object.freeze({start,refresh,subscribe,bindScreen,filterChanged,openRow,acknowledge,openComponent});
    function boot(){if(global.RobitfDeviceManager)start();}
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})(window);
