(function(global){
    'use strict';
    if(global.RobitfDeviceManager)return;
    const catalog=global.RobitfDeviceCatalog;
    const registry=new Map(), listeners=new Set(), workspaces=new WeakMap();
    const pathPattern=/^ADS\.[A-Za-z0-9_]+\.[A-Za-z_][A-Za-z0-9_.]*(?:\[\d+\])?(?:\.[A-Za-z_][A-Za-z_0-9]*(?:\[\d+\])?)*$/;
    const clone=v=>JSON.parse(JSON.stringify(v));
    let generation=0, handle=0, hostId=0, active=null, subscriptions=[], message='Select a device.', loading=false;
    const editorUrls={
        MOTION:'UC_MotionParameters',AXIS:'UC_MotionParameters',CAMERA:'UC_CameraParameters',TOOL:'UC_ToolParameters',
        JOG:'UC_JogParameters',POINTMANAGER:'UC_PointEditor',PALLETMANAGER:'UC_PalletParameters'
    };
    function validPath(p){return typeof p==='string'&&pathPattern.test(p);}
    function identity(s){return s&&s.stStatus&&s.stStatus.stIdentity&&s.stStatus.stIdentity.nComponentId;}
    function validId(v){return Number.isInteger(v)&&v>0&&v<=0xffffffff;}
    function expression(path,name){return '%s%'+path+'.HMI_'+name+'%/s%';}
    function notify(){const state={generation,active,message,loading,devices:list()};listeners.forEach(fn=>{try{fn(state);}catch(e){console.error('Context listener:',e);}});}
    function list(){return Array.from(registry.values(),r=>({key:r.key,id:r.id,label:r.label,type:r.type}));}
    function diagnosticTargets(){
        const targets=new Map();
        for(const entry of registry.values()){
            targets.set(entry.path,{path:entry.path,label:entry.label,type:entry.type,expectedId:entry.expectedId});
            for(const f of entry.features)targets.set(f.path,{path:f.path,label:entry.label+' / '+f.label,type:f.type,expectedId:f.expectedId});
        }
        return Array.from(targets.values());
    }
    function subscribe(callback){listeners.add(callback);callback({generation,active,message,loading,devices:list()});return ()=>listeners.delete(callback);}
    function register(config){
        if(!config||typeof config.key!=='string'||!config.key||typeof config.label!=='string'||!validPath(config.path)||!catalog[config.type]||catalog[config.type].group!=='Devices')throw Error('Invalid device registration.');
        if(registry.has(config.key)||Array.from(registry.values()).some(r=>r.path===config.path))throw Error('Device key or path already registered.');
        const features=(config.features||[]).map(f=>{
            if(!f||!catalog[f.type]||catalog[f.type].group!=='Features'||!validPath(f.path)||f.path===config.path)throw Error('Invalid feature registration.');
            return Object.freeze({type:f.type,path:f.path,label:f.label||f.type,expectedId:f.expectedId||0,jogHoldEnabled:f.jogHoldEnabled===true,draftSeeds:clone(f.draftSeeds||{})});
        });
        if(new Set(features.map(f=>f.path)).size!==features.length)throw Error('Duplicate feature instance path.');
        registry.set(config.key,Object.freeze({key:config.key,id:++handle,label:config.label,type:config.type,path:config.path,expectedId:config.expectedId||0,features,draftSeeds:clone(config.draftSeeds||{})}));
        notify();return config.key;
    }
    function unregister(key){if(loading||(active&&active.key===key))clear('Device registration removed.');registry.delete(key);notify();}
    function stopWatches(){subscriptions.forEach(fn=>{try{fn();}catch(e){console.error(e);}});subscriptions=[];}
    function clear(reason){
        generation++;active=null;loading=false;stopWatches();
        if(global.RobitfDraftManager)global.RobitfDraftManager.clear();
        message=reason||'Select a device.';notify();
    }
    function read(symbol){
        return new Promise((resolve,reject)=>{
            let stop,done=false;
            const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);if(stop)stop();error?reject(error):resolve(value);};
            const timer=setTimeout(()=>finish(Error('PLC symbol read timed out.')),5000);
            try{stop=TcHmi.Symbol.readEx2(symbol,data=>data&&data.error===TcHmi.Errors.NONE&&data.value!=null?finish(null,data.value):finish(Error('Symbol unavailable: '+symbol)));if(done&&stop)stop();}
            catch(e){finish(e);}
        });
    }
    async function resolveContext(entry,token){
        const s=await read(expression(entry.path,'COMPONENT_S'));
        const id=identity(s);
        if(!validId(id)||(entry.expectedId&&id!==entry.expectedId))throw Error('PLC component identity mismatch: '+entry.label);
        // Verify every typed PLC status/control symbol before presenting the control.
        const descriptor=catalog[entry.type];
        const names=descriptor.parameters.filter(p=>/_(S|C)$/.test(p)&&p!=='COMPONENT_S');
        await Promise.all(names.map(n=>read(expression(entry.path,n))));
        if(token!==generation)throw Error('Selection changed.');
        return Object.freeze({path:entry.path,componentId:id,generation:token,type:entry.type,label:entry.label,jogHoldEnabled:entry.jogHoldEnabled===true,draftSeeds:entry.draftSeeds||{}});
    }
    function contexts(){return active?[active.device,...active.features]:[];}
    function isCurrent(path,id,token){return generation===token&&contexts().some(c=>c.path===path&&c.componentId===id);}
    function watchIdentity(context){
        const symbol=new TcHmi.Symbol(expression(context.path,'COMPONENT_S'));
        const stop=symbol.watch(data=>{
            if(!isCurrent(context.path,context.componentId,context.generation))return;
            if(!data||data.error!==TcHmi.Errors.NONE||identity(data.value)!==context.componentId)clear('PLC identity or connection changed. Select the device again.');
        });
        if(isCurrent(context.path,context.componentId,context.generation))subscriptions.push(()=>{if(typeof stop==='function')stop();if(!symbol.isDestroyed())symbol.destroy();});else{if(typeof stop==='function')stop();symbol.destroy();}
    }
    async function select(key){
        const entry=registry.get(key);
        clear();
        if(!entry){message='Unknown device.';notify();return false;}
        const token=generation;loading=true;message='Reading '+entry.label+'…';notify();
        try{
            const device=await resolveContext(entry,token);
            const results=await Promise.allSettled(entry.features.map(f=>resolveContext(f,token)));
            if(token!==generation||registry.get(key)!==entry)return false;
            const features=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
            if(new Set([device,...features].map(c=>c.componentId)).size!==features.length+1)throw Error('Duplicate PLC component identities in device context.');
            const missing=entry.features.filter((_,i)=>results[i].status==='rejected').map(f=>f.label);
            active=Object.freeze({key,device,features:Object.freeze(features)});
            for(const c of contexts()){
                for(const k of draftKinds(c))global.RobitfDraftManager.begin({...c,kind:k},c.draftSeeds[k]);
            }
            loading=false;message=entry.label+(missing.length?' · unavailable: '+missing.join(', '):' · selected');notify();
            for(const c of contexts())watchIdentity(c);
            return token===generation;
        }catch(e){if(token===generation)clear(e.message||String(e));return false;}
    }
    function draftKinds(context){return catalog[context.type].parameters.filter(p=>p.endsWith('_DRAFT')).map(p=>p.slice(0,-6));}
    function controlAttrs(context){
        const attrs={};
        for(const p of catalog[context.type].parameters){
            const k='data-tchmi-'+p.toLowerCase();
            if(/_(S|C)$/.test(p))attrs[k]=expression(context.path,p);
            else if(p==='COMPONENT_PATH')attrs[k]=context.path;
            else if(p==='JOG_HOLD_ENABLED')attrs[k]=context.jogHoldEnabled;
            else if(p.endsWith('_DRAFT_COMPONENT_ID'))attrs[k]=0;
            else if(p==='MOTION_POINT_NAME')attrs[k]='';
            else if(p==='DIAGNOSTIC_INDEX'||p==='EXECUTION_ID')attrs[k]=0;
        }
        return attrs;
    }
    function mountHost(parent,url,attrs,context,editor){
        const id=parent.getId()+'_V2_'+(++hostId);
        const host=TcHmi.ControlFactory.createEx('TcHmi.Controls.System.TcHmiUserControlHost',id,{
            'data-tchmi-target-user-control':url,'data-tchmi-left':0,'data-tchmi-right':0,'data-tchmi-top':0,'data-tchmi-width-mode':'Parent','data-tchmi-height-mode':'Content',...attrs
        },parent);
        if(!host)throw Error('Cannot create '+url);
        const el=host.getElement()[0];
        el.setAttribute('data-hmi-layout-cell','host');
        el.setAttribute('data-robitf-context-generation',String(context.generation));
        if(editor)el.setAttribute('data-robitf-editor-host','true');
        parent.addChild(host);
        if(global.HmiResponsiveLayout)global.HmiResponsiveLayout.refresh();
        return host;
    }
    // All mounted command targets are concrete and immutable for this host lifetime.
    function mountControl(parent,context){
        if(!isCurrent(context.path,context.componentId,context.generation))throw Error('Expired device context.');
        const host=mountHost(parent,catalog[context.type].url,controlAttrs(context),context,false);
        const disposers=draftKinds(context).map(kind=>global.RobitfDraftManager.subscribe({...context,kind},state=>{
            const setDraft=host['set'+kind+'_DRAFT'],setId=host['set'+kind+'_DRAFT_COMPONENT_ID'];
            if(typeof setId==='function')setId.call(host,0);
            if(typeof setDraft==='function')setDraft.call(host,state.published||state.working||null);
            if(kind==='MOTION'&&typeof host.setMOTION_POINT_NAME==='function')host.setMOTION_POINT_NAME(state.published?state.published.Name:'');
            if(typeof setId==='function'&&state.published)setId.call(host,state.componentId);
        }));
        return {host,dispose:()=>disposers.forEach(fn=>fn())};
    }
    function mountEditor(parent,context,kind){
        const editor=editorUrls[kind];if(!editor)return null;
        return {host:mountHost(parent,'UserControl/Parameters/'+editor+'.usercontrol',{
            'data-tchmi-context_path':context.path,'data-tchmi-context_id':context.componentId,'data-tchmi-context_generation':context.generation,
            'data-tchmi-draft_kind':kind,'data-tchmi-field_prefix':''
        },context,true),dispose:()=>{}};
    }
    function destroyMounted(parent,items){for(const item of items.splice(0)){try{item.dispose();parent.removeChild(item.host);item.host.destroy();}catch(e){console.error('Unmount:',e);}}}
    function child(owner,suffix){const el=owner.getElement().find('[id$="'+suffix+'"]');return el.length?TcHmi.Controls.get(el.attr('id')):null;}
    function rootOf(owner){const el=owner&&owner.getElement()[0];const root=el&&el.closest('[data-robitf-workspace]');return root&&TcHmi.Controls.get(root.id);}
    function bindWorkspace(owner){
        if(!owner||workspaces.has(owner))return;
        let tries=0;
        const binding={dispose:null};workspaces.set(owner,binding);
        function connect(){
            const el=owner.getElement()[0];if(!document.documentElement.contains(el)){workspaces.delete(owner);return;}
            const selector=child(owner,'DevicePicker'),status=child(owner,'DeviceContextStatus');
            const deviceMount=child(owner,'DeviceMount'),featureMount=child(owner,'FeatureMount'),editorMount=child(owner,'EditorMount');
            if(!selector||!status||!deviceMount||!featureMount||!editorMount){if(++tries<40)setTimeout(connect,50);else workspaces.delete(owner);return;}
            let rendered=-1, renderedActive=null, listJson='';
            const devices=[],features=[],editors=[];
            const cleanup=()=>{destroyMounted(deviceMount,devices);destroyMounted(featureMount,features);destroyMounted(editorMount,editors);};
            binding.dispose=subscribe(state=>{
                status.setText(state.message);
                const choices=state.devices.map(d=>({id:d.id,text:d.label+' ('+d.type+')',value:d.id}));
                const json=JSON.stringify(choices);if(json!==listJson){selector.setSrcData(choices);listJson=json;}
                if(rendered===state.generation&&renderedActive===state.active)return;
                cleanup();rendered=state.generation;renderedActive=state.active;
                if(!state.active)return;
                try{
                    devices.push(mountControl(deviceMount,state.active.device));
                    state.active.features.forEach(c=>features.push(mountControl(featureMount,c)));
                    for(const c of [state.active.device,...state.active.features]){
                        for(const k of draftKinds(c)){const e=mountEditor(editorMount,c,k);if(e)editors.push(e);}
                    }
                }catch(e){cleanup();status.setText('Cannot mount selected context: '+e.message);console.error(e);}
            });
            TcHmi.EventProvider.register(owner.getId()+'.onDetached',event=>{binding.dispose();cleanup();workspaces.delete(owner);event.destroy();});
        }
        setTimeout(connect,0);
    }
    function selectFromWorkspace(owner){
        const root=rootOf(owner);if(!root)return;
        const picker=child(root,'DevicePicker');
        const choice=picker&&Array.from(registry.values()).find(r=>r.id===picker.getSelectedId());
        if(choice)select(choice.key);
    }
    function guardDraft(owner,path,id,kind,settings,pointName){
        const el=owner&&owner.getElement()[0];const marker=el&&el.closest('[data-robitf-context-generation]');
        if(!marker)return true;
        if(pointName!==undefined&&pointName!==settings.Name)return false;
        return global.RobitfDraftManager.authorized({path,componentId:id,generation:Number(marker.getAttribute('data-robitf-context-generation')),kind},settings);
    }
    function guardOwner(owner){
        const el=owner&&owner.getElement()[0];const marker=el&&el.closest('[data-robitf-context-generation]');
        return !marker||Number(marker.getAttribute('data-robitf-context-generation'))===generation&&active!==null;
    }
    global.RobitfDeviceManager=Object.freeze({register,unregister,list,diagnosticTargets,subscribe,select,clear,isCurrent,guardOwner,guardDraft,mountControl,mountEditor,bindWorkspace,selectFromWorkspace});
})(window);
