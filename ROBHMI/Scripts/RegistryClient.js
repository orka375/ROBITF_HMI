(function(global){
    'use strict';
    if(global.RobitfRegistryClient)return;
    const listeners=new Set();
    const plcPath=/^[A-Za-z_][A-Za-z0-9_]*(?:\[\d+\])?(?:\.[A-Za-z_][A-Za-z0-9_]*(?:\[\d+\])?)*$/;
    const id=n=>Number.isInteger(n)&&n>0&&n<=0xffffffff;
    let config={runtime:'PLC1',path:'GVL_HMI.Registry.HMI_REGISTRY_S'},timer=0,running=false,polling=false,epoch=0;
    let state={ready:false,message:'Komponentenregistrierung wird geladen.',header:null,components:[],relations:[]};
    let signature='';
    function notify(){for(const fn of listeners){try{fn(state);}catch(error){console.error('Registry listener:',error);}}}
    function subscribe(fn){listeners.add(fn);fn(state);return ()=>listeners.delete(fn);}
    function read(path){
        return new Promise((resolve,reject)=>{
            let stop,done=false;
            const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timeout);if(typeof stop==='function')stop();error?reject(error):resolve(value);};
            const timeout=setTimeout(()=>finish(Error('Registry: PLC-Lesezugriff abgelaufen.')),5000);
            try{stop=TcHmi.Symbol.readEx2('%s%'+path+'%/s%',d=>d&&d.error===TcHmi.Errors.NONE&&d.value!=null?finish(null,d.value):finish(Error('Registry-Symbol nicht verfügbar: '+path)));if(done&&typeof stop==='function')stop();}
            catch(error){finish(error);}
        });
    }
    function header(h){
        if(!h||h.nSchemaVersion!==1||!Number.isInteger(h.nRevision)||h.nRevision<0||h.nRevision>0xffffffff||
            typeof h.sSession!=='string'||!h.sSession||!Number.isInteger(h.nComponentCount)||h.nComponentCount<0||h.nComponentCount>256||
            !Number.isInteger(h.nRelationCount)||h.nRelationCount<0||h.nRelationCount>512||h.bReady!==true||h.bError!==false)
            throw Error(h?.sDiagnostic||'Registry ist noch nicht bereit oder hat eine unbekannte Version.');
        return h;
    }
    function version(h){return JSON.stringify([h.sSession,h.nRevision,h.nComponentCount,h.nRelationCount]);}
    function parseSnapshot(snapshot){
        const h=header(snapshot?.stHeader);
        if(!Array.isArray(snapshot.aComponents)||snapshot.aComponents.length<h.nComponentCount||
            !Array.isArray(snapshot.aRelations)||snapshot.aRelations.length<h.nRelationCount)throw Error('Unvollständiger Registry-Snapshot.');
        const components=snapshot.aComponents.slice(0,h.nComponentCount),relations=snapshot.aRelations.slice(0,h.nRelationCount);
        const ids=new Set(),paths=new Set();
        for(const c of components){
            if(!c||c.bRegistered!==true||!id(c.nComponentId)||typeof c.sPlcPath!=='string'||c.sPlcPath.length>255||!plcPath.test(c.sPlcPath)||
                typeof c.sName!=='string'||!c.sName||c.sName.length>80||typeof c.sType!=='string'||typeof c.sCategory!=='string'||
                !Number.isInteger(c.nUnitId)||c.nUnitId<0||c.nUnitId>0xffffffff||!Number.isInteger(c.nOwnerId)||c.nOwnerId<0||c.nOwnerId>0xffffffff||
                ids.has(c.nComponentId)||paths.has(c.sPlcPath)||
                (c.sParameterPath&&!plcPath.test(c.sParameterPath)))throw Error('Ungültige oder doppelte Komponentenregistrierung.');
            ids.add(c.nComponentId);paths.add(c.sPlcPath);
        }
        const byId=new Map(components.map(c=>[c.nComponentId,c]));
        for(const c of components)if(c.nUnitId&&byId.get(c.nUnitId)?.sCategory!=='UNIT')throw Error('Unit der Komponente fehlt.');
        const keys=new Set();
        for(const r of relations){
            const key=JSON.stringify([r?.nSourceId,r?.nTargetId,r?.sKind]);
            if(!r||!ids.has(r.nSourceId)||!ids.has(r.nTargetId)||r.nSourceId===r.nTargetId||
                !['HAS_FEATURE','HAS_TOOL','HAS_SKILL','EXECUTION_CHILD','USES_RESOURCE'].includes(r.sKind)||keys.has(key))throw Error('Ungültige Registry-Beziehung.');
            keys.add(key);
        }
        return {header:{...h},components:components.map(c=>Object.freeze({...c})),relations:relations.map(r=>Object.freeze({...r}))};
    }
    function configurations(snapshot,runtime=config.runtime){
        if(!/^[A-Za-z0-9_]+$/.test(runtime))throw Error('Ungültiger Runtime-Alias.');
        const prefix='ADS.'+runtime+'.',key=c=>runtime+':'+c.nComponentId;
        const byId=new Map(snapshot.components.map(c=>[c.nComponentId,c]));
        const features=c=>snapshot.relations.filter(r=>r.sKind==='HAS_FEATURE'&&r.nSourceId===c.nComponentId).map(r=>byId.get(r.nTargetId)).map(f=>({
            type:global.RobitfDeviceCatalog[f.sType]?.group==='Features'?f.sType:'FEATURE',path:prefix+f.sPlcPath,label:f.sName,
            expectedId:f.nComponentId,jogHoldEnabled:f.bJogHoldEnabled===true
        }));
        const devices=snapshot.components.filter(c=>['UNIT','TOOL'].includes(c.sCategory)).map(c=>({
            key:key(c),label:c.sName+(c.bSimulation?' · Simulation':''),
            type:global.RobitfDeviceCatalog[c.sType]?.group==='Devices'?c.sType:'DEVICE',
            path:prefix+c.sPlcPath,expectedId:c.nComponentId,category:c.sCategory,unitId:c.nUnitId,
            features:features(c)
        }));
        const executions=snapshot.components.filter(c=>['SKILL','EXECUTION','PROCEDURE','PROCESS'].includes(c.sCategory)).map(c=>{
            const type=['PROCEDURE','PROCESS'].includes(c.sCategory)?c.sCategory:'SKILL';
            const schema=c.sParameterSchema;
            const knownSchema=!!global.RobitfExecutionCatalog[schema]?.schema;
            return {key:key(c),label:c.sName,type,path:prefix+c.sPlcPath,expectedId:c.nComponentId,unitId:c.nUnitId,hasSequence:c.bHasSequence===true,
                skillType:type==='SKILL'&&knownSchema?schema:null,
                children:snapshot.relations.filter(r=>r.sKind==='EXECUTION_CHILD'&&r.nSourceId===c.nComponentId).map(r=>key(byId.get(r.nTargetId))),
                allowManualExecution:c.bManualExecutionAllowed===true&&(type==='PROCESS'||!c.sParameterPath||knownSchema),
                parameters:type==='SKILL'&&knownSchema&&c.sParameterPath?{path:prefix+c.sParameterPath,schema,editable:c.bParameterEditingAllowed===true}:null};
        });
        return {devices,executions};
    }
    function invalidate(message){
        if(state.ready||signature){
            signature='';global.RobitfDeviceManager.replaceRegistry([]);global.RobitfExecutionManager.replaceRegistry([]);
        }
        state={...state,ready:false,message,components:[],relations:[]};notify();
    }
    async function refresh(){
        if(polling)return;polling=true;const token=epoch;
        const root='ADS.'+config.runtime+'.'+config.path;
        try{
            const before=header(await read(root+'::stHeader'));
            if(token!==epoch)return;
            const next=version(before);
            if(state.ready&&signature===next)return;
            const snapshot=parseSnapshot(await read(root));
            const after=header(await read(root+'::stHeader'));
            if(token!==epoch)return;
            if(version(before)!==version(after)||version(snapshot.header)!==next)throw Error('Registry wurde während des Lesens geändert.');
            const entries=configurations(snapshot);
            // Both managers validate the entire replacement before either changes its live targets.
            global.RobitfDeviceManager.validateRegistry(entries.devices);
            global.RobitfExecutionManager.validateRegistry(entries.executions);
            global.RobitfDeviceManager.replaceRegistry(entries.devices);
            global.RobitfExecutionManager.replaceRegistry(entries.executions);
            signature=next;state={...snapshot,ready:true,message:snapshot.components.length+' Komponenten registriert.'};notify();
        }catch(error){if(token===epoch)invalidate(error.message||String(error));}
        finally{polling=false;}
    }
    function start(options){
        if(options){if(running)throw Error('Registry-Verbindung ist bereits gestartet.');config={...config,...options};}
        if(running)return;running=true;
        const tick=async()=>{await refresh();if(running)timer=setTimeout(tick,2000);};void tick();
    }
    function stop(){running=false;epoch++;clearTimeout(timer);invalidate('Registry-Verbindung beendet.');}
    function diagnosticTargets(){return state.ready?state.components.map(c=>({path:'ADS.'+config.runtime+'.'+c.sPlcPath,label:c.sName,type:c.sType,expectedId:c.nComponentId})):[];}
    global.RobitfRegistryClient=Object.freeze({start,stop,refresh,subscribe,parseSnapshot,configurations,diagnosticTargets});
    // Engineering live views may retain an older Desktop trigger set. Discovery
    // is independent of the view and must also start after dependencies load.
    if(typeof document!=='undefined'){
        if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>start(),{once:true});
        else start();
    }
})(window);
