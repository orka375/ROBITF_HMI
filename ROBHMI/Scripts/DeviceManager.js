(function(global){
    'use strict';
    if(global.RobitfDeviceManager)return;
    const catalog=global.RobitfDeviceCatalog;
    let registry=new Map();
    const listeners=new Set(), workspaces=new WeakMap();
    const pathPattern=/^ADS\.[A-Za-z0-9_]+\.[A-Za-z_][A-Za-z0-9_.]*(?:\[\d+\])?(?:\.[A-Za-z_][A-Za-z_0-9]*(?:\[\d+\])?)*$/;
    const clone=v=>JSON.parse(JSON.stringify(v));
    let replacing=false, selectedKey=null;
    let generation=0, handle=0, hostId=0, active=null, subscriptions=[], message='Select a device.', loading=false;
    const editorUrls={
        MOTION:'UC_MotionParameters',AXIS:'UC_MotionParameters',CAMERA:'UC_CameraParameters',TOOL:'UC_ToolParameters',
        POINTMANAGER:'UC_PointEditor',PALLETMANAGER:'UC_PalletParameters'
    };
    function validPath(p){return typeof p==='string'&&pathPattern.test(p);}
    function identity(s){return s&&s.stStatus&&s.stStatus.stIdentity&&s.stStatus.stIdentity.nComponentId;}
    function validId(v){return Number.isInteger(v)&&v>0&&v<=0xffffffff;}
    function expression(path,name){return '%s%'+path+'.HMI_'+name+'%/s%';}
    function notify(){if(replacing)return;const state={generation,active,message,loading,devices:list()};listeners.forEach(fn=>{try{fn(state);}catch(e){console.error('Context listener:',e);}});}
    function list(){return Array.from(registry.values(),r=>({key:r.key,id:r.id,label:r.label,type:r.type,category:r.category,unitId:r.unitId}));}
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
        registry.set(config.key,Object.freeze({key:config.key,id:config.expectedId||++handle,category:config.category||'UNIT',unitId:config.unitId||config.expectedId||0,label:config.label,type:config.type,path:config.path,expectedId:config.expectedId||0,features,draftSeeds:clone(config.draftSeeds||{})}));
        notify();return config.key;
    }
    function buildRegistry(configs){
        if(!Array.isArray(configs))throw Error('Device registry must be an array.');
        const old=registry,oldHandle=handle;registry=new Map();replacing=true;
        try{for(const entry of configs)register(entry);return registry;}
        finally{registry=old;handle=oldHandle;replacing=false;}
    }
    function validateRegistry(configs){buildRegistry(configs);}
    function replaceRegistry(configs){
        const next=buildRegistry(configs),previous=selectedKey;
        registry=next;
        clear(configs.length?'Komponenten geladen.':'Keine Komponenten verfügbar.');
        const choice=registry.get(previous)||[...registry.values()].find(x=>x.category==='UNIT');
        if(choice)void select(choice.key);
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
        selectedKey=key;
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
            const unavailable=Object.freeze(Object.fromEntries(entry.features.flatMap((f,i)=>results[i].status==='rejected'?[[f.type,String(results[i].reason?.message||results[i].reason)]]:[])));
            active=Object.freeze({key,device,features:Object.freeze(features),unavailable});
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
            else if(p==='CONTEXT_GENERATION')attrs[k]=context.generation;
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
    // E_ComponentState (COMMON): accept numeric ADS values and qualified enum names.
    const componentStates=['UNAVAILABLE','INITIALIZING','NOT_READY','READY','STARTING','EXECUTING','PAUSING','PAUSED','STOPPING','STOPPED','FAULTED','RECOVERY_REQUIRED','RECOVERING'];
    function overviewState(value){
        const name=typeof value==='number'?componentStates[value]:typeof value==='string'?value.split('.').pop():null;
        const state=componentStates.includes(name)?name:'UNKNOWN';
        const color=state==='READY'?'ready':state==='EXECUTING'?'executing':
            ['STOPPING','STOPPED','FAULTED','RECOVERY_REQUIRED','RECOVERING'].includes(state)?'fault':'idle';
        return {text:state.replace(/_/g,' '),color};
    }
    function bindOverview(mount,empty){
        const cards=new Map();
        let sources=new Map();
        function feedback(entry){
            const source=sources.get(entry.path);
            return overviewState(source&&source.expectedId===entry.expectedId?source.componentState:null);
        }
        function createCard(){
            const id=mount.getId()+'_State_'+(++hostId);
            const root=TcHmi.ControlFactory.createEx('TcHmi.Controls.System.TcHmiContainer',id,{
                'data-tchmi-left':0,'data-tchmi-right':0,'data-tchmi-top':0,'data-tchmi-width-mode':'Parent',
                'data-tchmi-height-mode':'Value','data-tchmi-height':44,'data-tchmi-height-unit':'px'
            },mount);
            if(!root)return null;
            function textControl(suffix,top,height){
                return TcHmi.ControlFactory.createEx('TcHmi.Controls.Beckhoff.TcHmiTextblock',id+suffix,{
                    'data-tchmi-left':4,'data-tchmi-right':4,'data-tchmi-top':top,'data-tchmi-width-mode':'Parent',
                    'data-tchmi-height-mode':'Value','data-tchmi-height':height,'data-tchmi-height-unit':'px',
                    'data-tchmi-text-horizontal-alignment':'Center','data-tchmi-text-vertical-alignment':'Center',
                    'data-tchmi-word-wrap':true
                },root);
            }
            const main=textControl('_Main',0,44),comm=textControl('_Comm',36,24);
            if(!main||!comm){if(main)main.destroy();if(comm)comm.destroy();root.destroy();return null;}
            root.getElement()[0].setAttribute('data-hmi-layout-cell','device-state');
            root.getElement()[0].setAttribute('data-hmi-device-state','idle');
            main.getElement()[0].setAttribute('data-hmi-device-main','true');
            main.getElement()[0].setAttribute('data-hmi-layout-cell','device-main');
            comm.getElement()[0].setAttribute('data-hmi-device-comm','true');
            comm.getElement()[0].setAttribute('data-hmi-layout-cell','device-comm');
            root.addChild(main);root.addChild(comm);mount.addChild(root);
            return {root,main,comm};
        }
        function removeCard(card){
            try{mount.removeChild(card.root);card.root.destroy();}catch(e){console.error('Device state unmount:',e);}
        }
        function render(){
            const entries=[...registry.values()];
            const keys=new Set(entries.map(d=>d.key));
            let changed=false;
            for(const [key,card] of cards)if(!keys.has(key)){
                removeCard(card);cards.delete(key);changed=true;
            }
            empty.getElement()[0].setAttribute('data-hmi-device-overview-empty',String(entries.length>0));
            for(const d of entries){
                let card=cards.get(d.key);
                if(!card){
                    card=createCard();
                    if(!card)continue;
                    cards.set(d.key,card);changed=true;
                }
                const state=feedback(d);
                const label=d.label+' · '+state.text;
                const comms=d.features.filter(f=>['COMMUNICATION','UNITCOMMUNICATION'].includes(f.type));
                const commLabel=comms.length?'COMM: '+comms.map(f=>feedback(f).text).join(' / '):'';
                const hasComm=comms.length>0;
                const el=card.root.getElement()[0];
                if(card.main.getText()!==label)card.main.setText(label);
                if(card.comm.getText()!==commLabel)card.comm.setText(commLabel);
                if(el.getAttribute('data-hmi-device-has-comm')!==String(hasComm)){
                    el.setAttribute('data-hmi-device-has-comm',String(hasComm));
                    changed=true;
                }
                el.setAttribute('data-hmi-device-state',state.color);
                el.setAttribute('title',commLabel?label+' | '+commLabel:label);
            }
            if(changed&&global.HmiResponsiveLayout)global.HmiResponsiveLayout.refresh();
        }
        const stopDevices=subscribe(render);
        const stopDiagnostics=global.RobitfDiagnosticsManager?.subscribe(s=>{
            sources=new Map(s.sources.map(x=>[x.path,x]));render();
        });
        return ()=>{
            stopDevices();if(stopDiagnostics)stopDiagnostics();
            for(const card of cards.values())removeCard(card);
            cards.clear();
        };
    }
    function bindWorkspace(owner){
        if(!owner||workspaces.has(owner))return;
        let tries=0;
        const binding={dispose:null};workspaces.set(owner,binding);
        function connect(){
            const el=owner.getElement()[0];if(!document.documentElement.contains(el)){if(++tries<40)setTimeout(connect,50);else workspaces.delete(owner);return;}
            const route=el.closest('[data-device-key]');
            const key=route&&route.getAttribute('data-device-key');
            let page=route?route.getAttribute('data-device-section'):'overview';
            const status=child(owner,'DeviceContextStatus');
            const deviceMount=child(owner,'DeviceMount'),featureMount=child(owner,'FeatureMount'),editorMount=child(owner,'EditorMount');
            const overview=child(owner,'DeviceOverviewMount'),overviewEmpty=child(owner,'DeviceOverviewEmpty');
            if(!status||!deviceMount||!featureMount||!editorMount){if(++tries<40)setTimeout(connect,50);else workspaces.delete(owner);return;}
            let rendered=-1, renderedActive=null;
            const unitPicker=child(owner,'UnitPicker'),devicePicker=child(owner,'DevicePicker'),viewPicker=child(owner,'ViewPicker');
            const pickerSignatures=new Map();
            function updatePicker(picker,options,id){
                if(!picker)return;
                const signature=JSON.stringify(options);
                if(pickerSignatures.get(picker)!==signature){picker.setSrcData(options);pickerSignatures.set(picker,signature);}
                if(picker.getSelectedId()!==id)picker.setSelectedId(id);
            }
            let viewOptions=[],lastState=null;
            binding.setView=id=>{
                if(binding.updating)return;
                const option=viewOptions.find(x=>x.id===id);
                if(!option||page===option.key)return;
                page=option.key;rendered=-1;if(lastState)render(lastState);
            };
            const devices=[],features=[],editors=[];
            const cleanup=()=>{destroyMounted(deviceMount,devices);destroyMounted(featureMount,features);destroyMounted(editorMount,editors);};
            const render=state=>{
                lastState=state;
                const entry=registry.get(state.active?.key||selectedKey);
                const unitId=entry?.unitId||0;
                viewOptions=[{id:1,key:'overview',text:'Übersicht'},{id:2,key:'details',text:'Technische Details'}];
                if(state.active){
                    if(draftKinds(state.active.device).length)viewOptions.push({id:3,key:'parameters',text:'Parameter'});
                    state.active.features.forEach((f,i)=>viewOptions.push({id:100+i,key:'feature:'+f.componentId,text:f.label}));
                }
                if(!viewOptions.some(x=>x.key===page)&&!route)page='overview';
                binding.updating=true;
                try{
                    updatePicker(unitPicker,state.devices.filter(d=>d.category==='UNIT').map(d=>({id:d.id,text:d.label})),unitId);
                    updatePicker(devicePicker,state.devices.filter(d=>d.unitId===unitId&&(d.category==='UNIT'||d.category==='TOOL')).map(d=>({id:d.id,text:d.category==='UNIT'?d.label+' (Unit)':d.label})),entry?.id||0);
                    updatePicker(viewPicker,viewOptions.map(v=>({id:v.id,text:v.text})),viewOptions.find(v=>v.key===page)?.id||1);
                }finally{binding.updating=false;}
                const labels={overview:'Übersicht',details:'Technische Details',parameters:'Parameter',JOG:'Jog',POINTMANAGER:'Punktverwaltung'};
                status.setText(state.active?state.active.device.label+' / '+(labels[page]||page):state.message);
                if(rendered===state.generation&&renderedActive===state.active)return;
                cleanup();rendered=state.generation;renderedActive=state.active;
                if(!state.active)return;
                if(key&&state.active.key!==key){status.setText('Device wird geladen…');return;}
                try{
                    const device=state.active.device;
                    const root=owner.getElement()[0];
                    root.setAttribute('data-device-page',page);
                    if(page==='overview'){
                        devices.push({host:mountHost(deviceMount,'UserControl/Common/Status_Component.usercontrol',controlAttrs(device),device,false),dispose:()=>{}});
                        devices.push({host:mountHost(deviceMount,'UserControl/Common/Commands_Component.usercontrol',controlAttrs(device),device,false),dispose:()=>{}});
                        if(catalog[device.type].parameters.includes('MOTIONDEVICE_S')){
                            const motion=mountControl(deviceMount,{...device,type:'MOTIONDEVICE'});
                            motion.host.getElement()[0].setAttribute('data-hmi-motion-overview','true');
                            devices.push(motion);
                            devices.push({host:mountHost(deviceMount,'UserControl/Devices/Motion/UC_ActualPosition.usercontrol',controlAttrs(device),device,false),dispose:()=>{}});
                        }
                    }else if(page==='details'){
                        devices.push(mountControl(deviceMount,device));
                        for(const context of state.active.features.filter(c=>['MOTIONMANAGER','ROBOTSAFETY'].includes(c.type)))features.push(mountControl(featureMount,context));
                        const jog=state.active.features.find(c=>c.type==='JOG');
                        if(jog)features.push({host:mountHost(featureMount,'UserControl/Features/Jog/UC_JogTechnical.usercontrol',controlAttrs(jog),jog,false),dispose:()=>{}});
                    }else{
                        const context=page==='parameters'?device:state.active.features.find(c=>page==='feature:'+c.componentId||c.type===page);
                        if(!context){status.setText(device.label+' · '+(state.active.unavailable[page]||'Feature nicht verfügbar'));return;}
                        status.setText(device.label+' / '+(page==='parameters'?'Parameter':context.label));
                        if(page!=='parameters')features.push(mountControl(featureMount,context));
                        for(const k of draftKinds(context)){
                            // Point fields are embedded beside the selected point.
                            if(k==='POINTMANAGER')continue;
                            try{const e=mountEditor(editorMount,context,k);if(e)editors.push(e);}
                            catch(e){status.setText(context.label+' · Parameteransicht nicht verfügbar: '+e.message);console.error(e);}
                        }
                    }
                }catch(e){cleanup();status.setText('Cannot mount selected context: '+e.message);console.error(e);}
            };
            const stopOverview=overview&&overviewEmpty?bindOverview(overview,overviewEmpty):()=>{};
            binding.dispose=subscribe(render);
            // Register the actual Combobox operator event directly so cached
            // engineering views with obsolete property-change triggers work too.
            const stopPickers=[[unitPicker,selectUnitFromWorkspace],[devicePicker,selectFromWorkspace],[viewPicker,selectViewFromWorkspace]]
                .filter(([picker])=>picker).map(([picker,select])=>TcHmi.EventProvider.register(picker.getId()+'.onSelectionChanged',()=>select(picker)));
            const stopRegistry=global.RobitfRegistryClient?.subscribe(s=>{if(!s.ready&&!active)status.setText(s.message);});
            TcHmi.EventProvider.register(owner.getId()+'.onDetached',event=>{stopOverview();binding.dispose();if(stopRegistry)stopRegistry();stopPickers.forEach(stop=>{if(typeof stop==='function')stop();});cleanup();workspaces.delete(owner);event.destroy();});
            if(key&&(!active||active.key!==key))void select(key);
        }
        setTimeout(connect,0);
    }
    function selectFromWorkspace(owner){
        const root=rootOf(owner);if(!root)return;
        if(workspaces.get(root)?.updating)return;
        const picker=child(root,'DevicePicker');
        const choice=picker&&Array.from(registry.values()).find(r=>r.id===picker.getSelectedId());
        if(choice&&(selectedKey!==choice.key||(!active&&!loading)))select(choice.key);
    }
    function selectUnitFromWorkspace(owner){
        const root=rootOf(owner);if(!root||workspaces.get(root)?.updating)return;
        const picker=child(root,'UnitPicker');
        const choice=picker&&[...registry.values()].find(r=>r.category==='UNIT'&&r.id===picker.getSelectedId());
        if(choice&&(selectedKey!==choice.key||(!active&&!loading)))void select(choice.key);
    }
    function selectViewFromWorkspace(owner){
        const root=rootOf(owner);if(!root)return;
        const picker=child(root,'ViewPicker');if(picker)workspaces.get(root)?.setView(picker.getSelectedId());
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
    function pointRobotSource(context){
        if(!context||context.kind!=='POINTMANAGER'||!isCurrent(context.path,context.componentId,context.generation)||
            !active.features.some(c=>c.type==='POINTMANAGER'&&c.path===context.path&&c.componentId===context.componentId)||
            !['ROBOT','MANIPULATOR'].includes(active.device.type))return null;
        return active.device;
    }
    global.RobitfDeviceManager=Object.freeze({register,unregister,validateRegistry,replaceRegistry,list,selectUnitFromWorkspace,selectViewFromWorkspace,diagnosticTargets,subscribe,select,clear,isCurrent,guardOwner,guardDraft,pointRobotSource,mountControl,mountEditor,bindWorkspace,selectFromWorkspace});
})(window);
