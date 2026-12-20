(function (global) {
    'use strict';
    if (global.RobitfDraftManager) return;
    const records = new Map();
    const bindings = new WeakMap();
    const pointBindings = new WeakMap();
    const clone = v => JSON.parse(JSON.stringify(v));
    const canonical = v => Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
    const pose = () => ({x:0,y:0,z:0,roll:0,pitch:0,yaw:0});
    const joints = () => Object.fromEntries(Array.from({length:6},(_,i)=>['joint'+(i+1),0]));
    const target = () => ({pose:pose(),ref_frame:0,stJoints:joints(),bJointsValid:false,eJointMode:0});
    const command = () => ({Name:'',Velocity:0,Acceleration:0,Deceleration:0,Jerk:0,Target:target(),Joints:joints(),Pose:pose(),Pin:0,bValue:false,fValue:0,nValue:0,ID:0});
    const jog = () => ({nHeartbeat:0,bHeld:false,bStop:false,bContinuousJog:false,bApplyParameters:false,bSetCustomFrame:false,stCustomFrame:pose(),bAlignTcpZ:false,fLinearStep:0,fAngularStep:0,fJointStep:0,fLinearVelocity:0,fAngularVelocity:0,fJointVelocity:0,eFrame:0,
        ...Object.fromEntries(['X','Y','Z','Rx','Ry','Rz','Joint1','Joint2','Joint3','Joint4','Joint5','Joint6'].flatMap(a=>[['bJog'+a+'Plus',false],['bJog'+a+'Minus',false]]))});
    const point = () => ({bSelect:false,bCreate:false,bEdit:false,bUpdateEdit:false,bCancelEdit:false,bSave:false,bDelete:false,bLoadFile:false,bSaveFile:false,nSelectedPointId:0,nEditedPointId:0,sName:'',stPose:pose(),eFrame:0,stJoints:joints(),bJointsValid:false,eJointMode:0});
    const pallet = () => ({stStart:target(),nSizeX:1,nSizeY:1,nSizeZ:1,fOffsetX:0,fOffsetY:0,fOffsetZ:0,eFillOrder:0});
    const defaults = {MOTION:command,AXIS:command,CAMERA:command,JOG:jog,POINTMANAGER:point,PALLETMANAGER:pallet};
    const finite = v => typeof v==='number' && Number.isFinite(v);
    const uint = (v,max) => Number.isInteger(v) && v>=0 && v<=max;
    const frame = v => [0,1,2,3].includes(v);
    const validPose = v => v && ['x','y','z','roll','pitch','yaw'].every(k=>finite(v[k]));
    const validTarget = v => v && validPose(v.pose) && frame(v.ref_frame) && validJoints(v.stJoints) && typeof v.bJointsValid==='boolean' && [0,1,2].includes(v.eJointMode);
    const validJoints = v => v && Array.from({length:6},(_,i)=>'joint'+(i+1)).every(k=>finite(v[k]));
    const key = c => [c.generation,c.path,c.componentId,c.kind].join('|');
    function current(c) { return !!c && global.RobitfDeviceManager && global.RobitfDeviceManager.isCurrent(c.path,c.componentId,c.generation); }
    function lookup(c) { return current(c) ? records.get(key(c)) : undefined; }
    function notify(rec) { rec.listeners.forEach(fn=>{try{fn(snapshot(rec));}catch(e){console.error('Draft listener',e);}}); }
    function snapshot(rec) { return {working:clone(rec.working),published:rec.published?clone(rec.published):null,componentId:rec.published?rec.context.componentId:0,message:rec.message}; }
    function begin(context, seed) {
        if (!current(context)) throw Error('Device context expired.');
        const id=key(context);
        if (records.has(id)) return;
        const make=defaults[context.kind];
        if (!make && !seed) return; // Tool configuration needs an explicitly commissioned complete seed.
        const initial=seed?clone(seed):make();
        records.set(id,{context:Object.freeze({...context}),initial:clone(initial),working:initial,published:null,message:context.kind==='POINTMANAGER'?'Enter point values.':'Edit parameters locally, then prepare draft.',listeners:new Set()});
    }
    function clear() { records.forEach(r=>{r.published=null;r.message='Selection changed.';notify(r);r.listeners.clear();}); records.clear(); }
    function subscribe(context, callback) {
        const r=lookup(context);
        if (!r) { callback({working:null,published:null,componentId:0,message:'Draft unavailable for this component.'});return ()=>{}; }
        r.listeners.add(callback);callback(snapshot(r));return ()=>r.listeners.delete(callback);
    }
    function segments(path) {
        if (typeof path!=='string'||!/^([A-Za-z][A-Za-z0-9_]*)(\.[A-Za-z][A-Za-z0-9_]*)*$/.test(path)) throw Error('Invalid draft field.');
        const keys=path.split('.');
        if(keys.some(x=>['__proto__','prototype','constructor'].includes(x)))throw Error('Invalid field.');
        return keys;
    }
    function get(obj,path) { return segments(path).reduce((value,k)=>value&&Object.prototype.hasOwnProperty.call(value,k)?value[k]:undefined,obj); }
    function put(obj,path,value) {
        const keys=segments(path),field=keys.pop(), parent=keys.reduce((v,k)=>v&&Object.prototype.hasOwnProperty.call(v,k)?v[k]:undefined,obj);
        if(!parent||!Object.prototype.hasOwnProperty.call(parent,field)||typeof parent[field]!==typeof value)throw Error('Draft field type mismatch.');
        parent[field]=value;
    }
    function edit(context,path,value) {
        const r=lookup(context); if(!r)return;
        if (typeof value==='number'&&!finite(value)) throw Error('Enter a finite number.');
        if (get(r.working,path)===value)return;
        put(r.working,path,value);
        if(context.kind==='POINTMANAGER'&&(path.startsWith('stPose.')||path==='eFrame'||path.startsWith('stJoints.'))){r.working.bJointsValid=false;r.working.eJointMode=0;}
        r.published=null;r.message='Draft changed. Prepare it before submitting a command.';
        if(context.kind==='POINTMANAGER')readyPoint(r);
        notify(r);
    }
    function validate(kind,v) {
        if (['MOTION','AXIS','CAMERA'].includes(kind)) {
            if (!validTarget(v.Target)||!validPose(v.Pose)||!validJoints(v.Joints)||!['Velocity','Acceleration','Deceleration','Jerk','fValue'].every(k=>finite(v[k]))||
                !uint(v.Pin,65535)||!uint(v.ID,65535)||!Number.isInteger(v.nValue)||v.nValue< -32768||v.nValue>32767||
                typeof v.Name!=='string'||v.Name.length>80||typeof v.bValue!=='boolean')throw Error('Invalid command parameters.');
            if(kind!=='CAMERA'&&(v.Velocity<=0||v.Acceleration<=0||(kind==='AXIS'&&(v.Deceleration<=0||v.Jerk<=0))))throw Error('Set positive required motion dynamics.');
        } else if(kind==='JOG'){
            if(!['fLinearStep','fAngularStep','fJointStep','fLinearVelocity','fAngularVelocity','fJointVelocity'].every(k=>finite(v[k])&&v[k]>0)||!frame(v.eFrame)||!validPose(v.stCustomFrame))throw Error('Set positive jog steps and velocities and a valid frame.');
        } else if(kind==='POINTMANAGER'){
            if(typeof v.sName!=='string'||!v.sName.trim()||v.sName.length>80||/[;"\r\n]/.test(v.sName)||!validPose(v.stPose)||!frame(v.eFrame))throw Error('Enter a valid point name, pose and frame.');
            if(!validJoints(v.stJoints)||typeof v.bJointsValid!=='boolean'||![0,1,2].includes(v.eJointMode)||(v.eJointMode!==0&&!v.bJointsValid))throw Error('Choose a known joint mode and valid six-axis joint draft.');
            if(v.eFrame===2)throw Error('Stored points cannot use TRF. Select BRF, WRF or CRF.');
        } else if(kind==='PALLETMANAGER'){
            if(!validTarget(v.stStart)||!['nSizeX','nSizeY','nSizeZ'].every(k=>uint(v[k],65535)&&v[k]>0)||!['fOffsetX','fOffsetY','fOffsetZ'].every(k=>finite(v[k]))||!frame(v.eFillOrder))throw Error('Invalid pallet dimensions, target or fill order.');
        } else if(kind==='TOOL'){
            if(!validPose(v.TCPOffset)||typeof v.bGripLevel!=='boolean'||!['bHasGripFeedback','bHasReleaseFeedback','bHasPartFeedback'].every(k=>typeof v[k]==='boolean'))throw Error('Invalid tool draft or feedback capabilities.');
        } else throw Error('Unknown draft type.');
    }
    function authorized(context,settings) {
        const r=lookup(context);return !!r&&!!r.published&&JSON.stringify(canonical(r.published))===JSON.stringify(canonical(settings));
    }
    // Point editing has no manual prepare step. Keep the same validation and
    // immutable, context-bound snapshot used by RequestManager's guards.
    function readyPoint(r) {
        try {validate('POINTMANAGER',r.working);r.published=clone(r.working);r.message='';}
        catch(e){r.published=null;r.message=e.message;}
    }
    function prepare(context) {
        const r=lookup(context);if(!r)return;
        try {validate(context.kind,r.working);r.published=clone(r.working);r.message='Draft prepared locally. Use the device/feature command to submit.';}
        catch(e){r.published=null;r.message=e.message;}
        notify(r);
    }
    function reset(context){const r=lookup(context);if(!r)return;r.working=clone(r.initial);r.published=null;r.message='Local draft reset.';notify(r);}
    function contextFromHost(host){return {path:host.getCONTEXT_PATH(),componentId:host.getCONTEXT_ID(),generation:host.getCONTEXT_GENERATION(),kind:host.getDRAFT_KIND()};}
    function editorHost(owner) {
        let el=owner&&owner.getElement()[0];
        while(el){
            if(el.hasAttribute('data-robitf-editor-host'))return global.TcHmi.Controls.get(el.id);
            el=el.parentElement;
        }
        return null;
    }
    function alive(owner){const el=owner&&owner.getElement()[0];return !!el&&document.documentElement.contains(el);}
    function attach(owner, getContext, getPrefix, field, type) {
        if(!owner||bindings.has(owner))return;
        const binding={dispose:null,tries:0,ready:false,syncing:false};bindings.set(owner,binding);
        function connect(){
            if(!alive(owner)){bindings.delete(owner);return;}
            const host=editorHost(owner);
            const context=host?contextFromHost(host):getContext();
            const prefix=getPrefix();
            if(!context||!context.path||prefix==null||!lookup(context)){
                if(++binding.tries<30)setTimeout(connect,50);
                else {if(type==='message'&&owner.setText)owner.setText('No commissioned draft available for this component.');else if(owner.setIsEnabled)owner.setIsEnabled(false);bindings.delete(owner);}
                return;
            }
            const path=prefix?prefix+'.'+field:field;
            if(type!=='message'&&get(lookup(context).working,path)===undefined){
                if(++binding.tries<30)setTimeout(connect,50);
                else {owner.setIsEnabled(false);bindings.delete(owner);}
                return;
            }
            binding.dispose=subscribe(context,data=>{
                if(!alive(owner))return;
                if(type==='message'){owner.setText(data.message);return;}
                const value=data.working?get(data.working,path):undefined;
                if(value===undefined){owner.setIsEnabled(false);return;}
                binding.syncing=true;
                try {
                    if(type==='number'){if(owner.getValue()!==value)owner.setValue(value);}
                    else if(type==='text'){if(owner.getText()!==value)owner.setText(value);}
                    else if(type==='bool'){const id=value?1:0;if(owner.getSelectedId()!==id)owner.setSelectedId(id);}
                    else if(owner.getSelectedId()!==value)owner.setSelectedId(value);
                } finally {binding.syncing=false;}
            });
            binding.ready=true;
            global.TcHmi.EventProvider.register(owner.getId()+'.onDetached',event=>{if(binding.dispose)binding.dispose();bindings.delete(owner);event.destroy();});
        }
        setTimeout(connect,0);
    }
    function change(owner,getContext,getPrefix,field,type){
        const binding=bindings.get(owner);
        if(!alive(owner)||!binding||!binding.ready||binding.syncing)return;
        const host=editorHost(owner), c=host?contextFromHost(host):getContext(), prefix=getPrefix();
        const r=lookup(c);if(!r||prefix==null)return;
        const path=prefix?prefix+'.'+field:field;
        try{
            const value=type==='number'?owner.getValue():type==='text'?owner.getText():type==='bool'?owner.getSelectedId()===1:owner.getSelectedId();
            if(type==='bool'&&![0,1].includes(owner.getSelectedId()))return;
            if(type==='number'&&!finite(value))throw Error('Enter a finite number.');
            if(type==='enum'&&!uint(value,3))throw Error('Select a valid option.');
            edit(c,path,value);
        }catch(e){r.published=null;r.message=e.message+' (previous valid value retained)';notify(r);}
    }
    function action(owner,getContext,op){
        if(!alive(owner))return;
        const host=editorHost(owner),c=host?contextFromHost(host):getContext();
        if(op==='prepare')prepare(c);else if(op==='reset')reset(c);
    }
    async function loadPoint(owner,getContext,edited){
        if(!alive(owner))return;
        const host=editorHost(owner),c=host?contextFromHost(host):getContext();
        const r=lookup(c);if(!r||c.kind!=='POINTMANAGER')return;
        const result=await new Promise(resolve=>TcHmi.Symbol.readEx2('%s%'+c.path+'.HMI_POINTMANAGER_S%/s%',resolve));
        if(!lookup(c)||!alive(owner))return;
        const status=result&&result.error===TcHmi.Errors.NONE?result.value:null;
        const p=status&&(edited?status.stEditedPoint:status.stSelectedPoint);
        if(!p||!p.id||(edited&&!status.bEditActive)){r.message='No valid PLC point to load.';notify(r);return;}
        const ref=typeof p.ref_frame==='string'?['BRF','WRF','TRF','CRF'].indexOf(p.ref_frame):p.ref_frame;
        const value={x:p.x,y:p.y,z:p.z,roll:p.rx,pitch:p.ry,yaw:p.rz};
        if(!validPose(value)||!frame(ref)||typeof p.name!=='string'){r.message='Invalid stored point.';notify(r);return;}
        r.working.sName=p.name;r.working.stPose=value;r.working.eFrame=ref;r.working.nEditedPointId=p.id;r.working.stJoints=clone(p.stJoints||joints());r.working.bJointsValid=p.bJointsValid===true;r.working.eJointMode=p.eJointMode??0;r.published=null;r.message='PLC point copied locally. Prepare draft after editing.';
        readyPoint(r);notify(r);
    }
    // Read-only teaching: the operator still creates/saves through the guarded point mailbox.
    async function touchUpFromRobot(owner,getContext){
        const host=editorHost(owner),c=host?contextFromHost(host):getContext(),r=lookup(c);
        if(!r||!alive(owner)||c.kind!=='POINTMANAGER')return;
        const before=JSON.stringify(r.working),robot=global.RobitfDeviceManager.pointRobotSource(c);
        try{
            if(!robot)throw Error('No robot is assigned to this point manager.');
            if(r.working.eFrame!==0)throw Error('Robot feedback is in BRF. TouchUpFromRobot requires a BRF point.');
            const read=symbol=>new Promise((resolve,reject)=>{
                const timer=setTimeout(()=>reject(Error('Robot feedback read timed out.')),5000);
                TcHmi.Symbol.readEx2('%s%'+symbol+'%/s%',data=>{clearTimeout(timer);data&&data.error===TcHmi.Errors.NONE&&data.value!=null?resolve(data.value):reject(Error('Robot feedback is unavailable.'));});
            });
            const [component,motion]=await Promise.all([read(robot.path+'.HMI_COMPONENT_S'),read(robot.path+'.HMI_MOTIONDEVICE_S')]);
            if(!alive(owner)||lookup(c)!==r||global.RobitfDeviceManager.pointRobotSource(c)!==robot)throw Error('Robot selection changed; no position copied.');
            if(JSON.stringify(r.working)!==before)throw Error('Point values changed; press TouchUpFromRobot again.');
            const s=motion.stMotionStatus;
            if(component?.stStatus?.stIdentity?.nComponentId!==robot.componentId||s?.bFeedbackValid!==true||s.bMotionStopped!==true||s.bMoving!==false||motion.bHmiMotionPending!==false||!validPose(s.stTCPPosition))throw Error('TouchUpFromRobot requires valid confirmed stationary robot feedback.');
            r.working.stPose=clone(s.stTCPPosition);r.working.stJoints=joints();r.working.bJointsValid=false;r.working.eJointMode=0;readyPoint(r);
            if(r.published)r.message='Current robot TCP copied in BRF. Create the point or save the active edit.';
            notify(r);
        }catch(e){if(alive(owner)&&lookup(c)===r){r.message=e.message;notify(r);}}
    }
    function bindPointEditor(owner,getContext) {
        if(!owner||pointBindings.has(owner))return;
        const binding={tries:0};pointBindings.set(owner,binding);
        function connect(){
            if(!alive(owner)){pointBindings.delete(owner);return;}
            const host=editorHost(owner),c=host?contextFromHost(host):getContext(),r=lookup(c);
            if(!r||c.kind!=='POINTMANAGER'){
                if(++binding.tries<30)setTimeout(connect,50);
                else pointBindings.delete(owner);
                return;
            }
            const symbol=new TcHmi.Symbol('%s%'+c.path+'.HMI_POINTMANAGER_S%/s%');
            const stop=symbol.watch(data=>{
                if(!alive(owner)||lookup(c)!==r)return;
                const status=data&&data.error===TcHmi.Errors.NONE&&data.value;
                if(!status)return;
                const field=host&&host.getElement().find('[id$=".Field1Input"]');
                const frameInput=field&&field.length&&TcHmi.Controls.get(field.attr('id'));
                if(frameInput)frameInput.setIsEnabled(status.bEditActive!==true);
                if(!status.bEditActive){r.pointEditId=0;return;}
                const p=status.stEditedPoint;
                if(!p||!p.id)return;
                const captured=status.nLastCaptureRequestId>0&&status.nLastCaptureRequestId!==r.captureRequest;
                if(r.pointEditId===p.id&&!captured)return;
                r.captureRequest=status.nLastCaptureRequestId;
                const ref=typeof p.ref_frame==='string'?['BRF','WRF','TRF','CRF'].indexOf(p.ref_frame):p.ref_frame;
                const value={x:p.x,y:p.y,z:p.z,roll:p.rx,pitch:p.ry,yaw:p.rz};
                if(!validPose(value)||!frame(ref)||typeof p.name!=='string')return;
                r.pointEditId=p.id;r.working.sName=p.name;r.working.stPose=value;r.working.eFrame=ref;r.working.nEditedPointId=p.id;r.working.stJoints=clone(p.stJoints||joints());r.working.bJointsValid=p.bJointsValid===true;r.working.eJointMode=p.eJointMode??0;
                readyPoint(r);notify(r);
            });
            TcHmi.EventProvider.register(owner.getId()+'.onDetached',event=>{
                if(typeof stop==='function')stop();
                if(!symbol.isDestroyed())symbol.destroy();
                pointBindings.delete(owner);event.destroy();
            });
        }
        setTimeout(connect,0);
    }
    global.RobitfDraftManager=Object.freeze({begin,clear,subscribe,edit,prepare,reset,authorized,attach,change,action,loadPoint,touchUpFromRobot,bindPointEditor});
})(window);
